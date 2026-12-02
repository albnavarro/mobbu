/**
 * Junctions: the concave corners where a part leaves the body of a shape. The two sides of a junction get independent
 * bevel insets that meet with a clean miter, so the body keeps its full bevel up to the corner.
 */

/**
 * Concave corners that turn at least this much (radians) are junctions. A small fillet (a curved svg node: a few
 * flattening steps that turn this much together) counts as one junction.
 */
const SPLIT_ANGLE = (30 * Math.PI) / 180;

/**
 * Above this turn (the outline goes back on itself) a junction makes no sense.
 */
const MAX_SPLIT_ANGLE = (179 * Math.PI) / 180;

/**
 * Fillet junction: consecutive concave vertices turning at least this much each (radians), along at most
 * `FILLET_LENGTH` times the radius. Longer concave curves are shapes, not junctions: the bevel follows them gradually.
 */
const FILLET_MIN_TURN = (1 * Math.PI) / 180;
const FILLET_LENGTH = 2;

/**
 * Arc everywhere (`prepare.close`, `PREPARE.md` §3): after a closing of radius `s` no concave stretch bends tighter
 * than `s`, and its arcs are shapes, never junctions, even where the two sides have different thicknesses. A concave
 * run whose radius of curvature (length / turn between its first and last vertex) is at least this fraction of `s` is
 * not a junction. Below 1: the arcs are polygons; a fillet of the svg tighter than that stays a junction.
 */
const CLOSE_ARC_RATIO = 0.9;

/**
 * From vertex `start` to vertex `end`: the same vertex for a sharp corner, the vertices of a small fillet otherwise.
 * The inset of the side before it (`dIn[start]`) and of the side after it (`dOut[end]`) are independent. A fillet is
 * absorbed by the offset: the two sides meet as at a sharp corner.
 *
 * @typedef {object} Junction
 * @property {number} start
 * @property {number} end
 * @property {boolean} isActive - False: dissolved by the validation (its vertices behave as any other).
 * @property {boolean} [isCut] - Sharp junction whose corner point is cut: `start` and `end` are the two copies of the
 *   corner vertex, the edge between them (zero length on the wall) is the cut, never absorbed (see `./bevel-corrections/cut.js`).
 * @property {string} [key] - `start:end` on the outline before the cuts (identity across new measures).
 * @property {JunctionCut | null} [cut] - Measured cut of the corner point (sharp junctions), null = full miter.
 */

/**
 * Cut of the corner point of a sharp junction: a line at `distance` from the corner vertex, outward normal (nx, ny).
 *
 * @typedef {object} JunctionCut
 * @property {number} nx
 * @property {number} ny
 * @property {number} distance
 */

/**
 * Active junction of a vertex, null outside junctions.
 *
 * @param {import('./bevel').RingInset} inset
 * @param {number} vertex
 * @returns {Junction | null}
 */
export const getJunction = ({ junctions, junctionOf }, vertex) => {
    const junction = junctions[junctionOf[vertex]];
    return junction?.isActive ? junction : null;
};

/**
 * Concave junctions of a ring: sharp corners (one vertex) and small fillets (a run of vertices).
 *
 * @param {import('./bevel').BevelInputRing} ring
 * @param {number} radius
 * @param {number} [close] - Radius of the closing the outline went through (svg units, `prepare.close`), 0 = none.
 * @returns {Junction[]}
 */
export const findJunctions = ({ x, y, edgeNormals }, radius, close = 0) => {
    const count = x.length;

    /**
     * Turn (radians) at every vertex, negative when convex.
     */
    const turns = x.map((_, index) => {
        const before = (index - 1 + count) % count;
        const next = (index + 1) % count;
        const [pnx, pny] = edgeNormals[before];
        const [cnx, cny] = edgeNormals[index];
        const turn = Math.atan2(
            Math.abs(pnx * cny - pny * cnx),
            pnx * cnx + pny * cny
        );

        // Concave: the next edge goes along the outward normal of the previous one.
        const isConcave =
            (x[next] - x[index]) * pnx + (y[next] - y[index]) * pny > 0;
        return isConcave ? turn : -turn;
    });

    /**
     * @param {number} index
     * @returns {boolean}
     */
    const isFilletStep = (index) =>
        turns[index] >= FILLET_MIN_TURN && turns[index] < SPLIT_ANGLE;

    /**
    @type {Junction[]}
    */
    const junctions = [];

    // Start the scan outside a fillet run (a ring that is a single run has no junction).
    let first = 0;
    while (first < count && isFilletStep(first)) first++;
    if (first === count) return junctions;

    const maxLength = radius * FILLET_LENGTH;
    let step = 0;

    while (step < count) {
        const index = (first + step) % count;

        if (turns[index] >= SPLIT_ANGLE && turns[index] <= MAX_SPLIT_ANGLE) {
            junctions.push({ start: index, end: index, isActive: true });
            step++;
            continue;
        }

        if (!isFilletStep(index)) {
            step++;
            continue;
        }

        // Fillet run: consecutive small concave turns within the max length.
        let end = index;
        let total = turns[index];
        let length = 0;
        let size = 1;
        while (step + size < count) {
            const next = (end + 1) % count;
            if (!isFilletStep(next)) break;
            const edge = Math.hypot(x[next] - x[end], y[next] - y[end]);
            if (length + edge > maxLength) break;
            length += edge;
            total += turns[next];
            end = next;
            size++;
        }

        // Half of the turn of the first and last vertex belongs to the edges outside the run.
        const inner = total - (turns[index] + turns[end]) / 2;
        const isCloseArc =
            close > 0 && inner > 0 && length / inner >= CLOSE_ARC_RATIO * close;

        if (!isCloseArc && total >= SPLIT_ANGLE && total <= MAX_SPLIT_ANGLE)
            junctions.push({ start: index, end, isActive: true });

        step += size;
    }

    return junctions;
};
