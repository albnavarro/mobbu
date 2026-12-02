import { getDoubleArea } from './quantize';

/**
 * Simplification of the rings that come out of the union: double points, points (nearly) on the line of their
 * neighbours, short spikes (a point within the tolerance of the segment between its neighbours), zero width spikes.
 *
 * Only new points are removed: a point that took back the coordinates of a vertex of the svg (`finish` in
 * `./index.js`) stays, so where nothing changed the outline is the one of the svg, vertex by vertex.
 */

/**
 * Distance of p from the segment a -> b.
 *
 * @param {number} px
 * @param {number} py
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @returns {number}
 */
const getSegmentDistance = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t =
        lengthSquared > 0
            ? Math.min(
                  1,
                  Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSquared)
              )
            : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

/**
 * @param {number[]} points - Flat ring.
 * @param {Uint8Array} protectedFlags - One flag per point, 1 = never removed (a duplicate or a zero width spike
 *   excepted).
 * @param {number} tolerance - Same units of the points.
 * @returns {number[] | null} Null when the ring degenerates (less than 3 points or no area).
 */
export const simplifyRing = (points, protectedFlags, tolerance) => {
    let x = [];
    let y = [];
    let keep = [];

    for (let index = 0; index < points.length; index += 2) {
        x.push(points[index]);
        y.push(points[index + 1]);
        keep.push(protectedFlags[index / 2] === 1);
    }

    let isChanged = true;
    while (isChanged && x.length >= 3) {
        isChanged = false;

        /**
        @type {number[]}
        */
        const nextX = [];

        /**
        @type {number[]}
        */
        const nextY = [];

        /**
        @type {boolean[]}
        */
        const nextKeep = [];
        const count = x.length;

        for (let index = 0; index < count; index++) {
            const previousX = nextX.length > 0 ? nextX.at(-1) : x.at(-1);
            const previousY = nextY.length > 0 ? nextY.at(-1) : y.at(-1);
            const next = (index + 1) % count;
            const isDuplicate =
                x[index] === previousX && y[index] === previousY;

            // Zero width spike (a -> b -> a): two points snapped back to the same vertex, b goes even if protected.
            const isSpike = x[next] === previousX && y[next] === previousY;
            const isRedundant =
                isSpike ||
                (keep[index] === false &&
                    getSegmentDistance(
                        x[index],
                        y[index],
                        /** @type {number} */ (previousX),
                        /** @type {number} */ (previousY),
                        x[next],
                        y[next]
                    ) <= tolerance);

            if (isDuplicate || isRedundant) {
                // A duplicate of a protected point keeps the flag on the copy that stays.
                if (isDuplicate && keep[index] === true && nextKeep.length > 0)
                    nextKeep[nextKeep.length - 1] = true;
                isChanged = true;
                continue;
            }

            nextX.push(x[index]);
            nextY.push(y[index]);
            nextKeep.push(keep[index]);
        }

        x = nextX;
        y = nextY;
        keep = nextKeep;
    }

    if (x.length < 3) return null;

    const result = x.flatMap((value, index) => [value, y[index]]);
    return getDoubleArea(result) === 0 ? null : result;
};
