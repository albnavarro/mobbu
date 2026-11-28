import { parseColor } from './svg-to-shapes';

/**
 * Material presets and per node material buffer.
 *
 * Buffer layout (8 x float32 per node, matches `Material` in shader.js): surface = (roughness, metalness, specular,
 * opacity) extra = (iridescence, 0, 0, 0)
 */

const FLOATS_PER_MATERIAL = 8;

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
 * @param {ResolvedMaterial[]} materials - One entry per node, in node index order.
 * @returns {Float32Array}
 */
export const buildMaterialBuffer = (materials) => {
    const data = new Float32Array(
        Math.max(1, materials.length) * FLOATS_PER_MATERIAL
    );

    for (const [index, material] of materials.entries()) {
        data.set(
            [
                material.roughness,
                material.metalness,
                material.specular,
                material.opacity,
                material.iridescence,
                0,
                0,
                0,
            ],
            index * FLOATS_PER_MATERIAL
        );
    }

    return data;
};

/**
 * Environment color: `[r, g, b]` (linear, may exceed 1 for a brighter sky) or any css color string.
 *
 * @param {import('../type').Move3DGPUColor} value
 * @param {[number, number, number]} fallback
 * @returns {[number, number, number]}
 */
export const resolveEnvironmentColor = (value, fallback) => {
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
