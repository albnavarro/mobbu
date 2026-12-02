/**
 * Integer grid of the polygon micro-library: the choice of Clipper2 (int64 coordinates), adapted to doubles.
 *
 * - Coordinates are scaled by a power of two (exact) around the center of the input and rounded: |c| ≤ 2^23.
 * - Differences stay below 2^24 and their cross products below 2^49 (doubled coordinates, used by the ray casting of
 *   `./union.js`: below 2^51): orientation predicates computed with doubles are exact.
 * - Crossing points are rounded to the grid (`./crossings.js`), the union repeats the search until nothing crosses.
 *
 * Rings are flat arrays `[x0, y0, x1, y1, ...]`, closed implicitly (no repeated first point).
 */

const GRID_BITS = 23;

/**
 * @typedef {object} Grid
 * @property {number} cx - Center of the input (svg units).
 * @property {number} cy
 * @property {number} scale - Svg units -> grid units, a power of two.
 */

/**
 * Grid that holds `rings` grown by `margin` (svg units: an offset moves the outline outward).
 *
 * @param {number[][]} rings
 * @param {number} [margin]
 * @returns {Grid}
 */
export const createGrid = (rings, margin = 0) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const points of rings) {
        for (let index = 0; index < points.length; index += 2) {
            minX = Math.min(minX, points[index]);
            maxX = Math.max(maxX, points[index]);
            minY = Math.min(minY, points[index + 1]);
            maxY = Math.max(maxY, points[index + 1]);
        }
    }

    if (!Number.isFinite(minX)) return { cx: 0, cy: 0, scale: 1 };

    const half =
        Math.max(maxX - minX, maxY - minY) / 2 + Math.max(0, margin) * 1.1;

    return {
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
        scale: half > 0 ? 2 ** Math.floor(Math.log2(2 ** GRID_BITS / half)) : 1,
    };
};

/**
 * Ring on the grid, without consecutive duplicates (the closing point included).
 *
 * @param {Grid} grid
 * @param {number[]} points
 * @returns {number[]}
 */
export const toGrid = ({ cx, cy, scale }, points) => {
    /**
    @type {number[]}
    */
    const result = [];

    for (let index = 0; index < points.length; index += 2) {
        const x = Math.round((points[index] - cx) * scale);
        const y = Math.round((points[index + 1] - cy) * scale);
        const last = result.length - 2;
        if (last >= 0 && result[last] === x && result[last + 1] === y) continue;
        result.push(x, y);
    }

    while (
        result.length > 2 &&
        result[0] === result.at(-2) &&
        result[1] === result.at(-1)
    )
        result.length -= 2;

    return result;
};

/**
 * @param {Grid} grid
 * @param {number[]} points
 * @returns {number[]}
 */
export const fromGrid = ({ cx, cy, scale }, points) =>
    points.map((value, index) => value / scale + (index % 2 === 0 ? cx : cy));

/**
 * Twice the signed area (shoelace, positive = counter clockwise in y-up math convention, the convention of
 * `../triangulate.js`).
 *
 * @param {number[]} points
 * @returns {number}
 */
export const getDoubleArea = (points) => {
    let sum = 0;
    const length = points.length;

    for (let index = 0; index < length; index += 2) {
        const next = (index + 2) % length;
        sum +=
            points[index] * points[next + 1] - points[next] * points[index + 1];
    }

    return sum;
};

/**
 * Ring without points closer than `minLength` to the previous one (svg units, the closing point too): float noise,
 * dropped by `getWallRing` (`../extrude.js`) as well. Inkscape often ends a path a hair away from its start: that micro
 * edge has a random direction, a sharp tip can turn into a tiny loop (read as a concave corner by an offset).
 *
 * @param {number[]} points
 * @param {number} minLength
 * @returns {number[]}
 */
export const dropShortEdges = (points, minLength) => {
    /**
    @type {number[]}
    */
    const result = [];

    for (let index = 0; index < points.length; index += 2) {
        const last = result.length - 2;
        if (
            last >= 0 &&
            Math.hypot(
                points[index] - result[last],
                points[index + 1] - result[last + 1]
            ) <= minLength
        )
            continue;
        result.push(points[index], points[index + 1]);
    }

    while (
        result.length > 2 &&
        Math.hypot(
            result[0] - /** @type {number} */ (result.at(-2)),
            result[1] - /** @type {number} */ (result.at(-1))
        ) <= minLength
    )
        result.length -= 2;

    return result;
};
