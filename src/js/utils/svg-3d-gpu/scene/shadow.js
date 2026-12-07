import { deformInto, isDeformed } from '../gpu/deform/point';

/**
 * Bent point of a sample (`deformInto`: position xyz, normal xyz), float64 as the points it comes from.
 */
const DEFORMED = new Float64Array(6);

/**
 * Shadow map: fit margin (css px) around the casters, and the step the map size is rounded up to. Fitted every frame,
 * the map would move by fractions of a texel as the scene rotates and the shadow edges would shimmer: the size changes
 * only by whole steps, the center moves by whole texels.
 */
const SHADOW_FIT_MARGIN = 16;
const SHADOW_SIZE_STEP = 64;

/**
 * Result of `computeShadowProjection`, reused (synchronous, read right after the call): a frame allocates nothing.
 */
const SHADOW_PROJECTION = { size: 0, depthRange: 0 };

/**
 * Samples per axis of the box of a deformed caster (`computeShadowProjection`).
 */
const SHADOW_DEFORM_SAMPLES = 9;

/**
 * Sample `index` of `count` evenly spaced values from `min` to `max`. The two ends are `min` and `max` themselves, not
 * an interpolation: with 2 samples the corners of the box, the same floats of a scene without bend.
 *
 * @param {number} min
 * @param {number} max
 * @param {number} index
 * @param {number} count
 * @returns {number}
 */
const getBoxSample = (min, max, index, count) => {
    if (index === 0) return min;
    if (index === count - 1) return max;
    return min + (max - min) * (index / (count - 1));
};

/**
 * Orthographic light projection fitted on the casters of the current frame (world space, css px).
 *
 * Light space: `right` / `up` span the map, `forward` is the light direction (toward the light). Depth 0 = closest to
 * the light.
 *
 * @param {object} params
 * @param {import('./mesh').ShadowCaster[]} params.casters
 * @param {Float32Array} params.models - Current world matrices (16 floats per node).
 * @param {number} params.scale - Svg units -> px.
 * @param {[number, number, number]} params.lightDirection - Toward the light, not normalized.
 * @param {number} params.mapSize - Texels.
 * @param {number} params.fitDepth - Css px: casters are fitted only up to this depth from their front face (Infinity
 *   = whole solid). What is beyond falls outside the map: it casts no shadow.
 * @param {Float32Array} params.out - Light view projection.
 * @param {Float32Array} [params.deforms] - Deformations of the frame (`computeDeforms`): a deformed caster is fitted
 *   on a grid of deformed points of its box instead of its 8 corners.
 * @returns {{ size: number; depthRange: number } | null} Map side and depth range in css px (shared object, valid
 *   until the next call), null without casters.
 */
export const computeShadowProjection = ({
    casters,
    models,
    scale,
    lightDirection,
    mapSize,
    fitDepth,
    out,
    deforms,
}) => {
    if (casters.length === 0) return null;

    const [lx, ly, lz] = lightDirection;
    const lightLength = Math.hypot(lx, ly, lz) || 1;
    const fx = lx / lightLength;
    const fy = ly / lightLength;
    const fz = lz / lightLength;

    // right = normalize(reference x forward), reference = y axis (x axis when the light is almost vertical).
    const isVertical = Math.abs(fy) > 0.99;
    const refX = isVertical ? 1 : 0;
    const refY = isVertical ? 0 : 1;
    let rx = refY * fz;
    let ry = -refX * fz;
    let rz = refX * fy - refY * fx;
    const rightLength = Math.hypot(rx, ry, rz) || 1;
    rx /= rightLength;
    ry /= rightLength;
    rz /= rightLength;

    // up = forward x right
    const ux = fy * rz - fz * ry;
    const uy = fz * rx - fx * rz;
    const uz = fx * ry - fy * rx;

    let minA = Infinity;
    let maxA = -Infinity;
    let minB = Infinity;
    let maxB = -Infinity;
    let minD = Infinity;
    let maxD = -Infinity;

    for (const caster of casters) {
        const offset = caster.nodeIndex * 16;
        const node = caster.nodeIndex;
        const isCasterDeformed =
            deforms !== undefined && isDeformed(deforms, node);
        const minZ = Math.max(caster.minZ, -fitDepth);

        /**
         * Samples of the box: the 8 corners, a grid in xy when bent (the extremes of an arc can fall inside the box).
         */
        const samplesXY = isCasterDeformed ? SHADOW_DEFORM_SAMPLES : 2;

        for (let sample = 0; sample < samplesXY * samplesXY * 2; sample++) {
            const indexX = sample % samplesXY;
            const indexY = Math.floor(sample / samplesXY) % samplesXY;
            let x =
                getBoxSample(caster.minX, caster.maxX, indexX, samplesXY) *
                scale;
            let y =
                getBoxSample(caster.minY, caster.maxY, indexY, samplesXY) *
                scale;
            let z = sample < samplesXY * samplesXY ? minZ : caster.maxZ;

            if (isCasterDeformed) {
                deformInto(deforms, node, x, y, z, 0, 0, 1, DEFORMED);
                x = DEFORMED[0];
                y = DEFORMED[1];
                z = DEFORMED[2];
            }

            const wx =
                models[offset] * x +
                models[offset + 4] * y +
                models[offset + 8] * z +
                models[offset + 12];
            const wy =
                models[offset + 1] * x +
                models[offset + 5] * y +
                models[offset + 9] * z +
                models[offset + 13];
            const wz =
                models[offset + 2] * x +
                models[offset + 6] * y +
                models[offset + 10] * z +
                models[offset + 14];

            const a = rx * wx + ry * wy + rz * wz;
            const b = ux * wx + uy * wy + uz * wz;
            const d = fx * wx + fy * wy + fz * wz;

            minA = Math.min(minA, a);
            maxA = Math.max(maxA, a);
            minB = Math.min(minB, b);
            maxB = Math.max(maxB, b);
            minD = Math.min(minD, d);
            maxD = Math.max(maxD, d);
        }
    }

    if (!Number.isFinite(minA)) return null;

    const size =
        Math.ceil(
            (Math.max(maxA - minA, maxB - minB) + SHADOW_FIT_MARGIN * 2) /
                SHADOW_SIZE_STEP
        ) * SHADOW_SIZE_STEP;
    const texel = size / mapSize;
    const centerA = Math.round((minA + maxA) / 2 / texel) * texel;
    const centerB = Math.round((minB + maxB) / 2 / texel) * texel;
    const near = maxD + SHADOW_FIT_MARGIN;
    const depthRange = near - minD + SHADOW_FIT_MARGIN;

    const sx = 2 / size;
    const sz = 1 / depthRange;

    // clip.x = (a - centerA) * sx, clip.y = (b - centerB) * sx, clip.z = (near - d) * sz.
    out[0] = rx * sx;
    out[4] = ry * sx;
    out[8] = rz * sx;
    out[12] = -centerA * sx;
    out[1] = ux * sx;
    out[5] = uy * sx;
    out[9] = uz * sx;
    out[13] = -centerB * sx;
    out[2] = -fx * sz;
    out[6] = -fy * sz;
    out[10] = -fz * sz;
    out[14] = near * sz;
    out[3] = 0;
    out[7] = 0;
    out[11] = 0;
    out[15] = 1;

    SHADOW_PROJECTION.size = size;
    SHADOW_PROJECTION.depthRange = depthRange;

    return SHADOW_PROJECTION;
};
