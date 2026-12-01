/**
 * CORRECTION: cleanup of the svg outline (optional, `bevel.corrections.cleanup`).
 *
 * - Problem: a micro edge (short compared with the bevel radius and with both its neighbours: a tiny chamfer or a
 *   double node left by Inkscape at a corner, a hair between two sharp corners) is a side of its own for the bevel: two
 *   junctions a hair apart, a corner point measured on a side that does not really exist.
 * - Case: `letter_r_fill` (rdp), an edge of 0.02 svg units next to one of 34; `sign` (mob-01).
 * - Fix: the micro edge is merged into the corner it cuts off, before the bevel. It changes the outline of the layer
 *   (walls included) by a fraction of the radius, only there. The steps of a flattened curve are about as long as their
 *   neighbours: never touched.
 * - Off: `bevel.corrections.cleanup: false` (default); the call is in `getRingGroups` (`../extrude.js`).
 * - See `BEVEL.md` §5.
 */

/**
 * A micro edge is shorter than this fraction of the radius...
 */
const MAX_LENGTH_FRACTION = 0.2;

/**
 * ...and shorter than this fraction of both its neighbours.
 */
const MAX_NEIGHBOUR_FRACTION = 0.25;

/**
 * The merged vertex sits on the intersection of the two neighbour edges (the corner the edge cuts off) when that point
 * is within this many edge lengths from the edge, on its middle otherwise (nearly parallel neighbours).
 */
const MAX_CORNER_DISTANCE = 2;

/**
 * @param {number[]} x
 * @param {number[]} y
 * @param {number} index
 * @returns {number}
 */
const getLength = (x, y, index) => {
    const next = (index + 1) % x.length;
    return Math.hypot(x[next] - x[index], y[next] - y[index]);
};

/**
 * @param {number[]} x
 * @param {number[]} y
 * @param {number} index
 * @param {number} maxLength
 * @returns {boolean}
 */
const isMicroEdge = (x, y, index, maxLength) => {
    const count = x.length;
    const length = getLength(x, y, index);
    if (length >= maxLength) return false;

    const before = getLength(x, y, (index - 1 + count) % count);
    const after = getLength(x, y, (index + 1) % count);
    return length < MAX_NEIGHBOUR_FRACTION * Math.min(before, after);
};

/**
 * Merge edge `index` (vertices `index`, `index + 1`) into one vertex.
 *
 * @param {number[]} x
 * @param {number[]} y
 * @param {number} index
 */
const mergeEdge = (x, y, index) => {
    const count = x.length;
    const before = (index - 1 + count) % count;
    const next = (index + 1) % count;
    const after = (index + 2) % count;

    const ax = x[index] - x[before];
    const ay = y[index] - y[before];
    const bx = x[after] - x[next];
    const by = y[after] - y[next];
    const midX = (x[index] + x[next]) / 2;
    const midY = (y[index] + y[next]) / 2;
    const length = getLength(x, y, index);

    let mergedX = midX;
    let mergedY = midY;
    const cross = ax * by - ay * bx;
    if (Math.abs(cross) > 1e-12) {
        const t =
            ((x[next] - x[index]) * by - (y[next] - y[index]) * bx) / cross;
        const cornerX = x[index] + t * ax;
        const cornerY = y[index] + t * ay;
        if (
            Math.hypot(cornerX - midX, cornerY - midY) <=
            MAX_CORNER_DISTANCE * length
        ) {
            mergedX = cornerX;
            mergedY = cornerY;
        }
    }

    x[index] = mergedX;
    y[index] = mergedY;
    x.splice(next, 1);
    y.splice(next, 1);
};

/**
 * @param {number[]} points - Closed outline, flat [x0, y0, x1, y1, ...].
 * @param {number} radius - Bevel radius (svg units).
 * @returns {number[]} The outline without micro edges (the same array when there is none).
 */
export const cleanupOutline = (points, radius) => {
    const maxLength = radius * MAX_LENGTH_FRACTION;
    /**
    @type {number[]}
    */
    const x = [];

    /**
    @type {number[]}
    */
    const y = [];

    for (let index = 0; index < points.length; index += 2) {
        x.push(points[index]);
        y.push(points[index + 1]);
    }

    let isChanged = false;

    // Shortest micro edge first: merging changes the neighbours of the next candidates.
    while (x.length > 3) {
        let shortest = -1;
        let shortestLength = Infinity;
        for (let index = 0; index < x.length; index++) {
            if (!isMicroEdge(x, y, index, maxLength)) continue;
            const length = getLength(x, y, index);
            if (length >= shortestLength) continue;
            shortest = index;
            shortestLength = length;
        }

        if (shortest < 0) break;
        mergeEdge(x, y, shortest);
        isChanged = true;
    }

    return isChanged ? x.flatMap((value, index) => [value, y[index]]) : points;
};
