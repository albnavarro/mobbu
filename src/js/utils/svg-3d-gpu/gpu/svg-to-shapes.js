import {
    ellipseToContours,
    parsePathData,
    polygonToContours,
    rectToContours,
} from './path-parser';
import { hasCrossings, normalizeRings } from './polygon/index';
import { createStyleReader } from './svg-stylesheet';
import { triangulateContours } from './triangulate';

/**
 * Svg document -> triangulated shapes per layer.
 *
 * Layer convention (same of `parseSvg`): `g[type="layer"][id]` are the extractable groups, `[type="delete"]` elements are
 * ignored.
 */

/**
 * 2D affine matrix [a, b, c, d, e, f].
 *
 * @typedef {[number, number, number, number, number, number]} Matrix2D
 */

/**
 * @typedef {object} SvgShape
 * @property {[number, number, number]} color - Rgb 0..1, sRGB encoded as written in the svg (the shader lights these
 *   values as they are, so a matte face keeps the svg fill color).
 * @property {import('./triangulate').TriangulatedShape} geometry - In root svg user space.
 */

/**
 * @typedef {object} ParsedSvg
 * @property {{ x: number; y: number; width: number; height: number }} viewBox
 * @property {number} width - Intrinsic width in px (width attribute or viewBox width).
 * @property {number} height - Intrinsic height in px.
 * @property {(id: string, detail?: number) => ParsedLayer | undefined} getLayer - Shapes of a layer at a curve resolution
 *   (`detail`, segments along the viewBox width, default `DEFAULT_DETAIL`). Parsed on first request, then cached per
 *   detail.
 *   Undefined: no layer with this id, or hidden.
 */

/**
 * @typedef {object} ParsedLayer
 * @property {SvgShape[]} shapes
 * @property {number} segmentLength - Target length of the segments used to flatten curves (svg units).
 */

/**
 * Numeric value of an svg length / number attribute ('12', '12px', '1e2'); NaN when not numeric.
 *
 * @param {string | null} value
 * @returns {number}
 */
const parseLength = (value) => {
    if (value === null) return NaN;
    const match = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(value);
    return match ? Number(match[0]) : NaN;
};

/**
 * Css px per absolute unit.
 *
 * @type {Map<string, number>}
 */
const UNIT_TO_PX = new Map([
    ['', 1],
    ['px', 1],
    ['in', 96],
    ['cm', 96 / 2.54],
    ['mm', 96 / 25.4],
    ['pt', 96 / 72],
    ['pc', 16],
]);

/**
 * Px value of the root `width` / `height` attribute ('210mm' -> 793.7); NaN when missing or not absolute ('100%',
 * 'auto', '10em'): the caller falls back to the viewBox.
 *
 * @param {string | null} value
 * @returns {number}
 */
const parseAbsoluteLength = (value) => {
    if (value === null) return NaN;

    const unit = /[a-z%]*\s*$/i.exec(value)?.[0].trim().toLowerCase() ?? '';
    return parseLength(value) * (UNIT_TO_PX.get(unit) ?? NaN);
};

/**
@type {Matrix2D}
*/
const IDENTITY = [1, 0, 0, 1, 0, 0];

const SKIPPED_TAGS = new Set([
    'defs',
    'clippath',
    'mask',
    'title',
    'desc',
    'metadata',
    'style',
    'script',
    'symbol',
    'pattern',
    'lineargradient',
    'radialgradient',
    'marker',
    'filter',
]);

/**
 * @param {Matrix2D} m1
 * @param {Matrix2D} m2
 * @returns {Matrix2D}
 */
const multiply = (m1, m2) => {
    const [a1, b1, c1, d1, e1, f1] = m1;
    const [a2, b2, c2, d2, e2, f2] = m2;

    return [
        a1 * a2 + c1 * b2,
        b1 * a2 + d1 * b2,
        a1 * c2 + c1 * d2,
        b1 * c2 + d1 * d2,
        a1 * e2 + c1 * f2 + e1,
        b1 * e2 + d1 * f2 + f1,
    ];
};

/**
 * @param {string | null} transform
 * @returns {Matrix2D}
 */
const parseTransform = (transform) => {
    if (!transform) return IDENTITY;

    /**
    @type {Matrix2D}
    */
    let result = IDENTITY;
    const regex = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;

    for (const [, name, rawArguments] of transform.matchAll(regex)) {
        const values = (
            rawArguments.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ??
            []
        ).map(Number);

        /**
        @type {Matrix2D}
        */
        let current = IDENTITY;

        switch (name) {
            case 'matrix': {
                if (values.length === 6)
                    current = /** @type {Matrix2D} */ (values);
                break;
            }

            case 'translate': {
                current = [1, 0, 0, 1, values[0] ?? 0, values[1] ?? 0];
                break;
            }

            case 'scale': {
                const sx = values[0] ?? 1;
                current = [sx, 0, 0, values[1] ?? sx, 0, 0];
                break;
            }

            case 'rotate': {
                const angle = ((values[0] ?? 0) * Math.PI) / 180;
                const cos = Math.cos(angle);
                const sin = Math.sin(angle);
                const cx = values[1] ?? 0;
                const cy = values[2] ?? 0;
                current = multiply(
                    multiply([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]),
                    [1, 0, 0, 1, -cx, -cy]
                );
                break;
            }

            case 'skewX': {
                current = [
                    1,
                    0,
                    Math.tan(((values[0] ?? 0) * Math.PI) / 180),
                    1,
                    0,
                    0,
                ];
                break;
            }

            case 'skewY': {
                current = [
                    1,
                    Math.tan(((values[0] ?? 0) * Math.PI) / 180),
                    0,
                    1,
                    0,
                    0,
                ];
                break;
            }
        }

        result = multiply(result, current);
    }

    return result;
};

/**
 * Element with the given id, null when missing.
 *
 * @param {Document} doc
 * @param {string} id
 * @returns {Element | null}
 */
const getElementByIdIn = (doc, id) =>
    doc.querySelector(`[id="${CSS.escape(id)}"]`);

/**
 * Color normalization through canvas 2D (handles named colors, hsl, rgb, hex).
 */
const colorContext = (() => {
    /**
    @type {CanvasRenderingContext2D | null}
    */
    let context = null;

    return () => {
        if (context) return context;
        context = document.createElement('canvas').getContext('2d');
        return context;
    };
})();

/**
 * Parsed colors by css string: the same few fills repeat on every shape.
 *
 * @type {Map<string, [number, number, number] | null>}
 */
const colorCache = new Map();

/**
 * Canvas normalized color (`#rrggbb`, or `rgba(...)` when it has alpha) of a css color, the sentinel when not valid:
 * an invalid `fillStyle` is ignored and leaves the previous value.
 *
 * @param {CanvasRenderingContext2D} context
 * @param {string} value
 * @param {string} sentinel - `#rrggbb` lowercase.
 * @returns {string}
 */
const normalizeColor = (context, value, sentinel) => {
    context.fillStyle = sentinel;
    context.fillStyle = value;
    return String(context.fillStyle);
};

/**
 * @param {string} value
 * @returns {[number, number, number] | null} Null when the string is not a css color.
 */
export const parseColor = (value) => {
    const cached = colorCache.get(value);
    if (cached !== undefined) return cached ? [...cached] : null;

    const context = colorContext();
    if (!context) return null;

    /**
     * A result equal to the sentinel is either that very color or an invalid string: a second sentinel tells them apart.
     */
    const normalized = normalizeColor(context, value, '#000000');
    const isInvalid =
        normalized === '#000000' &&
        normalizeColor(context, value, '#ffffff') === '#ffffff';

    /**
    @type {[number, number, number] | null}
    */
    let color = null;

    if (!isInvalid && normalized.startsWith('#')) {
        const hex = normalized.slice(1);
        color = [
            Number.parseInt(hex.slice(0, 2), 16) / 255,
            Number.parseInt(hex.slice(2, 4), 16) / 255,
            Number.parseInt(hex.slice(4, 6), 16) / 255,
        ];
    } else if (!isInvalid && normalized.startsWith('rgb')) {
        const channels = normalized.match(/[\d.]+/g)?.map(Number) ?? [];
        if (channels.length >= 3)
            color = [channels[0] / 255, channels[1] / 255, channels[2] / 255];
    }

    colorCache.set(value, color);
    return color ? [...color] : null;
};

/**
 * Resolve a fill value (gradients -> average of stop colors).
 *
 * @param {string} fill
 * @param {Document} doc
 * @param {import('./svg-stylesheet').StyleReader} readStyle
 * @returns {[number, number, number] | null}
 */
const resolveFill = (fill, doc, readStyle) => {
    if (fill === 'none' || fill === 'transparent') return null;

    const urlMatch = /url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(fill);
    if (urlMatch) {
        /**
        @type {Element | null}
        */
        let gradient = getElementByIdIn(doc, urlMatch[1]);

        // Follow xlink:href / href chains (Inkscape shares stops between gradients).
        let stops = gradient ? [...gradient.querySelectorAll('stop')] : [];
        let guard = 0;
        while (gradient && stops.length === 0 && guard < 10) {
            const href =
                gradient.getAttribute('href') ??
                gradient.getAttribute('xlink:href');
            gradient = href ? getElementByIdIn(doc, href.slice(1)) : null;
            stops = gradient ? [...gradient.querySelectorAll('stop')] : [];
            guard++;
        }

        const colors = stops
            .map((stop) => parseColor(readStyle(stop, 'stop-color') ?? '#000'))
            .filter((color) => color !== null);

        if (colors.length === 0) return null;

        /**
        @type {[number, number, number]}
        */
        const average = [0, 0, 0];
        for (const color of colors) {
            average[0] += color[0] / colors.length;
            average[1] += color[1] / colors.length;
            average[2] += color[2] / colors.length;
        }

        return average;
    }

    // Not a valid color: svg ignores the declaration, the default fill is black.
    return fill === 'currentColor'
        ? [0, 0, 0]
        : (parseColor(fill) ?? [0, 0, 0]);
};

/**
 * @param {Element} element
 * @param {string} name
 * @returns {number}
 */
const getNumberAttribute = (element, name) => {
    return parseLength(element.getAttribute(name)) || 0;
};

/**
 * @param {Element} element
 * @param {number} segmentLength
 * @returns {number[][]}
 */
const getElementContours = (element, segmentLength) => {
    switch (element.tagName.toLowerCase()) {
        case 'path': {
            return parsePathData(
                element.getAttribute('d') ?? '',
                segmentLength
            );
        }

        case 'circle': {
            const r = getNumberAttribute(element, 'r');
            return ellipseToContours(
                getNumberAttribute(element, 'cx'),
                getNumberAttribute(element, 'cy'),
                r,
                r,
                segmentLength
            );
        }

        case 'ellipse': {
            return ellipseToContours(
                getNumberAttribute(element, 'cx'),
                getNumberAttribute(element, 'cy'),
                getNumberAttribute(element, 'rx'),
                getNumberAttribute(element, 'ry'),
                segmentLength
            );
        }

        case 'rect': {
            const hasRx = element.hasAttribute('rx');
            const hasRy = element.hasAttribute('ry');
            const rx = getNumberAttribute(element, 'rx');
            const ry = getNumberAttribute(element, 'ry');

            return rectToContours(
                getNumberAttribute(element, 'x'),
                getNumberAttribute(element, 'y'),
                getNumberAttribute(element, 'width'),
                getNumberAttribute(element, 'height'),
                hasRx ? rx : ry,
                hasRy ? ry : rx,
                segmentLength
            );
        }

        case 'polygon':
        case 'polyline': {
            return polygonToContours(element.getAttribute('points') ?? '');
        }

        default: {
            return [];
        }
    }
};

/**
 * @typedef {object} InheritedStyle
 * @property {string} fill
 * @property {'nonzero' | 'evenodd'} fillRule
 */

/**
 * @param {Element} element
 * @param {InheritedStyle} inherited
 * @param {import('./svg-stylesheet').StyleReader} readStyle
 * @returns {InheritedStyle | null} Null if the element is hidden.
 */
const getElementStyle = (element, inherited, readStyle) => {
    if (
        readStyle(element, 'display') === 'none' ||
        readStyle(element, 'visibility') === 'hidden'
    )
        return null;

    const opacity = readStyle(element, 'opacity');
    if (opacity !== null && parseLength(opacity) === 0) return null;

    const fill = readStyle(element, 'fill');
    const fillRule = readStyle(element, 'fill-rule');

    return {
        fill: fill && fill !== 'inherit' ? fill : inherited.fill,
        fillRule:
            fillRule === 'evenodd' || fillRule === 'nonzero'
                ? fillRule
                : inherited.fillRule,
    };
};

/**
 * Edges shorter than this fraction of the flattening resolution are float noise (`MIN_EDGE_FRACTION`, `./extrude.js`).
 */
const NOISE_FRACTION = 1e-3;

/**
 * Contours of a shape ready for the triangulation. Normalization (`prepare.normalize`, `../docs/PREPARE.md`): self
 * crossing paths and overlapping subpaths rebuilt as the outline of the area the fill rule fills, before the
 * triangulation (afterwards outer rings and holes are already decided by a probe point, unreliable on a broken path).
 * `'auto'` touches only the shapes that cross themselves.
 *
 * @param {number[][]} contours
 * @param {'nonzero' | 'evenodd'} fillRule
 * @param {false | 'auto' | true} normalize
 * @param {number} segmentLength
 * @returns {import('./triangulate').TriangulatedShape}
 */
const getGeometry = (contours, fillRule, normalize, segmentLength) => {
    const isNormalized =
        normalize === true ||
        (normalize === 'auto' &&
            hasCrossings(contours, segmentLength * NOISE_FRACTION));

    return isNormalized
        ? triangulateContours(normalizeRings(contours, fillRule), 'nonzero')
        : triangulateContours(contours, fillRule);
};

/**
 * Max depth of `<use>` inside `<use>` (a chain longer than this is a mistake or a loop).
 */
const MAX_USE_DEPTH = 32;

/**
 * Length attribute of a `<use>` or `<symbol>` in user units, NaN when missing, relative (`100%`) or not positive.
 *
 * @param {Element} element
 * @param {string} name
 * @returns {number}
 */
const getViewportLength = (element, name) => {
    const value = element.getAttribute(name);
    if (value === null || value.includes('%')) return NaN;
    const length = parseLength(value);
    return length > 0 ? length : NaN;
};

/**
 * Matrix from the `viewBox` of a `<symbol>` to the viewport of the `<use>` that shows it (`preserveAspectRatio`,
 * default `xMidYMid meet`). Viewport size: `width` / `height` of the `<use>`, else of the `<symbol>`, else the size of
 * the viewBox (no scaling: a relative size, `100%` of the outer viewport, is not resolved). Overflow is not clipped.
 *
 * @param {Element} symbol
 * @param {Element} use
 * @returns {Matrix2D}
 */
const getSymbolMatrix = (symbol, use) => {
    const viewBox = (symbol.getAttribute('viewBox') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
    if (viewBox.length !== 4 || viewBox.some((value) => Number.isNaN(value)))
        return IDENTITY;

    const [minX, minY, boxWidth, boxHeight] = viewBox;
    if (!(boxWidth > 0 && boxHeight > 0)) return IDENTITY;

    /**
     * @param {string} name
     * @param {number} fallback
     * @returns {number}
     */
    const size = (name, fallback) => {
        const fromUse = getViewportLength(use, name);
        if (!Number.isNaN(fromUse)) return fromUse;
        const fromSymbol = getViewportLength(symbol, name);
        return Number.isNaN(fromSymbol) ? fallback : fromSymbol;
    };

    const width = size('width', boxWidth);
    const height = size('height', boxHeight);
    const [align = 'xMidYMid', meetOrSlice = 'meet'] = (
        symbol.getAttribute('preserveAspectRatio') ?? ''
    )
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    let scaleX = width / boxWidth;
    let scaleY = height / boxHeight;
    let alignX = 0;
    let alignY = 0;

    if (align !== 'none') {
        const scale =
            meetOrSlice === 'slice'
                ? Math.max(scaleX, scaleY)
                : Math.min(scaleX, scaleY);
        scaleX = scale;
        scaleY = scale;
        alignX = { xMin: 0, xMid: 0.5, xMax: 1 }[align.slice(0, 4)] ?? 0.5;
        alignY = { YMin: 0, YMid: 0.5, YMax: 1 }[align.slice(4)] ?? 0.5;
    }

    return [
        scaleX,
        0,
        0,
        scaleY,
        alignX * (width - boxWidth * scaleX) - minX * scaleX,
        alignY * (height - boxHeight * scaleY) - minY * scaleY,
    ];
};

/**
 * @param {object} params
 * @param {Element} params.element
 * @param {Matrix2D} params.matrix
 * @param {InheritedStyle} params.style
 * @param {number} params.segmentLength
 * @param {false | 'auto' | true} params.normalize
 * @param {Document} params.doc
 * @param {import('./svg-stylesheet').StyleReader} params.readStyle
 * @param {SvgShape[]} params.shapes
 * @param {Element[]} [params.uses] - The `<use>` elements being expanded (a loop is skipped).
 */
const walk = ({
    element,
    matrix,
    style,
    segmentLength,
    normalize,
    doc,
    readStyle,
    shapes,
    uses = [],
}) => {
    const tagName = element.tagName.toLowerCase();
    if (SKIPPED_TAGS.has(tagName) || element.getAttribute('type') === 'delete')
        return;

    const currentStyle = getElementStyle(element, style, readStyle);
    if (!currentStyle) return;

    const currentMatrix = multiply(
        matrix,
        parseTransform(element.getAttribute('transform'))
    );

    /**
     * @param {Element} child
     * @param {Matrix2D} childMatrix
     * @param {InheritedStyle} childStyle
     * @param {Element[]} childUses
     */
    const walkChild = (child, childMatrix, childStyle, childUses) =>
        walk({
            element: child,
            matrix: childMatrix,
            style: childStyle,
            segmentLength,
            normalize,
            doc,
            readStyle,
            shapes,
            uses: childUses,
        });

    if (['g', 'a', 'switch'].includes(tagName)) {
        for (const child of element.children)
            walkChild(child, currentMatrix, currentStyle, uses);

        return;
    }

    /**
     * `<use>`: the referenced element (same document, `#id`) drawn here, moved by `x` / `y`, inheriting the style of
     * the `<use>` (Inkscape clones, Illustrator / Sketch symbols). A `<symbol>` is drawn as a group, its viewBox fitted
     * to the viewport of the `<use>`.
     */
    if (tagName === 'use') {
        const href = (
            element.getAttribute('href') ??
            element.getAttribute('xlink:href') ??
            ''
        ).trim();
        if (!href.startsWith('#') || uses.length >= MAX_USE_DEPTH) return;

        const target = getElementByIdIn(doc, href.slice(1));
        if (
            !target ||
            target === element ||
            target.contains(element) ||
            uses.includes(element)
        )
            return;

        const useMatrix = multiply(currentMatrix, [
            1,
            0,
            0,
            1,
            getNumberAttribute(element, 'x'),
            getNumberAttribute(element, 'y'),
        ]);
        const useUses = [...uses, element];

        if (target.tagName.toLowerCase() === 'symbol') {
            if (target.getAttribute('type') === 'delete') return;
            const symbolStyle = getElementStyle(
                target,
                currentStyle,
                readStyle
            );
            if (!symbolStyle) return;

            const symbolMatrix = multiply(
                useMatrix,
                getSymbolMatrix(target, element)
            );
            for (const child of target.children)
                walkChild(child, symbolMatrix, symbolStyle, useUses);
            return;
        }

        walkChild(target, useMatrix, currentStyle, useUses);
        return;
    }

    const color = resolveFill(currentStyle.fill, doc, readStyle);
    if (!color) return;

    const contours = getElementContours(element, segmentLength);
    if (contours.length === 0) return;

    const [a, b, c, d, e, f] = currentMatrix;
    const transformed = contours.map((points) => {
        /**
        @type {number[]}
        */
        const result = Array.from({ length: points.length });
        for (let index = 0; index < points.length; index += 2) {
            const x = points[index];
            const y = points[index + 1];
            result[index] = a * x + c * y + e;
            result[index + 1] = b * x + d * y + f;
        }

        return result;
    });

    const geometry = getGeometry(
        transformed,
        currentStyle.fillRule,
        normalize,
        segmentLength
    );
    if (geometry.indices.length === 0) return;

    shapes.push({ color, geometry });
};

/**
 * Matrix and style accumulated by the ancestors of a layer (excluding the root svg).
 *
 * @param {Element} layer
 * @param {Element} root
 * @param {import('./svg-stylesheet').StyleReader} readStyle
 * @returns {{ matrix: Matrix2D; style: InheritedStyle } | null}
 */
const getAncestorsContext = (layer, root, readStyle) => {
    /**
    @type {Element[]}
    */
    const ancestors = [];
    let parent = layer.parentElement;
    while (parent && parent !== root) {
        ancestors.unshift(parent);
        parent = parent.parentElement;
    }

    /**
    @type {InheritedStyle | null}
    */
    let style = getElementStyle(
        root,
        { fill: '#000000', fillRule: 'nonzero' },
        readStyle
    );
    let matrix = IDENTITY;

    for (const ancestor of ancestors) {
        if (!style) return null;
        style = getElementStyle(ancestor, style, readStyle);
        matrix = multiply(
            matrix,
            parseTransform(ancestor.getAttribute('transform'))
        );
    }

    return style ? { matrix, style } : null;
};

/**
 * Default curve resolution (prop `detail`): target segments along the viewBox width. The bevel heuristics that read
 * the curvature of the flattened outline are tuned on it.
 */
export const DEFAULT_DETAIL = 600;

/**
 * Parse an svg string. Layers are read and triangulated lazily (`getLayer`): only the ones the schema uses, once per
 * curve resolution.
 *
 * @param {object} params
 * @param {string} params.svg - Svg markup.
 * @param {false | 'auto' | true} [params.normalize] - Self crossing paths rebuilt (`prepare.normalize`), default false.
 * @returns {ParsedSvg}
 */
export const parseSvgLayers = ({ svg, normalize = false }) => {
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const root = doc.documentElement;

    const viewBoxValues = (root.getAttribute('viewBox') ?? '')
        .split(/[\s,]+/)
        .map(Number)
        .filter((value) => !Number.isNaN(value));

    const attributeWidth = parseAbsoluteLength(root.getAttribute('width'));
    const attributeHeight = parseAbsoluteLength(root.getAttribute('height'));

    const viewBox =
        viewBoxValues.length === 4
            ? {
                  x: viewBoxValues[0],
                  y: viewBoxValues[1],
                  width: viewBoxValues[2],
                  height: viewBoxValues[3],
              }
            : {
                  x: 0,
                  y: 0,
                  width: attributeWidth || 300,
                  height: attributeHeight || 150,
              };

    const width = attributeWidth || viewBox.width;
    const height = attributeHeight || viewBox.height;
    const readStyle = createStyleReader(doc);

    /**
     * Same id on more layers: the last one wins.
     *
     * @type {Map<string, Element>}
     */
    const layerElements = new Map();
    for (const layer of root.querySelectorAll('[type="layer"][id]'))
        layerElements.set(layer.id, layer);

    /**
     * Detail -> layer id -> parsed layer (null: hidden).
     *
     * @type {Map<number, Map<string, ParsedLayer | null>>}
     */
    const cache = new Map();

    /**
     * @param {string} id
     * @param {number} [detail]
     * @returns {ParsedLayer | undefined}
     */
    const getLayer = (id, detail = DEFAULT_DETAIL) => {
        const layer = layerElements.get(id);
        if (!layer) return;

        let byId = cache.get(detail);
        if (!byId) {
            byId = new Map();
            cache.set(detail, byId);
        }

        if (!byId.has(id)) {
            const context = getAncestorsContext(layer, root, readStyle);
            const segmentLength = viewBox.width / detail;

            /**
            @type {SvgShape[]}
            */
            const shapes = [];

            if (context)
                walk({
                    element: layer,
                    matrix: context.matrix,
                    style: context.style,
                    segmentLength,
                    normalize,
                    doc,
                    readStyle,
                    shapes,
                });

            byId.set(id, context ? { shapes, segmentLength } : null);
        }

        return byId.get(id) ?? undefined;
    };

    return { viewBox, width, height, getLayer };
};
