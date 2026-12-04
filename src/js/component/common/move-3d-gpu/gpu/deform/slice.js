/**
 * Slicing of triangles and segments with a family of parallel planes (`DEFORM.md` §3): pure geometry, no knowledge of
 * the bend.
 *
 * The deformation of the vertex shader is smooth but not linear: a long triangle stays straight while the surface it
 * stands for bends. Cutting it where the planes cross it gives the shader vertices to work on.
 *
 * - A plane is `dot(position, axis) = value`. Every triangle is split in the bands between the planes that cross it:
 *   each band is a convex polygon (3..5 sides), fanned into triangles.
 * - No cracks: the point where an edge meets a plane is always computed from the original edge, from its end with the
 *   lower value toward the other one. Two triangles sharing the edge (and a wireframe segment lying on it) get the very
 *   same floats.
 * - Position, normal and color of the new vertices are interpolated along the cut edge, the node index is copied.
 * - Without planes inside a triangle (or segment) its floats are copied unchanged.
 * - Hot path of the scene build (every triangle of a bent node goes through here): no allocation per triangle, the
 *   boundary of a cut triangle lives in scratch arrays reused by every call.
 */

import { FLOATS_PER_LINE, FLOATS_PER_VERTEX } from '../extrude';
import { reserveFloats } from './float-buffer';

/**
 * Interpolated attributes of a vertex: position, normal, color (the node index is copied).
 */
const VERTEX_ATTRIBUTES = 9;

/**
 * @typedef {object} SlicePlanes
 * @property {[number, number, number]} axis - Normal of the planes, in the space of the positions.
 * @property {number[]} values - Plane positions along `axis`, sorted ascending.
 */

/**
 * First index of `values` greater than `value` (binary search).
 *
 * @param {number[]} values
 * @param {number} value
 * @returns {number}
 */
const upperBound = (values, value) => {
    let low = 0;
    let high = values.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (values[middle] <= value) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
};

/**
 * First index of `values` greater than or equal to `value`.
 *
 * @param {number[]} values
 * @param {number} value
 * @returns {number}
 */
const lowerBound = (values, value) => {
    let low = 0;
    let high = values.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (values[middle] < value) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
};

/**
 * Boundary of the triangle being cut: its vertices and the cuts of its edges, in boundary order. Every point has
 * `VERTEX_ATTRIBUTES` floats and the bands it belongs to (0 = below the first plane crossing the triangle): a cut point
 * lies on the border of two bands, a vertex on a plane too.
 */
let boundaryCapacity = 64;
let boundaryAttributes = new Float64Array(boundaryCapacity * VERTEX_ATTRIBUTES);
let boundaryFirstBand = new Int32Array(boundaryCapacity);
let boundaryLastBand = new Int32Array(boundaryCapacity);

/**
 * Boundary points of the band being fanned.
 */
let polygon = new Int32Array(boundaryCapacity);

/**
 * @param {number} points
 */
const reserveBoundary = (points) => {
    if (points <= boundaryCapacity) return;

    boundaryCapacity = Math.max(points, boundaryCapacity * 2);
    boundaryAttributes = new Float64Array(boundaryCapacity * VERTEX_ATTRIBUTES);
    boundaryFirstBand = new Int32Array(boundaryCapacity);
    boundaryLastBand = new Int32Array(boundaryCapacity);
    polygon = new Int32Array(boundaryCapacity);
};

/**
 * Triangles (`FLOATS_PER_VERTEX` floats per vertex) cut by the planes, appended to `out`.
 *
 * @param {object} params
 * @param {ArrayLike<number>} params.data
 * @param {number} params.first - First vertex.
 * @param {number} params.count - Vertices, a multiple of 3.
 * @param {SlicePlanes} params.planes
 * @param {import('./float-buffer').FloatBuffer} params.out
 */
export const sliceTriangles = ({ data, first, count, planes, out }) => {
    const { values } = planes;
    const [ax, ay, az] = planes.axis;
    const triangleFloats = 3 * FLOATS_PER_VERTEX;

    for (let triangle = 0; triangle < count; triangle += 3) {
        const offset = (first + triangle) * FLOATS_PER_VERTEX;
        const value0 =
            data[offset] * ax + data[offset + 1] * ay + data[offset + 2] * az;
        const value1 =
            data[offset + FLOATS_PER_VERTEX] * ax +
            data[offset + FLOATS_PER_VERTEX + 1] * ay +
            data[offset + FLOATS_PER_VERTEX + 2] * az;
        const value2 =
            data[offset + 2 * FLOATS_PER_VERTEX] * ax +
            data[offset + 2 * FLOATS_PER_VERTEX + 1] * ay +
            data[offset + 2 * FLOATS_PER_VERTEX + 2] * az;

        // Planes strictly inside the triangle: `firstPlane` .. `lastPlane - 1`.
        const firstPlane = upperBound(values, Math.min(value0, value1, value2));
        const lastPlane = lowerBound(values, Math.max(value0, value1, value2));

        if (firstPlane >= lastPlane) {
            reserveFloats(out, triangleFloats);
            const target = out.data;
            let cursor = out.length;
            for (let index = 0; index < triangleFloats; index++)
                target[cursor++] = data[offset + index];
            out.length = cursor;
            continue;
        }

        const nodeIndex = data[offset + VERTEX_ATTRIBUTES];
        const bands = lastPlane - firstPlane;

        // Every plane inside crosses two edges.
        reserveBoundary(3 + 2 * bands);
        let points = 0;

        for (let corner = 0; corner < 3; corner++) {
            const start = offset + corner * FLOATS_PER_VERTEX;
            const end = offset + ((corner + 1) % 3) * FLOATS_PER_VERTEX;
            const startValue =
                corner === 0 ? value0 : corner === 1 ? value1 : value2;
            const endValue =
                corner === 0 ? value1 : corner === 1 ? value2 : value0;

            /**
             * A vertex on a plane belongs to the bands on both sides of it.
             */
            let base = points * VERTEX_ATTRIBUTES;
            for (let index = 0; index < VERTEX_ATTRIBUTES; index++)
                boundaryAttributes[base + index] = data[start + index];
            boundaryFirstBand[points] =
                lowerBound(values, startValue) - firstPlane;
            boundaryLastBand[points] =
                upperBound(values, startValue) - firstPlane;
            points++;

            if (startValue === endValue) continue;

            /**
             * Cuts of the edge, from its end with the lower value toward the other one (the same floats on the
             * triangle sharing the edge), stored in the direction of the boundary.
             */
            const isAscending = startValue < endValue;
            const lo = isAscending ? start : end;
            const hi = isAscending ? end : start;
            const loValue = isAscending ? startValue : endValue;
            const hiValue = isAscending ? endValue : startValue;
            const from = upperBound(values, loValue);
            const to = lowerBound(values, hiValue);

            for (let step = 0; step < to - from; step++) {
                const plane = isAscending ? from + step : to - 1 - step;
                const fraction =
                    (values[plane] - loValue) / (hiValue - loValue);

                base = points * VERTEX_ATTRIBUTES;
                for (let index = 0; index < VERTEX_ATTRIBUTES; index++) {
                    const value = data[lo + index];
                    boundaryAttributes[base + index] =
                        value + (data[hi + index] - value) * fraction;
                }
                boundaryFirstBand[points] = plane - firstPlane;
                boundaryLastBand[points] = plane - firstPlane + 1;
                points++;
            }
        }

        /**
         * Every band: the boundary points it contains, in boundary order (a convex polygon, a contiguous run of the
         * cyclic boundary), fanned from its first point.
         */
        for (let band = 0; band <= bands; band++) {
            let sides = 0;
            for (let point = 0; point < points; point++) {
                if (
                    boundaryFirstBand[point] <= band &&
                    boundaryLastBand[point] >= band
                )
                    polygon[sides++] = point;
            }

            if (sides < 3) continue;

            reserveFloats(out, (sides - 2) * triangleFloats);
            const target = out.data;
            let cursor = out.length;

            for (let index = 1; index < sides - 1; index++) {
                for (let corner = 0; corner < 3; corner++) {
                    const point =
                        polygon[corner === 0 ? 0 : index + corner - 1];
                    const base = point * VERTEX_ATTRIBUTES;
                    for (let item = 0; item < VERTEX_ATTRIBUTES; item++)
                        target[cursor++] = boundaryAttributes[base + item];
                    target[cursor++] = nodeIndex;
                }
            }

            out.length = cursor;
        }
    }
};

/**
 * Segments (`FLOATS_PER_LINE` floats: start.xyz, end.xyz, node index) cut by the planes, appended to `out` in their
 * original direction. Same cut points of the triangle edges they lie on.
 *
 * @param {object} params
 * @param {ArrayLike<number>} params.data
 * @param {number} params.first - First segment.
 * @param {number} params.count - Segments.
 * @param {SlicePlanes} params.planes
 * @param {import('./float-buffer').FloatBuffer} params.out
 */
export const sliceSegments = ({ data, first, count, planes, out }) => {
    const { values } = planes;
    const [ax, ay, az] = planes.axis;

    for (let segment = first; segment < first + count; segment++) {
        const start = segment * FLOATS_PER_LINE;
        const end = start + 3;
        const nodeIndex = data[start + 6];
        const startValue =
            data[start] * ax + data[start + 1] * ay + data[start + 2] * az;
        const endValue =
            data[end] * ax + data[end + 1] * ay + data[end + 2] * az;
        const isAscending = startValue < endValue;
        const loValue = isAscending ? startValue : endValue;
        const hiValue = isAscending ? endValue : startValue;
        const from = upperBound(values, loValue);
        const to = lowerBound(values, hiValue);
        const cuts = Math.max(0, to - from);

        reserveFloats(out, (cuts + 1) * FLOATS_PER_LINE);
        const target = out.data;
        let cursor = out.length;

        const lo = isAscending ? start : end;
        const hi = isAscending ? end : start;
        let x = data[start];
        let y = data[start + 1];
        let z = data[start + 2];

        // One piece per cut, from the previous point to the cut.
        for (let step = 0; step < cuts; step++) {
            const plane = isAscending ? from + step : to - 1 - step;
            const fraction = (values[plane] - loValue) / (hiValue - loValue);
            const cutX = data[lo] + (data[hi] - data[lo]) * fraction;
            const cutY =
                data[lo + 1] + (data[hi + 1] - data[lo + 1]) * fraction;
            const cutZ =
                data[lo + 2] + (data[hi + 2] - data[lo + 2]) * fraction;

            target[cursor++] = x;
            target[cursor++] = y;
            target[cursor++] = z;
            target[cursor++] = cutX;
            target[cursor++] = cutY;
            target[cursor++] = cutZ;
            target[cursor++] = nodeIndex;

            x = cutX;
            y = cutY;
            z = cutZ;
        }

        // Last piece (the whole segment without cuts).
        target[cursor++] = x;
        target[cursor++] = y;
        target[cursor++] = z;
        target[cursor++] = data[end];
        target[cursor++] = data[end + 1];
        target[cursor++] = data[end + 2];
        target[cursor++] = nodeIndex;
        out.length = cursor;
    }
};
