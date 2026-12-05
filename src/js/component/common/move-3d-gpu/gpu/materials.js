import { parseColor } from './svg-to-shapes';
import { resolveBevelCorrections } from './bevel-corrections';
import { DEFAULT_CORNER_TOLERANCE } from './bevel-junctions';

/**
 * Material presets and per node material buffer.
 *
 * Buffer layout (16 x float32 per node, matches `Material` in shader.js):
 *
 * - Surface = (roughness, metalness, specular, opacity)
 * - Extra = (iridescence, wireframe line opacity, cast shadow 0 / 1, receive shadow 0 / 1)
 * - Line = (wireframe color rgb, wireframe line width in css px)
 * - Flags = (intersection lines 0 / 1, 0, 0, 0)
 */

const FLOATS_PER_MATERIAL = 16;
export const MATERIAL_STRIDE = FLOATS_PER_MATERIAL * 4;

/**
 * @typedef {'none' | 'overlay' | 'hidden' | 'xray'} WireframeMode
 */

/**
 * @typedef {object} ResolvedWireframe
 * @property {WireframeMode} mode
 * @property {'all' | 'front'} edges - `front`: front outline only (no back outline, vertical edges, rings).
 * @property {number} rings - Cut lines along the depth (0 = only front / back outlines).
 * @property {number} width - Css px.
 * @property {[number, number, number]} color
 * @property {number} opacity
 * @property {number} cornerAngle - Degrees, min turn of the outline that gets a vertical edge.
 * @property {boolean} intersections - Lines where the solid cuts through other solids (`overlay` / `hidden` only).
 * @property {boolean} silhouette - Lines where a steep surface of the solid ends on something farther (`overlay` /
 *   `hidden` only).
 */

const WIREFRAME_MODES = new Set(['none', 'overlay', 'hidden', 'xray']);
const DEFAULT_CORNER_ANGLE = 40;

/**
@type {[number, number, number]}
*/
const DEFAULT_LINE_COLOR = [1, 1, 1];

/**
 * Default environment (rgb, can exceed 1): slightly cool sky, warm dark ground.
 *
 * @type {[number, number, number]}
 */
export const DEFAULT_SKY_COLOR = [1.2, 1.2, 1.25];

/**
@type {[number, number, number]}
*/
export const DEFAULT_GROUND_COLOR = [0.3, 0.28, 0.26];

/**
 * Light defaults (component props): also the fallback of components that override the light per variant.
 */
export const DEFAULT_AMBIENT = 0.45;
export const DEFAULT_ENVIRONMENT_INTENSITY = 1;

/**
@type {[number, number, number]}
*/
export const DEFAULT_LIGHT_DIRECTION = [-0.4, -0.6, 1];

/**
 * @typedef {object} ResolvedMaterial
 * @property {number} roughness - 0 (mirror) .. 1 (rough).
 * @property {number} metalness - 0 (dielectric) .. 1 (metal).
 * @property {number} specular - Weight of highlights and environment reflection, 0 = pure diffuse (svg look).
 * @property {number} opacity - 1 = opaque, below 1 the node is drawn in the transparent pass.
 * @property {number} iridescence - Thin film tint on reflections, 0 = off.
 */

/**
@type {{ [K in import('../type').Move3DGPUMaterialPreset]: ResolvedMaterial }}
*/
const MATERIAL_PRESETS = {
    matte: {
        roughness: 1,
        metalness: 0,
        specular: 0,
        opacity: 1,
        iridescence: 0,
    },
    plastic: {
        roughness: 0.35,
        metalness: 0,
        specular: 1,
        opacity: 1,
        iridescence: 0,
    },
    metal: {
        roughness: 0.3,
        metalness: 1,
        specular: 1,
        opacity: 1,
        iridescence: 0,
    },
    glass: {
        roughness: 0.05,
        metalness: 0,
        specular: 1,
        opacity: 0.15,
        iridescence: 0,
    },
};

/**
 * @param {number} value
 * @returns {number}
 */
const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * @param {import('../type').Move3DGPUMaterial | undefined} material
 * @returns {ResolvedMaterial}
 */
export const resolveMaterial = (material) => {
    const { preset = 'matte', ...overrides } =
        typeof material === 'string' ? { preset: material } : (material ?? {});

    const isKnownPreset = Object.hasOwn(MATERIAL_PRESETS, preset);
    if (!isKnownPreset)
        console.warn(`Move3DGPU: unknown material preset "${preset}"`);

    const base = isKnownPreset
        ? MATERIAL_PRESETS[preset]
        : MATERIAL_PRESETS.matte;

    return {
        roughness: clamp01(overrides.roughness ?? base.roughness),
        metalness: clamp01(overrides.metalness ?? base.metalness),
        specular: clamp01(overrides.specular ?? base.specular),
        opacity: clamp01(overrides.opacity ?? base.opacity),
        iridescence: clamp01(overrides.iridescence ?? base.iridescence),
    };
};

/**
 * @param {{
 *     material: ResolvedMaterial;
 *     wireframe: ResolvedWireframe;
 *     castShadow: boolean;
 *     receiveShadow: boolean;
 * }[]} items
 *   - One entry per node, in node index order.
 *
 * @returns {Float32Array}
 */
export const buildMaterialBuffer = (items) => {
    const data = new Float32Array(
        Math.max(1, items.length) * FLOATS_PER_MATERIAL
    );

    for (const [
        index,
        { material, wireframe, castShadow, receiveShadow },
    ] of items.entries()) {
        data.set(
            [
                material.roughness,
                material.metalness,
                material.specular,
                material.opacity,
                material.iridescence,
                wireframe.opacity,
                castShadow ? 1 : 0,
                receiveShadow ? 1 : 0,
                ...wireframe.color,
                wireframe.width,
                wireframe.intersections ? 1 : 0,
                wireframe.silhouette ? 1 : 0,
                0,
                0,
            ],
            index * FLOATS_PER_MATERIAL
        );
    }

    return data;
};

/**
 * Context of the color functions when none is given.
 *
 * @type {import('../type').Move3DGPUColorContext}
 */
export const DEFAULT_COLOR_CONTEXT = { theme: 'light' };

/**
 * Environment / wireframe color: `[r, g, b]` (same space of the svg fills, may exceed 1 for a brighter sky), any css
 * color string, or a function of `context` that returns one of them. A value that is not a color gives the fallback.
 *
 * @param {import('../type').Move3DGPUColor} color
 * @param {[number, number, number]} fallback
 * @param {import('../type').Move3DGPUColorContext} [context]
 * @returns {[number, number, number]}
 */
export const resolveColor = (
    color,
    fallback,
    context = DEFAULT_COLOR_CONTEXT
) => {
    const value = typeof color === 'function' ? color(context) : color;

    if (Array.isArray(value) && value.length >= 3) {
        return [
            Math.max(0, Number(value[0]) || 0),
            Math.max(0, Number(value[1]) || 0),
            Math.max(0, Number(value[2]) || 0),
        ];
    }

    if (typeof value === 'string') return parseColor(value) ?? fallback;

    return fallback;
};

/**
 * @param {import('../type').Move3DGPUWireframe | undefined} wireframe
 * @param {import('../type').Move3DGPUColorContext} [context] - Context of a color function.
 * @returns {ResolvedWireframe}
 */
export const resolveWireframe = (
    wireframe,
    context = DEFAULT_COLOR_CONTEXT
) => {
    const mode = wireframe?.mode ?? 'none';
    if (!WIREFRAME_MODES.has(mode))
        console.warn(`Move3DGPU: unknown wireframe mode "${mode}"`);

    const resolvedMode = WIREFRAME_MODES.has(mode)
        ? /** @type {WireframeMode} */ (mode)
        : 'none';

    return {
        mode: resolvedMode,
        edges: wireframe?.edges === 'front' ? 'front' : 'all',
        rings: Math.max(0, Math.floor(wireframe?.rings ?? 0)),
        width: Math.max(0.5, wireframe?.width ?? 1),
        color: resolveColor(
            wireframe?.color ?? DEFAULT_LINE_COLOR,
            DEFAULT_LINE_COLOR,
            context
        ),
        opacity: clamp01(wireframe?.opacity ?? 1),
        cornerAngle: Math.min(
            180,
            Math.max(1, wireframe?.cornerAngle ?? DEFAULT_CORNER_ANGLE)
        ),
        // Screen space lines between visible solids: `xray` has no solid, `none` no lines.
        intersections:
            wireframe?.intersections === true &&
            (resolvedMode === 'overlay' || resolvedMode === 'hidden'),
        // Same screen space pass, same limits.
        silhouette:
            wireframe?.silhouette === true &&
            (resolvedMode === 'overlay' || resolvedMode === 'hidden'),
    };
};

/**
 * @typedef {object} ResolvedBevel
 * @property {number} segments - Faces of the profile, 0 = no bevel.
 * @property {number} radius - Px with the drawing at `maxWidth`, max inset (reduced locally where the shape is thinner).
 * @property {'all' | 'front' | 'back'} side
 * @property {'flat' | 'smooth'} shading
 * @property {number} cornerTolerance - Fraction of `radius`: concave arcs up to this radius of curvature are corners.
 * @property {import('./bevel-corrections').BevelCorrections} corrections - Every flag resolved
 *   (`./bevel-corrections/index.js`).
 */

const MAX_BEVEL_SEGMENTS = 8;

/**
 * @param {import('../type').Move3DGPUBevel | undefined} bevel
 * @returns {ResolvedBevel}
 */
export const resolveBevel = (bevel) => {
    const segments = Math.floor(Number(bevel?.segments ?? 0) || 0);
    const radius = Number(bevel?.radius ?? 0) || 0;
    const side = bevel?.side ?? 'all';
    if (!['all', 'front', 'back'].includes(side))
        console.warn(`Move3DGPU: unknown bevel side "${side}"`);

    return {
        segments: Math.min(MAX_BEVEL_SEGMENTS, Math.max(0, segments)),
        radius: Math.max(0, radius),
        side: side === 'front' || side === 'back' ? side : 'all',
        shading: bevel?.shading === 'smooth' ? 'smooth' : 'flat',
        cornerTolerance: Math.max(
            0,
            Number(bevel?.cornerTolerance ?? DEFAULT_CORNER_TOLERANCE) || 0
        ),
        corrections: resolveBevelCorrections(bevel?.corrections),
    };
};

/**
 * @typedef {object} ResolvedPrepare
 * @property {number} close - Px with the drawing at `maxWidth`, 0 = off.
 * @property {number} open - Px with the drawing at `maxWidth`, 0 = off.
 */

/**
 * Preparation of the outline of a layer (`../docs/PREPARE.md`): both off by default.
 *
 * @param {import('../type').Move3DGPULayerPrepare | undefined} prepare
 * @returns {ResolvedPrepare}
 */
export const resolvePrepare = (prepare) => ({
    close: Math.max(0, Number(prepare?.close ?? 0) || 0),
    open: Math.max(0, Number(prepare?.open ?? 0) || 0),
});

/**
 * Normalization of self crossing paths at parsing (component `prepare.normalize`): off by default.
 *
 * @param {import('../type').Move3DGPUPrepare['normalize']} normalize
 * @returns {false | 'auto' | true}
 */
export const resolveNormalize = (normalize) => {
    if (normalize === undefined || normalize === false) return false;
    if (normalize === true || normalize === 'auto') return normalize;
    console.warn(`Move3DGPU: unknown prepare.normalize "${normalize}"`);
    return false;
};

/**
 * @typedef {object} ResolvedShadow
 * @property {boolean} enabled
 * @property {number} strength - 0..1.
 * @property {number} softness - Css px.
 * @property {number} bias - Css px.
 * @property {number} mapSize - Texels.
 * @property {number} fitDepth - Css px, Infinity = no limit.
 */

const MIN_SHADOW_MAP_SIZE = 256;
const MAX_SHADOW_MAP_SIZE = 4096;

/**
 * @param {import('../type').Move3DGPUShadow | undefined} shadow
 * @returns {ResolvedShadow}
 */
export const resolveShadow = (shadow) => {
    const mapSize = Math.round(Number(shadow?.mapSize ?? 2048)) || 2048;
    const fitDepth = Number(shadow?.fitDepth ?? Infinity);

    return {
        enabled: shadow?.enabled === true,
        // `|| 0`: a value that is not a number turns the shadows off instead of reaching the shader as NaN.
        strength: clamp01(Number(shadow?.strength ?? 0.6) || 0),
        softness: Math.max(0, Number(shadow?.softness ?? 2) || 0),
        bias: Math.max(0, Number(shadow?.bias ?? 1) || 0),
        mapSize: Math.min(
            MAX_SHADOW_MAP_SIZE,
            Math.max(MIN_SHADOW_MAP_SIZE, mapSize)
        ),
        fitDepth: fitDepth > 0 ? fitDepth : Infinity,
    };
};
