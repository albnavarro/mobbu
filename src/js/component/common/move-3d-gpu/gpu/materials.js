import { parseColor } from './svg-to-shapes';

/**
 * Material presets and per node material buffer.
 *
 * Buffer layout (12 x float32 per node, matches `Material` in shader.js):
 *
 * - Surface = (roughness, metalness, specular, opacity)
 * - Extra = (iridescence, wireframe line opacity, 0, 0)
 * - Line = (wireframe color rgb, wireframe line width in css px)
 */

const FLOATS_PER_MATERIAL = 12;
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
 * @param {{ material: ResolvedMaterial; wireframe: ResolvedWireframe }[]} items - One entry per node, in node index
 *   order.
 * @returns {Float32Array}
 */
export const buildMaterialBuffer = (items) => {
    const data = new Float32Array(
        Math.max(1, items.length) * FLOATS_PER_MATERIAL
    );

    for (const [index, { material, wireframe }] of items.entries()) {
        data.set(
            [
                material.roughness,
                material.metalness,
                material.specular,
                material.opacity,
                material.iridescence,
                wireframe.opacity,
                0,
                0,
                ...wireframe.color,
                wireframe.width,
            ],
            index * FLOATS_PER_MATERIAL
        );
    }

    return data;
};

/**
 * Environment / wireframe color: `[r, g, b]` (same space of the svg fills, may exceed 1 for a brighter sky) or any css
 * color string. A string that is not a css color gives the fallback.
 *
 * @param {import('../type').Move3DGPUColor} value
 * @param {[number, number, number]} fallback
 * @returns {[number, number, number]}
 */
export const resolveColor = (value, fallback) => {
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
 * @returns {ResolvedWireframe}
 */
export const resolveWireframe = (wireframe) => {
    const mode = wireframe?.mode ?? 'none';
    if (!WIREFRAME_MODES.has(mode))
        console.warn(`Move3DGPU: unknown wireframe mode "${mode}"`);

    return {
        mode: WIREFRAME_MODES.has(mode)
            ? /** @type {WireframeMode} */ (mode)
            : 'none',
        edges: wireframe?.edges === 'front' ? 'front' : 'all',
        rings: Math.max(0, Math.floor(wireframe?.rings ?? 0)),
        width: Math.max(0.5, wireframe?.width ?? 1),
        color: resolveColor(
            wireframe?.color ?? DEFAULT_LINE_COLOR,
            DEFAULT_LINE_COLOR
        ),
        opacity: clamp01(wireframe?.opacity ?? 1),
        cornerAngle: Math.min(
            180,
            Math.max(1, wireframe?.cornerAngle ?? DEFAULT_CORNER_ANGLE)
        ),
    };
};
