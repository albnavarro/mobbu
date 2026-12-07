/**
 * Segments of the outlines of a ring group: range queries, ray casts and crossings (bevel thickness and validation).
 */

/**
 * @typedef {object} Segment
 * @property {number} ring
 * @property {number} index - Start vertex.
 * @property {number} ax
 * @property {number} ay
 * @property {number} bx
 * @property {number} by
 */

/**
 * The two edges at vertex `index` of `ring` (`count` vertices): a ray or a search from that vertex skips them.
 *
 * @param {Segment} segment
 * @param {number} ring
 * @param {number} index
 * @param {number} count
 * @returns {boolean}
 */
export const isOwnEdge = (segment, ring, index, count) =>
    segment.ring === ring &&
    (segment.index === index || segment.index === (index - 1 + count) % count);

/**
 * Uniform grid of segments for range queries (rays and intersection tests).
 *
 * @param {Segment[]} segments
 * @param {number} cellSize
 * @returns {(
 *     minX: number,
 *     minY: number,
 *     maxX: number,
 *     maxY: number,
 *     callback: (segment: Segment, id: number) => void
 * ) => void}
 */
export const createSegmentGrid = (segments, cellSize) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const { ax, ay, bx, by } of segments) {
        minX = Math.min(minX, ax, bx);
        minY = Math.min(minY, ay, by);
        maxX = Math.max(maxX, ax, bx);
        maxY = Math.max(maxY, ay, by);
    }

    // Keep the grid within ~64k cells.
    const span = Math.max(maxX - minX, maxY - minY, 1e-9);
    const size = Math.max(cellSize, span / 256, 1e-9);
    const cols = Math.floor((maxX - minX) / size) + 1;
    const rows = Math.floor((maxY - minY) / size) + 1;

    /**
    @type {number[][]}
    */
    const cells = Array.from({ length: cols * rows }, () => []);

    /**
     * @param {number} value
     * @param {number} origin
     * @param {number} count
     * @returns {number}
     */
    const toCell = (value, origin, count) =>
        Math.min(count - 1, Math.max(0, Math.floor((value - origin) / size)));

    for (const [id, { ax, ay, bx, by }] of segments.entries()) {
        const c0 = toCell(Math.min(ax, bx), minX, cols);
        const c1 = toCell(Math.max(ax, bx), minX, cols);
        const r0 = toCell(Math.min(ay, by), minY, rows);
        const r1 = toCell(Math.max(ay, by), minY, rows);
        for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++)
                cells[row * cols + col].push(id);
        }
    }

    const stamps = new Uint32Array(segments.length);
    let stamp = 0;

    return (qMinX, qMinY, qMaxX, qMaxY, callback) => {
        if (qMaxX < minX || qMaxY < minY || qMinX > maxX || qMinY > maxY)
            return;

        stamp++;
        const c0 = toCell(qMinX, minX, cols);
        const c1 = toCell(qMaxX, minX, cols);
        const r0 = toCell(qMinY, minY, rows);
        const r1 = toCell(qMaxY, minY, rows);

        for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
                const cell = cells[row * cols + col];
                for (const id of cell) {
                    if (stamps[id] === stamp) continue;
                    stamps[id] = stamp;
                    callback(segments[id], id);
                }
            }
        }
    };
};

/**
 * Distance along the ray (ox, oy) + t * (ux, uy) to the segment, Infinity when missed.
 *
 * @param {number} ox
 * @param {number} oy
 * @param {number} ux - Unit direction.
 * @param {number} uy
 * @param {Segment} segment
 * @returns {number}
 */
export const raySegment = (ox, oy, ux, uy, { ax, ay, bx, by }) => {
    const sx = bx - ax;
    const sy = by - ay;
    const denominator = ux * sy - uy * sx;
    if (Math.abs(denominator) < 1e-12) return Infinity;

    const qx = ax - ox;
    const qy = ay - oy;
    const t = (qx * sy - qy * sx) / denominator;
    const s = (qx * uy - qy * ux) / denominator;

    return t > 1e-9 && s >= 0 && s <= 1 ? t : Infinity;
};

/**
 * @param {number} value
 * @returns {number}
 */
const sign = (value) => (value > 0 ? 1 : value < 0 ? -1 : 0);

/**
 * Turn direction of p -> q -> r: 1 counter clockwise, -1 clockwise, 0 collinear.
 *
 * @param {number} px
 * @param {number} py
 * @param {number} qx
 * @param {number} qy
 * @param {number} rx
 * @param {number} ry
 * @returns {number}
 */
const orient = (px, py, qx, qy, rx, ry) =>
    sign((qx - px) * (ry - py) - (qy - py) * (rx - px));

/**
 * Proper intersection of two segments. Touching endpoints and collinear overlaps are ignored: collapsed edges of an
 * inset outline share the same point.
 *
 * @param {Segment} a
 * @param {Segment} b
 * @returns {boolean}
 */
export const isCrossing = (a, b) => {
    const o1 = orient(a.ax, a.ay, a.bx, a.by, b.ax, b.ay);
    const o2 = orient(a.ax, a.ay, a.bx, a.by, b.bx, b.by);
    const o3 = orient(b.ax, b.ay, b.bx, b.by, a.ax, a.ay);
    const o4 = orient(b.ax, b.ay, b.bx, b.by, a.bx, a.by);

    return o1 * o2 < 0 && o3 * o4 < 0;
};

/**
 * @param {{ x: number[]; y: number[] }[]} rings
 * @returns {Segment[]}
 */
export const getSegments = (rings) => {
    /**
    @type {Segment[]}
    */
    const segments = [];

    for (const [ring, { x, y }] of rings.entries()) {
        const count = x.length;
        for (let index = 0; index < count; index++) {
            const next = (index + 1) % count;
            segments.push({
                ring,
                index,
                ax: x[index],
                ay: y[index],
                bx: x[next],
                by: y[next],
            });
        }
    }

    return segments;
};

/**
 * Pairs of crossing segments (non adjacent), keyed `ring:index|ring:index` (smaller first).
 *
 * @param {{ x: number[]; y: number[] }[]} rings
 * @param {number} cellSize
 * @returns {{ key: string; a: Segment; b: Segment }[]}
 */
export const getCrossings = (rings, cellSize) => {
    /**
    @type {{ key: string; a: Segment; b: Segment }[]}
    */
    const crossings = [];

    const segments = getSegments(rings).filter(
        ({ ax, ay, bx, by }) => ax !== bx || ay !== by
    );
    const query = createSegmentGrid(segments, cellSize);

    for (const [id, segment] of segments.entries()) {
        const count = rings[segment.ring].x.length;

        query(
            Math.min(segment.ax, segment.bx),
            Math.min(segment.ay, segment.by),
            Math.max(segment.ax, segment.bx),
            Math.max(segment.ay, segment.by),
            (other, otherId) => {
                if (otherId <= id) return;

                if (other.ring === segment.ring) {
                    const gap = Math.abs(other.index - segment.index);
                    if (gap <= 1 || gap === count - 1) return;
                }

                if (!isCrossing(segment, other)) return;

                crossings.push({
                    key: `${segment.ring}:${segment.index}|${other.ring}:${other.index}`,
                    a: segment,
                    b: other,
                });
            }
        );
    }

    return crossings;
};
