import { offsetRings } from './offset';
import { createGrid, dropShortEdges, fromGrid, toGrid } from './quantize';
import { simplifyRing } from './simplify';
import { unionRings } from './union';

export { hasCrossings } from './crossings';

/**
 * Polygon micro-library (no dependencies, "Clipper2 style"): it knows nothing of the svg nor of the bevel. Rings are
 * flat arrays `[x0, y0, x1, y1, ...]` in svg units; every result is a list of simple oriented rings (outer positive
 * area, holes negative), ready for `triangulateContours(rings, 'nonzero')` (`../triangulate.js`).
 *
 * - `normalizeRings`: union with the fill rule of the svg, the outline of self crossing paths and overlapping subpaths
 *   rebuilt without crossings.
 * - `closeRings`: offset `+s`, then `-s`. Concave corners get a fillet of radius `s`, gaps narrower than `2s` close.
 * - `openRings`: offset `-s`, then `+s`. Convex corners get a fillet of radius `s`, parts narrower than `2s` vanish.
 *
 * Back to the original: a vertex closer than `SNAP_*` to a vertex of the input takes back its exact coordinates (the
 * grid rounds everything), so where nothing changes the outline is the input one. Design and plan: `PREPARE.md`.
 */

/**
 * Snap distance, in grid units (rounding, crossings of nearly parallel lines)...
 */
const SNAP_GRID_UNITS = 64;

/**
 * ...or as a fraction of the offset (an offset there and back leaves its vertices a few thousandths of `s` around
 * the original corner).
 */
const SNAP_OFFSET_FRACTION = 0.01;

/**
 * Collinear points and spikes: tolerance in grid units.
 */
const SIMPLIFY_GRID_UNITS = 2;

/**
 * Numeric key of a cell. Far from the origin two cells can share a key: the distance test sorts their points out.
 *
 * @param {number} cx
 * @param {number} cy
 * @returns {number}
 */
const getCellKey = (cx, cy) => (cx + 2 ** 25) * 2 ** 26 + (cy + 2 ** 25);

/**
 * Vertices of the input rings, by cells of the snap distance.
 *
 * @param {number[][]} rings
 * @param {number} distance
 * @returns {(x: number, y: number) => [number, number] | null} The nearest vertex within `distance`.
 */
const createSnapper = (rings, distance) => {
    /**
    @type {Map<number, number[]>}
    */
    const cells = new Map();

    for (const points of rings) {
        for (let index = 0; index < points.length; index += 2) {
            const key = getCellKey(
                Math.floor(points[index] / distance),
                Math.floor(points[index + 1] / distance)
            );
            const cell = cells.get(key);
            if (cell) cell.push(points[index], points[index + 1]);
            else cells.set(key, [points[index], points[index + 1]]);
        }
    }

    return (x, y) => {
        const cx = Math.floor(x / distance);
        const cy = Math.floor(y / distance);

        /**
        @type {[number, number] | null}
        */
        let best = null;
        let bestDistance = distance;

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const cell = cells.get(getCellKey(cx + dx, cy + dy));
                if (!cell) continue;
                for (let index = 0; index < cell.length; index += 2) {
                    const d = Math.hypot(cell[index] - x, cell[index + 1] - y);
                    if (d > bestDistance) continue;
                    bestDistance = d;
                    best = [cell[index], cell[index + 1]];
                }
            }
        }

        return best;
    };
};

/**
 * Grid rings back to svg units: snapped to the original vertices, simplified.
 *
 * @param {object} params
 * @param {number[][]} params.rings - Grid units.
 * @param {import('./quantize').Grid} params.grid
 * @param {number[][]} params.originals - Svg units.
 * @param {number} params.snapDistance - Svg units.
 * @returns {number[][]}
 */
const finish = ({ rings, grid, originals, snapDistance }) => {
    const snap = createSnapper(originals, snapDistance);

    /**
    @type {number[][]}
    */
    const result = [];

    for (const ring of rings) {
        const points = fromGrid(grid, ring);
        const protectedFlags = new Uint8Array(points.length / 2);

        for (let index = 0; index < points.length; index += 2) {
            const original = snap(points[index], points[index + 1]);
            if (!original) continue;
            points[index] = original[0];
            points[index + 1] = original[1];
            protectedFlags[index / 2] = 1;
        }

        const simplified = simplifyRing(
            points,
            protectedFlags,
            SIMPLIFY_GRID_UNITS / grid.scale
        );
        if (simplified) result.push(simplified);
    }

    return result;
};

/**
 * @param {number[][]} rings - Svg units.
 * @param {'nonzero' | 'evenodd'} fillRule
 * @returns {number[][]}
 */
export const normalizeRings = (rings, fillRule) => {
    const grid = createGrid(rings);
    return finish({
        rings: unionRings(
            rings.map((points) => toGrid(grid, points)),
            fillRule
        ),
        grid,
        originals: rings,
        snapDistance: SNAP_GRID_UNITS / grid.scale,
    });
};

/**
 * @typedef {object} OffsetOptions
 * @property {number} arcLength - Svg units, max length of an arc step (the flattening resolution of the svg).
 * @property {number} [minLength] - Svg units: shorter edges of the input are noise, dropped first (`dropShortEdges`).
 */

/**
 * Rings on the grid without collinear points and spikes (`SIMPLIFY_GRID_UNITS`), degenerate rings dropped.
 *
 * @param {number[][]} rings - Grid units.
 * @returns {number[][]}
 */
const simplifyGridRings = (rings) =>
    rings
        .map((points) =>
            simplifyRing(
                points,
                new Uint8Array(points.length / 2),
                SIMPLIFY_GRID_UNITS
            )
        )
        .filter((points) => points !== null);

/**
 * Offset `first`, then `second` (svg units), on the grid.
 *
 * @param {number[][]} rings - Svg units, oriented.
 * @param {number} first
 * @param {number} second
 * @param {OffsetOptions} options
 * @returns {number[][]}
 */
const offsetTwice = (rings, first, second, { arcLength, minLength = 0 }) => {
    const size = Math.abs(first);
    const grid = createGrid(rings, size);
    let current = rings.map((points) =>
        toGrid(grid, dropShortEdges(points, minLength))
    );

    for (const [index, delta] of [first, second].entries()) {
        // The union leaves every split point on the outline, the collinear ones too: dropped before the second
        // offset, which would make a copy of each (`PREPARE.md` §7).
        if (index === 1) current = simplifyGridRings(current);

        current = unionRings(
            offsetRings(current, delta * grid.scale, arcLength * grid.scale),
            'positive'
        );
    }

    return finish({
        rings: current,
        grid,
        originals: rings,
        snapDistance: Math.max(
            SNAP_GRID_UNITS / grid.scale,
            size * SNAP_OFFSET_FRACTION
        ),
    });
};

/**
 * Closing: concave corners rounded with radius `s`, gaps and holes narrower than `2s` filled.
 *
 * @param {number[][]} rings - Svg units, oriented.
 * @param {number} s - Svg units.
 * @param {OffsetOptions} options
 * @returns {number[][]}
 */
export const closeRings = (rings, s, options) =>
    s > 0 ? offsetTwice(rings, s, -s, options) : rings;

/**
 * Opening: convex corners rounded with radius `s`, parts and bridges narrower than `2s` removed.
 *
 * @param {number[][]} rings - Svg units, oriented.
 * @param {number} s - Svg units.
 * @param {OffsetOptions} options
 * @returns {number[][]}
 */
export const openRings = (rings, s, options) =>
    s > 0 ? offsetTwice(rings, -s, s, options) : rings;
