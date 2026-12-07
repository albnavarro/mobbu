import { findJunctions } from './bevel-junctions';
import { isOwnEdge, raySegment } from './bevel-segments';

/**
 * Measure: the inset every vertex of a ring can take, from the local thickness of the shape. The requested radius where
 * the shape allows it, less where it gets thin; the two sides of a junction are measured on their own.
 */

/**
 * Max part of the local thickness (measured along the corner bisector) taken by one bevel: two facing bevels leave 20%
 * of flat cap between them.
 */
export const THICKNESS_FRACTION = 0.4;

/**
 * Where the thickness of each outer side of a junction is measured: fractions of the side, from the junction.
 */
const SIDE_SAMPLES = [0.1, 0.5];

/**
 * Inward miter of every vertex: unit direction (the bisector, `ux`, `uy`) and length (`1 / cos(half the turn)`, how far
 * the corner moves per unit of inset). Exact, not bounded: on an acute spike the miter is long and the measured inset
 * small (it goes to 0 with the angle of the spike), never infinite. A vertex where the outline turns back exactly gets
 * length 0 (no inset).
 *
 * Earlier the denominator was bounded (`1 + cos(turn) ≥ 0.02`): below ~11.5° of inner angle the miter was too short and
 * the inset of a spike up to ~23 times its thickness (`BEVEL.md` §5, "Punte acute").
 *
 * @typedef {{ ux: Float64Array; uy: Float64Array; length: Float64Array }} Miters
 */

/**
 * @param {import('./bevel').BevelInputRing} ring
 * @returns {Miters}
 */
const getMiters = ({ x, edgeNormals }) => {
    const count = x.length;
    const ux = new Float64Array(count);
    const uy = new Float64Array(count);
    const length = new Float64Array(count);

    for (let index = 0; index < count; index++) {
        const [px, py] = edgeNormals[(index - 1 + count) % count];
        const [cx, cy] = edgeNormals[index];
        const sum = Math.hypot(px + cx, py + cy);
        if (sum === 0) continue;

        ux[index] = -(px + cx) / sum;
        uy[index] = -(py + cy) / sum;
        // |n1 + n2| = 2 cos(half the turn), so 1 / cos(half the turn) = 2 / |n1 + n2|.
        length[index] = 2 / sum;
    }

    return { ux, uy, length };
};

/**
 * @param {import('./bevel').BevelInputRing[]} rings
 * @param {ReturnType<typeof import('./bevel-segments').createSegmentGrid>} query - Grid of the segments of `rings`.
 * @returns {import('./bevel').RayCaster}
 */
export const createRayCaster =
    (rings, query) => (ring, index, ox, oy, ux, uy, reach) => {
        const count = rings[ring].x.length;
        const tx = ox + ux * reach;
        const ty = oy + uy * reach;

        let hit = Infinity;
        query(
            Math.min(ox, tx),
            Math.min(oy, ty),
            Math.max(ox, tx),
            Math.max(oy, ty),
            (segment) => {
                if (isOwnEdge(segment, ring, index, count)) return;

                hit = Math.min(hit, raySegment(ox, oy, ux, uy, segment));
            }
        );

        return hit;
    };

/**
 * What the measure of a ring and its corrections (`./bevel-corrections/`) work on: the ring in its group, the two
 * searches on the outline of the group and the geometry of the ring they share, computed once.
 *
 * @typedef {object} MeasureContext
 * @property {import('./bevel').BevelInputRing[]} rings - The whole group (outer ring, then its holes).
 * @property {number} ring - Index of the ring in `rings`.
 * @property {import('./bevel').BevelInputRing} item - `rings[ring]`.
 * @property {number} radius - Requested inset (svg units).
 * @property {Miters} miters - Inward bisector and miter length of every vertex.
 * @property {Float64Array} edgeLengths - Length of edge index -> index + 1.
 * @property {ReturnType<typeof import('./bevel-segments').createSegmentGrid>} query - Grid of the segments of `rings`.
 * @property {import('./bevel').RayCaster} castRay
 */

/**
 * @param {object} params
 * @param {import('./bevel').BevelInputRing[]} params.rings
 * @param {number} params.ring
 * @param {number} params.radius
 * @param {MeasureContext['query']} params.query
 * @param {import('./bevel').RayCaster} params.castRay
 * @returns {MeasureContext}
 */
export const createMeasureContext = ({
    rings,
    ring,
    radius,
    query,
    castRay,
}) => {
    const item = rings[ring];
    const { x, y } = item;
    const count = x.length;
    const edgeLengths = new Float64Array(count);

    for (let index = 0; index < count; index++) {
        const next = (index + 1) % count;
        edgeLengths[index] = Math.hypot(x[next] - x[index], y[next] - y[index]);
    }

    return {
        rings,
        ring,
        item,
        radius,
        miters: getMiters(item),
        edgeLengths,
        query,
        castRay,
    };
};

/**
 * Inset allowed by the thickness across a side of a junction: rays along the inward normal of the side, from points on
 * it next to `vertex` (not from the vertex: there a ray can slip past the end of the opposite side).
 *
 * @param {object} params
 * @param {import('./bevel').RayCaster} params.castRay
 * @param {import('./bevel').BevelInputRing} params.item
 * @param {number} params.ring
 * @param {number} params.vertex - End of the side on the junction.
 * @param {number} params.edge - The side.
 * @param {number} params.toward - Far end of the side.
 * @param {number} params.radius
 * @returns {number}
 */
const getSideInset = ({
    castRay,
    item,
    ring,
    vertex,
    edge,
    toward,
    radius,
}) => {
    const { x, y, edgeNormals } = item;
    const [nx, ny] = edgeNormals[edge];
    const reach = radius / THICKNESS_FRACTION;
    let thickness = Infinity;

    for (const fraction of SIDE_SAMPLES) {
        const ox = x[vertex] + (x[toward] - x[vertex]) * fraction;
        const oy = y[vertex] + (y[toward] - y[vertex]) * fraction;
        thickness = Math.min(
            thickness,
            castRay(ring, vertex, ox, oy, -nx, -ny, reach)
        );
    }

    return Math.min(radius, THICKNESS_FRACTION * thickness);
};

/**
 * Insets of a ring from the local thickness, as measured: no slope, no validation. On a junction `dIn[start]` and
 * `dOut[end]` are the insets of its two sides.
 *
 * @param {MeasureContext} context
 * @param {object} params
 * @param {number} params.tolerance - Max radius of curvature of a concave arc taken as a corner (svg units,
 *   `./bevel-junctions.js`).
 * @param {number} [params.close] - Radius of the closing of the outline (svg units, `prepare.close`): its arcs are not
 *   junctions.
 * @returns {import('./bevel').RingInset}
 */
export const measureRing = (context, { tolerance, close = 0 }) => {
    const { item, ring, radius, castRay } = context;
    const { x, y } = item;
    const { ux, uy, length: miters } = context.miters;
    const count = x.length;
    const dIn = new Float64Array(count);
    const dOut = new Float64Array(count);

    /**
     * Every vertex: the corner moved by the inset (along its bisector, `|miter| * d`) stays within
     * `THICKNESS_FRACTION` of the distance to the opposite side. Hits farther than the requested radius allows are not
     * searched.
     */
    for (let index = 0; index < count; index++) {
        const length = miters[index];
        if (length === 0) continue;

        const value = Math.min(
            radius,
            (THICKNESS_FRACTION *
                castRay(
                    ring,
                    index,
                    x[index],
                    y[index],
                    ux[index],
                    uy[index],
                    (length * radius) / THICKNESS_FRACTION
                )) /
                length
        );
        dIn[index] = value;
        dOut[index] = value;
    }

    /**
     * Junctions (sharp and almost sharp concave corners): each outer side measures the thickness across itself, so the
     * body does not inherit the thinness of the part that leaves it.
     *
     * @type {import('./bevel-junctions').Junction[]}
     */
    const junctions = [];
    const junctionOf = new Int32Array(count).fill(-1);

    for (const junction of findJunctions(item, tolerance, close)) {
        const { start, end } = junction;
        const before = (start - 1 + count) % count;
        const after = (end + 1) % count;
        const side = { castRay, item, ring, radius };
        const insetIn = getSideInset({
            ...side,
            vertex: start,
            edge: before,
            toward: before,
        });
        const insetOut = getSideInset({
            ...side,
            vertex: end,
            edge: end,
            toward: after,
        });

        for (let vertex = start; ; vertex = (vertex + 1) % count) {
            junctionOf[vertex] = junctions.length;
            if (vertex === end) break;
        }

        junctions.push(junction);
        dIn[start] = insetIn;
        dOut[end] = insetOut;
    }

    return { dIn, dOut, junctions, junctionOf };
};
