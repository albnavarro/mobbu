/**
 * Taper of the solids (`docs/TAPER.md`): the section scales along the depth, the front face never moves. Static: applied
 * once to the mesh of `buildMesh`, on the CPU, before the bend (which bends the tapered solid in the shader).
 *
 * - Problem: an extruded shape is a prism, its walls are straight. `taper` narrows (or widens) it toward the back,
 *   `bulge` rounds it in the middle (barrel) or pinches it (hourglass), the drawing seen from the front stays the same.
 * - Fix: every shape scales around the center of its own box (no shape slides toward the center of the layer), by a
 *   factor `s(t)` of the normalized depth `t` (0 front, 1 back). A scale around a point never makes crossings nor
 *   changes the topology (an offset would). `linear` keeps the walls flat (trapezoids): exact without new vertices. The
 *   curves cut the mesh along the depth first (`segments` planes, `./mesh.js`), the caps are not touched by the cuts.
 * - Depth: the z of a vertex holds the paint order offset of its shape (`PAINT_ORDER_STEP` in `../extrude.js`), the
 *   shape range records it (`zOffset`): `t` comes from the geometric depth, the front cap is exactly at `t = 0`.
 * - Off: `scale: 1` (default), or no `taper` prop. Then `taperMesh` is not called and the mesh is the one of today.
 *
 * Profiles, with the remap `g` (Schlick bias) that puts `g(center) = 0.5`:
 *
 * - `taper` linear: `s = 1 + (k − 1) t`
 * - `taper` s: `s = 1 + (k − 1) (1 − cos(π g)) / 2` (slope 0 at both faces, inflection at `center`)
 * - `bulge`: `s = 1 + (k − 1) sin(π g)` (1 at both faces, `k` at `center`, an arc)
 *
 * Normals: inverse transpose of the jacobian, in px (`q` = position from the center of the shape in px):
 * `n' = (n.xy / s, n.z − ds/dz × (q · n.xy) / s)`, normalized.
 */

import { FLOATS_PER_LINE, FLOATS_PER_VERTEX } from '../extrude';
import { sliceMesh } from './mesh';

const MIN_SCALE = 0.05;
const MAX_SCALE = 4;
const MIN_CENTER = 0.05;
const MAX_CENTER = 0.95;
const DEFAULT_SEGMENTS = 8;
const MAX_SEGMENTS = 64;

/**
 * Below this the scale is 1: the taper is off.
 */
const SCALE_EPSILON = 1e-6;

/**
 * @typedef {object} ResolvedTaper
 * @property {boolean} isActive - `scale` not 1.
 * @property {'taper' | 'bulge'} mode
 * @property {number} scale - 0.05..4.
 * @property {'linear' | 's'} curve - Always `linear` / `s` for `taper`; `bulge` is an arc (curve not used).
 * @property {number} center - 0.05..0.95.
 * @property {number} segments - Bands along the depth of the curves, 1..64.
 */

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
const toNumber = (value, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
};

/**
 * @param {import('../../type').Move3DGPUTaper | undefined} taper
 * @returns {ResolvedTaper}
 */
export const resolveTaper = (taper) => {
    const mode = taper?.mode ?? 'taper';
    if (mode !== 'taper' && mode !== 'bulge')
        console.warn(`Move3DGPU: unknown taper mode "${mode}"`);

    const curve = taper?.curve ?? 'linear';
    if (curve !== 'linear' && curve !== 's')
        console.warn(`Move3DGPU: unknown taper curve "${curve}"`);

    const scale = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, toNumber(taper?.scale, 1))
    );
    const segments = Math.round(toNumber(taper?.segments, DEFAULT_SEGMENTS));

    return {
        isActive: Math.abs(scale - 1) > SCALE_EPSILON,
        mode: mode === 'bulge' ? 'bulge' : 'taper',
        scale,
        curve: curve === 's' ? 's' : 'linear',
        center: Math.min(
            MAX_CENTER,
            Math.max(MIN_CENTER, toNumber(taper?.center, 0.5))
        ),
        segments: Math.min(MAX_SEGMENTS, Math.max(1, segments)),
    };
};

/**
 * Straight walls: no cuts needed.
 *
 * @param {ResolvedTaper} taper
 * @returns {boolean}
 */
const isLinear = (taper) => taper.mode === 'taper' && taper.curve === 'linear';

/**
 * Scale and its derivative along `t` (`out[0]`, `out[1]`).
 *
 * @param {ResolvedTaper} taper
 * @param {number} t - 0 front, 1 back.
 * @param {Float64Array | number[]} out
 */
export const getTaperProfile = (taper, t, out) => {
    const amount = taper.scale - 1;

    if (isLinear(taper)) {
        out[0] = 1 + amount * t;
        out[1] = amount;
        return;
    }

    // Schlick bias: g(0) = 0, g(center) = 0.5, g(1) = 1, monotonic.
    const bias = 1 / (1 - taper.center) - 2;
    const denominator = bias * (1 - t) + 1;
    const g = t / denominator;
    const slope = (bias + 1) / (denominator * denominator);

    if (taper.mode === 'bulge') {
        out[0] = 1 + amount * Math.sin(Math.PI * g);
        out[1] = amount * Math.PI * Math.cos(Math.PI * g) * slope;
        return;
    }

    out[0] = 1 + (amount * (1 - Math.cos(Math.PI * g))) / 2;
    out[1] = ((amount * Math.PI) / 2) * Math.sin(Math.PI * g) * slope;
};

/**
 * Normalized depths of the cuts of a curve: uniform in `g` (inverse of the bias), denser where the curve changes
 * faster. None for `linear`.
 *
 * @param {ResolvedTaper} taper
 * @returns {number[]} Ascending, inside (0, 1).
 */
export const getTaperCuts = (taper) => {
    if (isLinear(taper)) return [];

    const bias = 1 / (1 - taper.center) - 2;
    return Array.from({ length: taper.segments - 1 }, (_, index) => {
        const g = (index + 1) / taper.segments;
        return (g * (bias + 1)) / (1 + g * bias);
    });
};

/**
 * Profile of one point (`getTaperProfile`), reused: `taperInto` allocates nothing.
 */
const PROFILE = new Float64Array(2);

/**
 * @typedef {object} TaperFrame
 * @property {ResolvedTaper} taper
 * @property {number} centerX - Center of the box of the shape (centered svg units).
 * @property {number} centerY
 * @property {number} zOffset - Px: paint order offset of the shape, z of its front cap.
 * @property {number} depth - Px: extrude of the node.
 * @property {number} svgScale - Svg units -> px (normals are in px).
 */

/**
 * Tapered position (and normal) of the vertex at `offset` of `data`, in place.
 *
 * @param {TaperFrame} frame
 * @param {Float32Array | Float64Array} data
 * @param {number} offset - Index of x.
 * @param {boolean} hasNormal - Vertices: normal at `offset + 3`. Segment ends: no normal.
 */
export const taperInto = (frame, data, offset, hasNormal) => {
    const { taper, centerX, centerY, zOffset, depth, svgScale } = frame;
    // Clamped: the z of the faces is rounded to float32, a few 1e-9 outside 0..1.
    const t = Math.min(1, Math.max(0, (zOffset - data[offset + 2]) / depth));
    getTaperProfile(taper, t, PROFILE);
    const scale = PROFILE[0];

    const qx = data[offset] - centerX;
    const qy = data[offset + 1] - centerY;
    data[offset] = centerX + qx * scale;
    data[offset + 1] = centerY + qy * scale;

    if (!hasNormal) return;

    // ds/dz (px): t grows toward the back (z decreasing). On the faces too (t = 0, t = 1): the wall leaves them with
    // the slope of the profile, the caps have no horizontal normal to tilt.
    const scaleSlope = -PROFILE[1] / depth;
    const nx = data[offset + 3];
    const ny = data[offset + 4];
    const nz = data[offset + 5];
    const tx = nx / scale;
    const ty = ny / scale;
    const tz = nz - (scaleSlope * svgScale * (qx * nx + qy * ny)) / scale;
    const length = Math.hypot(tx, ty, tz) || 1;
    data[offset + 3] = tx / length;
    data[offset + 4] = ty / length;
    data[offset + 5] = tz / length;
};

/**
 * @typedef {import('../extrude').ShapeRange} ShapeRange
 */

/**
 * @typedef {import('../extrude').Bounds} Bounds
 */

/**
 * Taper of the mesh of `buildMesh`, shape by shape: the shapes of the tapered nodes are cut along the depth (curves
 * only) and scaled, the others are copied. Same format as `buildMesh` (shapes included, for the slicing of the bend),
 * plus the box of every tapered node after the taper (shadow volume: `scale > 1` goes out of the flat box).
 *
 * @param {object} params
 * @param {Float32Array} params.vertices
 * @param {Float32Array} params.lines
 * @param {number} params.testedLineCount
 * @param {ShapeRange[]} params.shapes
 * @param {Map<number, ResolvedTaper>} params.tapers - Tapered nodes only.
 * @param {number} params.svgScale
 * @returns {{
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     ranges: Map<number, { first: number; count: number }>;
 *     lines: Float32Array;
 *     testedLineCount: number;
 *     xrayLineCount: number;
 *     shapes: ShapeRange[];
 *     extents: Map<number, Bounds>;
 * }}
 */
export const taperMesh = ({
    vertices,
    lines,
    testedLineCount,
    shapes,
    tapers,
    svgScale,
}) => {
    const sliced = sliceMesh({
        vertices,
        lines,
        testedLineCount,
        shapes,
        slicing: new Map(),
        getShapeSlicing: (shape) => {
            const taper = tapers.get(shape.nodeIndex);
            if (!taper || shape.depth <= 0) return;

            const cuts = getTaperCuts(taper);
            if (cuts.length === 0) return;

            // Sorted ascending: from the back (lowest z) to the front.
            const values = cuts
                .map((t) => shape.zOffset - t * shape.depth)
                .toSorted((a, b) => a - b);
            return [{ axis: [0, 0, 1], values }];
        },
    });

    /**
    @type {Map<number, Bounds>}
    */
    const extents = new Map();

    for (const shape of sliced.shapes) {
        const taper = tapers.get(shape.nodeIndex);
        if (!taper || shape.depth <= 0) continue;

        /**
        @type {TaperFrame}
        */
        const frame = {
            taper,
            centerX: shape.centerX,
            centerY: shape.centerY,
            zOffset: shape.zOffset,
            depth: shape.depth,
            svgScale,
        };

        const extent = extents.get(shape.nodeIndex) ?? {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity,
        };
        extents.set(shape.nodeIndex, extent);

        const end = (shape.first + shape.count) * FLOATS_PER_VERTEX;
        for (
            let offset = shape.first * FLOATS_PER_VERTEX;
            offset < end;
            offset += FLOATS_PER_VERTEX
        ) {
            taperInto(frame, sliced.vertices, offset, true);
            const x = sliced.vertices[offset];
            const y = sliced.vertices[offset + 1];
            extent.minX = Math.min(extent.minX, x);
            extent.minY = Math.min(extent.minY, y);
            extent.maxX = Math.max(extent.maxX, x);
            extent.maxY = Math.max(extent.maxY, y);
        }

        const lineFirst =
            shape.lineFirst + (shape.isXray ? sliced.testedLineCount : 0);
        const lineEnd = (lineFirst + shape.lineCount) * FLOATS_PER_LINE;
        for (
            let offset = lineFirst * FLOATS_PER_LINE;
            offset < lineEnd;
            offset += FLOATS_PER_LINE
        ) {
            taperInto(frame, sliced.lines, offset, false);
            taperInto(frame, sliced.lines, offset + 3, false);
        }
    }

    return { ...sliced, extents };
};
