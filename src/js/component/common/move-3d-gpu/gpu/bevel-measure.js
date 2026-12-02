import { findJunctions } from './bevel-junctions';
import { raySegment } from './bevel-segments';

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
 * A fillet is a junction only when its narrow side is thinner than this fraction of the wide one: otherwise it is a
 * curve of the drawing and stays a curve (absorbing it would cut a corner into the cap).
 */
const FILLET_SIDE_RATIO = 0.75;

/**
 * Lower bound of `1 + cos(turn)`: an outline that turns back on itself (spike) would get an infinite miter.
 */
const MIN_MITER_DENOMINATOR = 0.02;

/**
 * Inward miter of every vertex.
 *
 * @param {import('./bevel').BevelInputRing} ring
 * @returns {{ mx: Float64Array; my: Float64Array }}
 */
const getMiters = ({ x, edgeNormals }) => {
    const count = x.length;
    const mx = new Float64Array(count);
    const my = new Float64Array(count);

    for (let index = 0; index < count; index++) {
        const [px, py] = edgeNormals[(index - 1 + count) % count];
        const [cx, cy] = edgeNormals[index];
        const denominator = Math.max(
            1 + px * cx + py * cy,
            MIN_MITER_DENOMINATOR
        );
        mx[index] = -(px + cx) / denominator;
        my[index] = -(py + cy) / denominator;
    }

    return { mx, my };
};

/**
 * @param {import('./bevel').BevelInputRing[]} rings
 * @param {ReturnType<typeof import('./bevel-segments').createSegmentGrid>} query - Grid of the segments of `rings`.
 * @returns {import('./bevel').RayCaster}
 */
export const createRayCaster =
    (rings, query) => (ring, index, ox, oy, ux, uy, reach) => {
        const count = rings[ring].x.length;
        const before = (index - 1 + count) % count;
        const tx = ox + ux * reach;
        const ty = oy + uy * reach;

        let hit = Infinity;
        query(
            Math.min(ox, tx),
            Math.min(oy, ty),
            Math.max(ox, tx),
            Math.max(oy, ty),
            (segment) => {
                if (
                    segment.ring === ring &&
                    (segment.index === index || segment.index === before)
                ) {
                    return;
                }

                hit = Math.min(hit, raySegment(ox, oy, ux, uy, segment));
            }
        );

        return hit;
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
 * @param {object} params
 * @param {import('./bevel').BevelInputRing} params.item
 * @param {number} params.ring
 * @param {number} params.radius
 * @param {import('./bevel').RayCaster} params.castRay
 * @param {number} [params.close] - Radius of the closing of the outline (svg units, `prepare.close`): its arcs are not
 *   junctions.
 * @param {Set<string>} params.dissolved - `start:end` of the junctions dissolved by an earlier validation: not junctions
 *   (`./bevel-corrections/remeasure.js`).
 * @returns {import('./bevel').RingInset}
 */
export const measureRing = ({
    item,
    ring,
    radius,
    castRay,
    close = 0,
    dissolved,
}) => {
    const { x, y } = item;
    const { mx, my } = getMiters(item);
    const count = x.length;
    const dIn = new Float64Array(count);
    const dOut = new Float64Array(count);

    /**
     * Every vertex: the corner moved by the inset (along its bisector, `|miter| * d`) stays within
     * `THICKNESS_FRACTION` of the distance to the opposite side. Hits farther than the requested radius allows are not
     * searched.
     */
    for (let index = 0; index < count; index++) {
        const length = Math.hypot(mx[index], my[index]);
        if (length === 0) continue;

        const value = Math.min(
            radius,
            (THICKNESS_FRACTION *
                castRay(
                    ring,
                    index,
                    x[index],
                    y[index],
                    mx[index] / length,
                    my[index] / length,
                    (length * radius) / THICKNESS_FRACTION
                )) /
                length
        );
        dIn[index] = value;
        dOut[index] = value;
    }

    /**
     * Junctions: each outer side measures the thickness across itself, so the body does not inherit the thinness of the
     * part that leaves it.
     *
     * @type {import('./bevel-junctions').Junction[]}
     */
    const junctions = [];
    const junctionOf = new Int32Array(count).fill(-1);

    for (const junction of findJunctions(item, radius, close)) {
        const { start, end } = junction;
        const key = `${start}:${end}`;
        if (dissolved.has(key)) continue;

        const isFillet = start !== end;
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

        // A fillet between two sides about as thick is a curve of the drawing: no junction.
        if (
            isFillet &&
            Math.min(insetIn, insetOut) >
                Math.max(insetIn, insetOut) * FILLET_SIDE_RATIO
        )
            continue;

        for (let vertex = start; ; vertex = (vertex + 1) % count) {
            junctionOf[vertex] = junctions.length;
            if (vertex === end) break;
        }

        junction.key = key;
        junctions.push(junction);
        dIn[start] = insetIn;
        dOut[end] = insetOut;
    }

    return { dIn, dOut, junctions, junctionOf };
};
