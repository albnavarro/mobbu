/**
 * Offset of a ring by the bevel insets.
 */

/**
 * Svg units: an inset edge shorter than this collapses.
 */
const COLLAPSE_EPSILON = 1e-7;

/**
 * Cross product of two unit directions below which two edge copies are parallel.
 */
const PARALLEL_EPSILON = 1e-9;

/**
 * @typedef {object} InsetRing
 * @property {number[]} x
 * @property {number[]} y
 * @property {number[]} dIn - Full inset (independent of the fraction) of the edge that ends at every point.
 * @property {number[]} dOut - Full inset of the edge that starts at every point.
 */

/**
 * Every vertex has its own inset (two on junctions), every edge is shifted inward by the inset of its two ends (a tilted
 * copy when they differ), the vertices sit on the intersection of two consecutive shifted edges (the miter for a
 * constant inset). Along a smooth outline consecutive copies meet next to the vertex whatever the variation of `d`.
 *
 * Edges that would flip (the offset consumes them: short steps of a curve tighter than the inset, a short edge between
 * two corners) are removed and their neighbours extended until they meet: the vertices of a removed edge share that
 * point, the ring keeps its vertex count.
 *
 * @param {import('./bevel').BevelInputRing} ring
 * @param {import('./bevel').RingInset} inset - Full inset of every vertex.
 * @param {number} fraction - 0 = the ring itself, 1 = full inset.
 * @returns {InsetRing | null} Null when the offset consumes the whole ring.
 */
export const getInsetRing = (
    { x, y, edgeNormals },
    { dIn, dOut, junctions },
    fraction
) => {
    const count = x.length;

    /**
     * Shifted copy of every edge: start (px, py), end (qx, qy), unit direction (ex, ey).
     */
    const px = new Float64Array(count);
    const py = new Float64Array(count);
    const qx = new Float64Array(count);
    const qy = new Float64Array(count);
    const ex = new Float64Array(count);
    const ey = new Float64Array(count);

    for (let index = 0; index < count; index++) {
        const next = (index + 1) % count;
        const [nx, ny] = edgeNormals[index];
        px[index] = x[index] - nx * dOut[index] * fraction;
        py[index] = y[index] - ny * dOut[index] * fraction;
        qx[index] = x[next] - nx * dIn[next] * fraction;
        qy[index] = y[next] - ny * dIn[next] * fraction;

        // Direction of the copy; of the original edge when the copy degenerates; of the normal for a cut (zero length).
        let dx = qx[index] - px[index];
        let dy = qy[index] - py[index];
        if (dx === 0 && dy === 0) {
            dx = x[next] - x[index];
            dy = y[next] - y[index];
        }
        const length = Math.hypot(dx, dy);
        ex[index] = length > 0 ? dx / length : -ny;
        ey[index] = length > 0 ? dy / length : nx;
    }

    /**
     * Active edges as a circular linked list, start point of every active edge.
     */
    const previous = new Int32Array(count);
    const following = new Int32Array(count);
    const removedEdges = new Uint8Array(count);
    const sx = new Float64Array(count);
    const sy = new Float64Array(count);

    /**
     * Start of edge `b` = intersection of the copies of `a` (the active edge before it) and `b`. Parallel copies: the
     * middle between the end of `a` and the start of `b`.
     *
     * @param {number} a
     * @param {number} b
     */
    const updateStart = (a, b) => {
        const cross = ex[a] * ey[b] - ey[a] * ex[b];
        if (Math.abs(cross) < PARALLEL_EPSILON) {
            sx[b] = (qx[a] + px[b]) / 2;
            sy[b] = (qy[a] + py[b]) / 2;
            return;
        }

        const t = ((px[b] - px[a]) * ey[b] - (py[b] - py[a]) * ex[b]) / cross;
        sx[b] = px[a] + t * ex[a];
        sy[b] = py[a] + t * ey[a];
    };

    /**
     * @param {number} edge
     * @returns {number}
     */
    const getLength = (edge) => {
        const next = following[edge];
        return (
            (sx[next] - sx[edge]) * ex[edge] + (sy[next] - sy[edge]) * ey[edge]
        );
    };

    /**
     * Fillet junctions behave as a sharp corner: their own edges are absorbed, the sides before and after them meet. A
     * cut junction keeps its edge (the cut).
     */
    for (const { start, end, isActive, isCut } of junctions) {
        if (!isActive || isCut || start === end) continue;
        for (let edge = start; edge !== end; edge = (edge + 1) % count)
            removedEdges[edge] = 1;
    }

    const activeEdges = Array.from(
        { length: count },
        (_, index) => index
    ).filter((edge) => removedEdges[edge] === 0);
    let activeCount = activeEdges.length;
    if (activeCount < 3) return null;

    for (const [position, edge] of activeEdges.entries()) {
        previous[edge] = activeEdges.at(position - 1) ?? edge;
        following[edge] = activeEdges[(position + 1) % activeCount];
    }

    for (const edge of activeEdges) updateStart(previous[edge], edge);

    /**
     * Most consumed edges first (popped from the end).
     */
    const stack = activeEdges
        .filter((edge) => getLength(edge) <= COLLAPSE_EPSILON)
        .toSorted((a, b) => getLength(b) - getLength(a));

    while (stack.length > 0) {
        const edge = /** @type {number} */ (stack.pop());
        if (removedEdges[edge] === 1 || getLength(edge) > COLLAPSE_EPSILON)
            continue;

        if (activeCount <= 3) return null;

        removedEdges[edge] = 1;
        activeCount--;
        const before = previous[edge];
        const after = following[edge];
        following[before] = after;
        previous[after] = before;
        updateStart(before, after);
        stack.push(after, before);
    }

    /**
     * Vertex `i` sits on the start of the first active edge at or after `i`.
     */
    const firstActive = removedEdges.indexOf(0);
    const outX = Array.from({ length: count }, () => 0);
    const outY = Array.from({ length: count }, () => 0);
    const outIn = Array.from({ length: count }, () => 0);
    const outOut = Array.from({ length: count }, () => 0);
    let current = firstActive;

    for (let step = 0; step < count; step++) {
        const index = (firstActive - step + count) % count;
        if (removedEdges[index] === 0) current = index;
        outX[index] = sx[current];
        outY[index] = sy[current];
        // Inset of the point: end of the copy before it, start of its own copy.
        outIn[index] = dIn[(previous[current] + 1) % count];
        outOut[index] = dOut[current];
    }

    return { x: outX, y: outY, dIn: outIn, dOut: outOut };
};
