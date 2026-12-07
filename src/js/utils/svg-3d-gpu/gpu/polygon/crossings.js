import { createGrid, dropShortEdges, toGrid } from './quantize';

/**
 * Crossing search between segments on the integer grid (`./quantize.js`): proper crossings, a vertex touching a
 * segment, collinear stretches that overlap. Candidate pairs come from a uniform grid of cells, so the cost follows
 * the number of nearby segments, not the square of all of them.
 *
 * Used by the union (`./union.js`: where to split the segments) and by `hasCrossings` (normalization `'auto'`: a clean
 * shape is left untouched).
 */

/**
 * @typedef {object} Segment
 * @property {number} ax - Grid units.
 * @property {number} ay
 * @property {number} bx
 * @property {number} by
 * @property {number} ring - Ring of the segment (`hasCrossings`: neighbours in the same ring share a vertex).
 * @property {number} index - Index in its ring.
 */

/**
 * @typedef {object} Contacts
 * @property {number[]} onS - Flat points where `s` has to be split (its endpoints excluded).
 * @property {number[]} onT - The same for `t`.
 * @property {boolean} isCollinear
 */

/**
 * At most this many cells per axis.
 */
const MAX_CELLS = 1024;

/**
 * Cell size, in average segment lengths.
 */
const CELL_SEGMENTS = 2;

/**
 * A cell with more segments than this is searched by a sweep along x (sort by min x, stop at the first segment that
 * starts beyond the end of the current one) instead of pair by pair. The short steps of the arcs of an offset crowd a
 * few cells: with rdp and mob-01, 80% of the pairs came from cells with more than 16 segments, half of them from cells
 * with more than 128.
 */
const SWEEP_MIN_SEGMENTS = 16;

/**
 * Positive when (cx, cy) is on the left of a -> b. Exact on the grid.
 *
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {number} cx
 * @param {number} cy
 * @returns {number}
 */
export const orient = (ax, ay, bx, by, cx, cy) =>
    (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/**
 * (px, py), collinear with a -> b, lies strictly between a and b.
 *
 * @param {Segment} segment
 * @param {number} px
 * @param {number} py
 * @returns {boolean}
 */
const isStrictlyInside = ({ ax, ay, bx, by }, px, py) =>
    (px - ax) * (bx - ax) + (py - ay) * (by - ay) > 0 &&
    (px - bx) * (ax - bx) + (py - by) * (ay - by) > 0;

/**
 * Where `s` and `t` meet. Null when they are disjoint or meet only at shared endpoints (`hasSharedEnd` tells the two
 * cases apart).
 *
 * @param {Segment} s
 * @param {Segment} t
 * @returns {Contacts | null}
 */
export const getContacts = (s, t) => {
    const o1 = orient(s.ax, s.ay, s.bx, s.by, t.ax, t.ay);
    const o2 = orient(s.ax, s.ay, s.bx, s.by, t.bx, t.by);

    /**
    @type {number[]}
    */
    const onS = [];

    /**
    @type {number[]}
    */
    const onT = [];

    if (o1 === 0 && o2 === 0) {
        if (isStrictlyInside(s, t.ax, t.ay)) onS.push(t.ax, t.ay);
        if (isStrictlyInside(s, t.bx, t.by)) onS.push(t.bx, t.by);
        if (isStrictlyInside(t, s.ax, s.ay)) onT.push(s.ax, s.ay);
        if (isStrictlyInside(t, s.bx, s.by)) onT.push(s.bx, s.by);
        return onS.length > 0 || onT.length > 0
            ? { onS, onT, isCollinear: true }
            : null;
    }

    const o3 = orient(t.ax, t.ay, t.bx, t.by, s.ax, s.ay);
    const o4 = orient(t.ax, t.ay, t.bx, t.by, s.bx, s.by);

    if (o1 * o2 < 0 && o3 * o4 < 0) {
        // Proper crossing, rounded to the grid.
        const dx = s.bx - s.ax;
        const dy = s.by - s.ay;
        const ratio = o3 / (o3 - o4);
        const px = Math.round(s.ax + dx * ratio);
        const py = Math.round(s.ay + dy * ratio);
        onS.push(px, py);
        onT.push(px, py);
        return { onS, onT, isCollinear: false };
    }

    if (o1 === 0 && isStrictlyInside(s, t.ax, t.ay)) onS.push(t.ax, t.ay);
    if (o2 === 0 && isStrictlyInside(s, t.bx, t.by)) onS.push(t.bx, t.by);
    if (o3 === 0 && isStrictlyInside(t, s.ax, s.ay)) onT.push(s.ax, s.ay);
    if (o4 === 0 && isStrictlyInside(t, s.bx, s.by)) onT.push(s.bx, s.by);

    return onS.length > 0 || onT.length > 0
        ? { onS, onT, isCollinear: false }
        : null;
};

/**
 * The two segments have an endpoint in common.
 *
 * @param {Segment} s
 * @param {Segment} t
 * @returns {boolean}
 */
const hasSharedEnd = (s, t) =>
    (s.ax === t.ax && s.ay === t.ay) ||
    (s.ax === t.bx && s.ay === t.by) ||
    (s.bx === t.ax && s.by === t.ay) ||
    (s.bx === t.bx && s.by === t.by);

/**
 * Uniform cells over the segments.
 *
 * @param {Segment[]} segments
 * @returns {{
 *     cellSize: number;
 *     columns: number;
 *     minX: number;
 *     minY: number;
 *     getRange: (x0: number, y0: number, x1: number, y1: number) => [number, number, number, number];
 * }}
 */
const createCells = (segments) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let totalLength = 0;

    for (const { ax, ay, bx, by } of segments) {
        minX = Math.min(minX, ax, bx);
        minY = Math.min(minY, ay, by);
        maxX = Math.max(maxX, ax, bx);
        maxY = Math.max(maxY, ay, by);
        totalLength += Math.abs(bx - ax) + Math.abs(by - ay);
    }

    const cellSize = Math.max(
        1,
        (totalLength / Math.max(1, segments.length)) * CELL_SEGMENTS,
        (maxX - minX) / MAX_CELLS,
        (maxY - minY) / MAX_CELLS
    );
    const columns = Math.floor((maxX - minX) / cellSize) + 1;

    return {
        cellSize,
        columns,
        minX,
        minY,
        getRange: (x0, y0, x1, y1) => [
            Math.floor((x0 - minX) / cellSize),
            Math.floor((y0 - minY) / cellSize),
            Math.floor((x1 - minX) / cellSize),
            Math.floor((y1 - minY) / cellSize),
        ],
    };
};

/**
 * Every pair of segments with overlapping bounding boxes, once. `callback` returning true stops the search. The order
 * of the pairs is not defined (a crowded cell is sorted).
 *
 * `freshFlags` (one per segment): only the pairs with at least one fresh segment. The union uses it from its second
 * pass on: two segments that the pass before left whole did not meet then, and do not meet now.
 *
 * @param {Segment[]} segments
 * @param {(i: number, j: number) => boolean | void} callback
 * @param {Uint8Array} [freshFlags]
 */
export const forEachCandidatePair = (segments, callback, freshFlags) => {
    const count = segments.length;
    if (count < 2) return;

    const { columns, getRange } = createCells(segments);

    /**
     * Cell range of every segment: x0, y0, x1, y1.
     */
    const ranges = new Int32Array(count * 4);
    const minXs = new Float64Array(count);

    /**
    @type {Map<number, number[]>}
    */
    const cells = new Map();

    for (const [index, { ax, ay, bx, by }] of segments.entries()) {
        ranges.set(
            getRange(
                Math.min(ax, bx),
                Math.min(ay, by),
                Math.max(ax, bx),
                Math.max(ay, by)
            ),
            index * 4
        );
        minXs[index] = Math.min(ax, bx);
    }

    /**
     * Segments by cell. With `freshFlags` the fresh ones first, then the others only in the cells that hold a fresh
     * one: elsewhere there is no pair to visit.
     *
     * @param {number} index
     * @param {boolean} isCreating - False: only in the cells that exist.
     */
    const addToCells = (index, isCreating) => {
        const x1 = ranges[index * 4 + 2];
        const y1 = ranges[index * 4 + 3];

        for (let y = ranges[index * 4 + 1]; y <= y1; y++) {
            for (let x = ranges[index * 4]; x <= x1; x++) {
                const key = y * columns + x;
                const cell = cells.get(key);
                if (cell) cell.push(index);
                else if (isCreating) cells.set(key, [index]);
            }
        }
    };

    if (freshFlags) {
        for (let index = 0; index < count; index++)
            if (freshFlags[index] === 1) addToCells(index, true);
        for (let index = 0; index < count; index++)
            if (freshFlags[index] === 0) addToCells(index, false);
    } else {
        for (let index = 0; index < count; index++) addToCells(index, true);
    }

    for (const [key, cell] of cells) {
        const cx = key % columns;
        const cy = Math.floor(key / columns);
        const size = cell.length;

        // Crowded cell: by min x, so every segment meets only the ones that start before it ends.
        const isSwept = size > SWEEP_MIN_SEGMENTS;
        if (isSwept) cell.sort((a, b) => minXs[a] - minXs[b]);

        for (let a = 0; a < size; a++) {
            const i = cell[a];
            const s = segments[i];
            const maxX = Math.max(s.ax, s.bx);

            for (let b = a + 1; b < size; b++) {
                const j = cell[b];
                if (isSwept && minXs[j] > maxX) break;
                if (freshFlags && freshFlags[i] === 0 && freshFlags[j] === 0)
                    continue;

                // Visited once: in the first cell the two ranges share.
                if (
                    Math.max(ranges[i * 4], ranges[j * 4]) !== cx ||
                    Math.max(ranges[i * 4 + 1], ranges[j * 4 + 1]) !== cy
                )
                    continue;

                const t = segments[j];
                if (
                    maxX < minXs[j] ||
                    Math.max(t.ax, t.bx) < minXs[i] ||
                    Math.max(s.ay, s.by) < Math.min(t.ay, t.by) ||
                    Math.max(t.ay, t.by) < Math.min(s.ay, s.by)
                )
                    continue;

                if (callback(Math.min(i, j), Math.max(i, j)) === true) return;
            }
        }
    }
};

/**
 * The segment passes through the hot pixel of (hx, hy): the half open unit square [h - 0.5, h + 0.5), the points that
 * `Math.round` takes to h. A crossing always lies in the pixel of its rounded point, and in no other one: with closed
 * squares two unit segments crossing on the corner of a pixel would be split on the endpoints of each other forever.
 *
 * Doubled coordinates: the edges of the pixel are odd, the endpoints of the segment even (never on an edge), the
 * segment is never along an edge. So it either crosses the open square, or touches it at a corner only: the bottom left
 * one is the only corner inside the pixel. Exact.
 *
 * @param {Segment} segment
 * @param {number} hx
 * @param {number} hy
 * @returns {boolean}
 */
const isThroughPixel = ({ ax, ay, bx, by }, hx, hy) => {
    const x0 = 2 * hx - 1;
    const y0 = 2 * hy - 1;
    const x1 = 2 * hx + 1;
    const y1 = 2 * hy + 1;
    const sx = 2 * ax;
    const sy = 2 * ay;
    const ex = 2 * bx;
    const ey = 2 * by;

    if (
        Math.max(sx, ex) < x0 ||
        Math.min(sx, ex) > x1 ||
        Math.max(sy, ey) < y0 ||
        Math.min(sy, ey) > y1
    )
        return false;

    // Side of the four corners of the pixel: bottom left, bottom right, top right, top left.
    const bottomLeft = orient(sx, sy, ex, ey, x0, y0);
    if (bottomLeft === 0) return true;

    const bottomRight = orient(sx, sy, ex, ey, x1, y0);
    const topRight = orient(sx, sy, ex, ey, x1, y1);
    const topLeft = orient(sx, sy, ex, ey, x0, y1);

    return bottomLeft > 0
        ? bottomRight < 0 || topRight < 0 || topLeft < 0
        : bottomRight > 0 || topRight > 0 || topLeft > 0;
};

/**
 * Numeric key of a grid point (|c| < 2^25).
 *
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export const getPointKey = (x, y) => (x + 2 ** 25) * 2 ** 26 + (y + 2 ** 25);

/**
 * Snap rounding: every segment that passes through the hot pixel of a point (a rounded crossing, a contact, a vertex
 * near them) is split there, so it goes through the point itself. A crossing rounded to the grid cannot leave a
 * segment passing a hair away from it, the classic source of new crossings (many lines through the same corner).
 *
 * Only the cells around the contacts are dirty: elsewhere nothing moves, nothing can start crossing.
 *
 * @param {Segment[]} segments
 * @param {number[]} contacts - Flat, grid units: crossings rounded to the grid and touching points.
 * @returns {Map<number, number[]>} Split points (flat) of every segment that has any, its endpoints excluded.
 */
export const getHotPixelSplits = (segments, contacts) => {
    const { columns, cellSize, minX, minY, getRange } = createCells(segments);

    /**
     * Dirty cells: the cell of every contact and its neighbours.
     */
    const dirty = new Set();
    for (let index = 0; index < contacts.length; index += 2) {
        const [x, y] = getRange(
            contacts[index],
            contacts[index + 1],
            contacts[index],
            contacts[index + 1]
        );
        for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
                dirty.add((y + dy) * columns + x + dx);
    }

    /**
     * Hot pixels by cell (a pixel is a unit square: it can span two cells).
     *
     * @type {Map<number, number[]>}
     */
    const cells = new Map();
    const seen = new Set();

    /**
     * @param {number} x
     * @param {number} y
     */
    const addPixel = (x, y) => {
        const x0 = Math.floor((x - 0.5 - minX) / cellSize);
        const y0 = Math.floor((y - 0.5 - minY) / cellSize);
        const x1 = Math.floor((x + 0.5 - minX) / cellSize);
        const y1 = Math.floor((y + 0.5 - minY) / cellSize);

        // Most vertices are far from every contact: the cell test first, it needs no key.
        let isSeen = false;

        for (let cy = y0; cy <= y1; cy++) {
            for (let cx = x0; cx <= x1; cx++) {
                const cell = cy * columns + cx;
                if (!dirty.has(cell)) continue;

                if (!isSeen) {
                    const key = getPointKey(x, y);
                    if (seen.has(key)) return;
                    seen.add(key);
                    isSeen = true;
                }

                const list = cells.get(cell);
                if (list) list.push(x, y);
                else cells.set(cell, [x, y]);
            }
        }
    };

    for (let index = 0; index < contacts.length; index += 2)
        addPixel(contacts[index], contacts[index + 1]);

    for (const { ax, ay } of segments) addPixel(ax, ay);

    /**
    @type {Map<number, number[]>}
    */
    const splits = new Map();

    for (const [index, segment] of segments.entries()) {
        const { ax, ay, bx, by } = segment;
        const x0 = Math.floor((Math.min(ax, bx) - minX) / cellSize);
        const y0 = Math.floor((Math.min(ay, by) - minY) / cellSize);
        const x1 = Math.floor((Math.max(ax, bx) - minX) / cellSize);
        const y1 = Math.floor((Math.max(ay, by) - minY) / cellSize);

        /**
        @type {number[] | undefined}
        */
        let found;

        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const pixels = cells.get(y * columns + x);
                if (!pixels) continue;

                for (let pixel = 0; pixel < pixels.length; pixel += 2) {
                    const hx = pixels[pixel];
                    const hy = pixels[pixel + 1];
                    if ((hx === ax && hy === ay) || (hx === bx && hy === by))
                        continue;
                    if (!isThroughPixel(segment, hx, hy)) continue;
                    if (found) found.push(hx, hy);
                    else found = [hx, hy];
                }
            }
        }

        // Duplicates (a pixel in two cells) become zero length pieces, dropped by the split.
        if (found) splits.set(index, found);
    }

    return splits;
};

/**
 * Segments of rings on the grid (zero length segments skipped).
 *
 * @param {number[][]} rings
 * @returns {Segment[]}
 */
export const getRingSegments = (rings) => {
    /**
    @type {Segment[]}
    */
    const segments = [];

    for (const [ring, points] of rings.entries()) {
        const count = points.length / 2;
        if (count < 3) continue;

        for (let index = 0; index < count; index++) {
            const next = (index + 1) % count;
            const segment = {
                ax: points[index * 2],
                ay: points[index * 2 + 1],
                bx: points[next * 2],
                by: points[next * 2 + 1],
                ring,
                index,
            };
            if (segment.ax !== segment.bx || segment.ay !== segment.by)
                segments.push(segment);
        }
    }

    return segments;
};

/**
 * Self crossing paths or overlapping subpaths: true when any two segments of `rings` cross, touch or overlap, the two
 * neighbours of a vertex excluded (unless the outline goes back over itself).
 *
 * @param {number[][]} rings - Svg units.
 * @param {number} [minLength] - Svg units: shorter edges are noise (see `dropShortEdges`).
 * @returns {boolean}
 */
export const hasCrossings = (rings, minLength = 0) => {
    const cleaned = rings.map((points) => dropShortEdges(points, minLength));
    const grid = createGrid(cleaned);
    const segments = getRingSegments(
        cleaned.map((points) => toGrid(grid, points))
    );

    /**
     * Ring size of every segment, to tell neighbours apart.
     */
    const ringSizes = new Map();
    for (const { ring, index } of segments)
        ringSizes.set(ring, Math.max(ringSizes.get(ring) ?? 0, index + 1));

    let isCrossing = false;

    forEachCandidatePair(segments, (i, j) => {
        const s = segments[i];
        const t = segments[j];
        const size = ringSizes.get(s.ring);
        const isNeighbour =
            s.ring === t.ring &&
            (Math.abs(s.index - t.index) === 1 ||
                Math.abs(s.index - t.index) === size - 1);
        const contacts = getContacts(s, t);

        isCrossing = isNeighbour
            ? contacts?.isCollinear === true
            : contacts !== null || hasSharedEnd(s, t);

        return isCrossing;
    });

    return isCrossing;
};
