/**
 * Junctions: the concave corners of a shape, drawn sharp or almost sharp. The two sides of a junction get independent
 * bevel insets that meet with a clean miter (a frame): the body keeps its full bevel up to the corner, a thin part that
 * leaves it its own narrower one. Concave arcs wider than the tolerance are not junctions: the bevel follows them and
 * narrows gradually where the shape gets thinner.
 *
 * Convex corners need no rule: the offset (`./bevel-offset.js`) consumes every convex arc tighter than the inset, the
 * frame comes by itself.
 */

/**
 * A single concave vertex that turns at least this much (radians) is a sharp corner, a junction.
 */
const SPLIT_ANGLE = (30 * Math.PI) / 180;

/**
 * Above this turn (the outline goes back on itself) a junction makes no sense.
 */
const MAX_SPLIT_ANGLE = (179 * Math.PI) / 180;

/**
 * A tight arc that turns more than this (radians) is not one corner: the end of a narrow slot (two sharp corners close
 * together) or a small round notch. Absorbed, its two sides would meet far away (almost parallel); its sharp vertices
 * stay sharp corners instead (each one cut if needed, `./bevel-corrections/cut.js`).
 */
const MAX_ARC_TURN = (120 * Math.PI) / 180;

/**
 * Concave vertices turning less than this (radians) are straight: they never belong to a tight arc.
 */
const MIN_ARC_TURN = (1 * Math.PI) / 180;

/**
 * Default tolerance of the arcs (`bevel.cornerTolerance`): a concave arc whose radius of curvature is at most this
 * fraction of the bevel radius is an almost sharp corner, a junction.
 */
export const DEFAULT_CORNER_TOLERANCE = 0.25;

/**
 * Two consecutive concave vertices belong to the same tight arc when the edge between them bends with a radius of at
 * most this many times the tolerance (edge length / mean turn of its ends). Looser than the tolerance: the first and
 * last step of a flattened arc and a fillet flattened in one or two segments look wider than they are. The arc as a
 * whole is then measured exactly (length / total turn) against the tolerance itself.
 */
const ARC_GROUP_FACTOR = 2;

/**
 * Arc everywhere (`prepare.close`, `PREPARE.md` §3): after a closing of radius `s` no concave stretch bends tighter
 * than `s`, and its arcs are shapes, never junctions, whatever the tolerance. A concave run whose radius of curvature
 * (length / turn between its first and last vertex) is at least this fraction of `s` is not a junction. Below 1: the
 * arcs are polygons; a fillet of the svg tighter than that stays a junction.
 */
const CLOSE_ARC_RATIO = 0.9;

/**
 * From vertex `start` to vertex `end`: the same vertex for a sharp corner, the vertices of a tight arc otherwise. The
 * inset of the side before it (`dIn[start]`) and of the side after it (`dOut[end]`) are independent. A tight arc is
 * absorbed by the offset: the two sides meet as at a sharp corner.
 *
 * @typedef {object} Junction
 * @property {number} start
 * @property {number} end
 * @property {boolean} isActive - False: dissolved by the validation (its vertices behave as any other).
 * @property {boolean} [isCut] - Sharp junction whose corner point is cut: `start` and `end` are the two copies of the
 *   corner vertex, the edge between them (zero length on the wall) is the cut, never absorbed (see `./bevel-corrections/cut.js`).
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
 * A single vertex turning this much is a sharp corner.
 *
 * @param {number} turn - Radians, negative when convex.
 * @returns {boolean}
 */
const isSplit = (turn) => turn >= SPLIT_ANGLE && turn <= MAX_SPLIT_ANGLE;

/**
 * Concave junctions of a ring: sharp corners (one vertex) and tight arcs (a run of vertices, radius of curvature at most
 * `tolerance`). The arcs come from the curvature of the outline, not from how it was flattened: a fillet in one segment
 * or in fifty is the same arc. A run that is not a tight arc as a whole leaves its sharp vertices as sharp corners.
 *
 * @param {import('./bevel').BevelInputRing} ring
 * @param {number} tolerance - Max radius of curvature of an almost sharp corner (svg units), 0 = sharp corners only.
 * @param {number} [close] - Radius of the closing the outline went through (svg units, `prepare.close`), 0 = none.
 * @returns {Junction[]}
 */
export const findJunctions = ({ x, y, edgeNormals }, tolerance, close = 0) => {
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
     * @returns {number}
     */
    const edgeLength = (index) => {
        const next = (index + 1) % count;
        return Math.hypot(x[next] - x[index], y[next] - y[index]);
    };

    /**
     * Edge `index` -> `index + 1` inside a tight arc: both ends concave, bending tighter than the grouping limit.
     *
     * @param {number} index
     * @returns {boolean}
     */
    const isArcEdge = (index) => {
        const next = (index + 1) % count;
        return (
            turns[index] >= MIN_ARC_TURN &&
            turns[next] >= MIN_ARC_TURN &&
            edgeLength(index) <=
                (ARC_GROUP_FACTOR * tolerance * (turns[index] + turns[next])) /
                    2
        );
    };

    /**
    @type {Junction[]}
    */
    const junctions = [];

    // Start the scan where no arc comes in.
    let first = 0;
    while (first < count && isArcEdge((first - 1 + count) % count)) first++;

    // A ring that is a single tight run (a small hole) is not one corner: its sharp vertices stay sharp corners.
    if (first === count) {
        for (let index = 0; index < count; index++) {
            if (isSplit(turns[index]))
                junctions.push({ start: index, end: index, isActive: true });
        }
        return junctions;
    }

    let step = 0;
    while (step < count) {
        const index = (first + step) % count;

        // Run: the vertices joined by arc edges.
        let end = index;
        let length = 0;
        let total = turns[index];
        let size = 1;
        while (step + size < count && isArcEdge(end)) {
            length += edgeLength(end);
            end = (end + 1) % count;
            total += turns[end];
            size++;
        }
        step += size;

        if (size === 1) {
            if (isSplit(turns[index]))
                junctions.push({ start: index, end: index, isActive: true });
            continue;
        }

        // Half of the turn of the first and last vertex belongs to the edges outside the run.
        const inner = total - (turns[index] + turns[end]) / 2;
        const isCloseArc =
            close > 0 && inner > 0 && length / inner >= CLOSE_ARC_RATIO * close;
        if (isCloseArc) continue;

        // Tight arc: absorbed as one corner.
        if (
            length <= tolerance * total &&
            total >= SPLIT_ANGLE &&
            total <= MAX_ARC_TURN
        ) {
            junctions.push({ start: index, end, isActive: true });
            continue;
        }

        // Not a tight arc (or too wide a turn for one corner): its sharp vertices stay sharp corners.
        for (let offset = 0; offset < size; offset++) {
            const vertex = (index + offset) % count;
            if (isSplit(turns[vertex]))
                junctions.push({ start: vertex, end: vertex, isActive: true });
        }
    }

    return junctions;
};
