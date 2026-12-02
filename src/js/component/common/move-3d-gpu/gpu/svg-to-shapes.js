import {
    ellipseToContours,
    parsePathData,
    polygonToContours,
    rectToContours,
} from './path-parser';
import { hasCrossings, normalizeRings } from './polygon/index';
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
 * @property {Map<string, SvgShape[]>} layers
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
 * @param {Element} element
 * @param {string} name
 * @returns {string | null}
 */
const getStyleValue = (element, name) => {
    const style = element.getAttribute('style');
    if (style) {
        for (const declaration of style.split(';')) {
            const separator = declaration.indexOf(':');
            if (separator === -1) continue;
            if (declaration.slice(0, separator).trim() === name)
                return declaration.slice(separator + 1).trim();
        }
    }

    const attribute = element.getAttribute(name);
    return attribute === null ? null : attribute.trim();
};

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
 * @returns {[number, number, number] | null}
 */
const resolveFill = (fill, doc) => {
    if (fill === 'none' || fill === 'transparent') return null;

    const urlMatch = /url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(fill);
    if (urlMatch) {
        /**
        @type {Element | null}
        */
        let gradient = doc.querySelector(`[id="${CSS.escape(urlMatch[1])}"]`);

        // Follow xlink:href / href chains (Inkscape shares stops between gradients).
        let stops = gradient ? [...gradient.querySelectorAll('stop')] : [];
        let guard = 0;
        while (gradient && stops.length === 0 && guard < 10) {
            const href =
                gradient.getAttribute('href') ??
                gradient.getAttribute('xlink:href');
            gradient = href
                ? doc.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)
                : null;
            stops = gradient ? [...gradient.querySelectorAll('stop')] : [];
            guard++;
        }

        const colors = stops
            .map((stop) =>
                parseColor(getStyleValue(stop, 'stop-color') ?? '#000')
            )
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
 * @returns {InheritedStyle | null} Null if the element is hidden.
 */
const getElementStyle = (element, inherited) => {
    if (
        getStyleValue(element, 'display') === 'none' ||
        getStyleValue(element, 'visibility') === 'hidden'
    )
        return null;

    const opacity = getStyleValue(element, 'opacity');
    if (opacity !== null && parseLength(opacity) === 0) return null;

    const fill = getStyleValue(element, 'fill');
    const fillRule = getStyleValue(element, 'fill-rule');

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
 * Contours of a shape ready for the triangulation. Normalization (`prepare.normalize`, `../PREPARE.md`): self crossing
 * paths and overlapping subpaths rebuilt as the outline of the area the fill rule fills, before the triangulation
 * (afterwards outer rings and holes are already decided by a probe point, unreliable on a broken path). `'auto'`
 * touches only the shapes that cross themselves.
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
 * @param {object} params
 * @param {Element} params.element
 * @param {Matrix2D} params.matrix
 * @param {InheritedStyle} params.style
 * @param {number} params.segmentLength
 * @param {false | 'auto' | true} params.normalize
 * @param {Document} params.doc
 * @param {SvgShape[]} params.shapes
 */
const walk = ({
    element,
    matrix,
    style,
    segmentLength,
    normalize,
    doc,
    shapes,
}) => {
    const tagName = element.tagName.toLowerCase();
    if (SKIPPED_TAGS.has(tagName) || element.getAttribute('type') === 'delete')
        return;

    const currentStyle = getElementStyle(element, style);
    if (!currentStyle) return;

    const currentMatrix = multiply(
        matrix,
        parseTransform(element.getAttribute('transform'))
    );

    if (['g', 'a', 'switch'].includes(tagName)) {
        for (const child of element.children) {
            walk({
                element: child,
                matrix: currentMatrix,
                style: currentStyle,
                segmentLength,
                normalize,
                doc,
                shapes,
            });
        }

        return;
    }

    const color = resolveFill(currentStyle.fill, doc);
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
 * @returns {{ matrix: Matrix2D; style: InheritedStyle } | null}
 */
const getAncestorsContext = (layer, root) => {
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
    let style = getElementStyle(root, { fill: '#000000', fillRule: 'nonzero' });
    let matrix = IDENTITY;

    for (const ancestor of ancestors) {
        if (!style) return null;
        style = getElementStyle(ancestor, style);
        matrix = multiply(
            matrix,
            parseTransform(ancestor.getAttribute('transform'))
        );
    }

    return style ? { matrix, style } : null;
};

/**
 * Parse an svg string and triangulate every layer.
 *
 * @param {object} params
 * @param {string} params.svg - Svg markup.
 * @param {number} [params.segmentsPerWidth] - Curve resolution: target segments along the viewBox width.
 * @param {false | 'auto' | true} [params.normalize] - Self crossing paths rebuilt (`prepare.normalize`), default false.
 * @returns {ParsedSvg}
 */
export const parseSvgLayers = ({
    svg,
    segmentsPerWidth = 600,
    normalize = false,
}) => {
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
    const segmentLength = viewBox.width / segmentsPerWidth;

    /**
    @type {Map<string, SvgShape[]>}
    */
    const layers = new Map();

    for (const layer of root.querySelectorAll('[type="layer"][id]')) {
        const context = getAncestorsContext(layer, root);
        if (!context) continue;

        /**
        @type {SvgShape[]}
        */
        const shapes = [];

        walk({
            element: layer,
            matrix: context.matrix,
            style: context.style,
            segmentLength,
            normalize,
            doc,
            shapes,
        });

        layers.set(layer.id, shapes);
    }

    return { viewBox, width, height, layers, segmentLength };
};
