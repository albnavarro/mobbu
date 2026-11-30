import { findJunctions, getJunction } from './bevel-junctions';
import { getInsetRing } from './bevel-offset';
import {
    createSegmentGrid,
    getCrossings,
    getSegments,
    isCrossing,
    raySegment,
} from './bevel-segments';

/**
 * Bevel insets of a group of wall rings (an outer ring followed by its holes): how far every vertex of the outline
 * moves inward to make the smaller outline of the cap.
 *
 * 1. Measure: the requested radius where the shape allows it, less where the shape gets thin (`measureRing`).
 * 2. Junctions: where a thin part leaves the body the two sides are measured on their own (`./bevel-junctions.js`).
 * 3. Slope: the inset changes gradually along the outline, a narrowing shape gets a narrowing bevel (`clampSlope`).
 * 4. Validate: the inset outline (`./bevel-offset.js`) must not cross itself or leave the shape, the inset shrinks
 *    where it does (`computeGroupBevel`).
 *
 * All values in centered svg user units.
 */

/**
 * Max part of the local thickness (measured along the corner bisector) taken by one bevel: two facing bevels leave 20%
 * of flat cap between them.
 */
const THICKNESS_FRACTION = 0.4;

/**
 * Max change of the inset per unit of outline length: the bevel narrows with a slope instead of a step.
 */
const SLOPE = 0.5;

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
 * Max part of the distance to the opposite side (along its own direction) reached by the corner point of a sharp
 * junction: a narrow notch puts it far behind the corner, the rest is left to the bevel of the opposite side.
 */
const CORNER_FRACTION = 0.5;

/**
 * Validation: local fixes (shrink the inset where the inset outline breaks), then the whole group halved, then no
 * bevel.
 */
const LOCAL_FIX_ITERATIONS = 20;
const GLOBAL_FIX_ITERATIONS = 4;

/**
 * Below this fraction of the radius the bevel is not worth drawing.
 */
const MIN_RADIUS_FRACTION = 0.02;

/**
 * Lower bound of `1 + cos(turn)`: an outline that turns back on itself (spike) would get an infinite miter.
 */
const MIN_MITER_DENOMINATOR = 0.02;

/**
 * @typedef {object} BevelInputRing
 * @property {number[]} x
 * @property {number[]} y
 * @property {[number, number][]} edgeNormals - Outward normal of edge index -> index + 1.
 */

/**
 * Inset of every vertex, on its two sides: `dIn` for the edge that ends there, `dOut` for the edge that starts there.
 * Equal everywhere except on the junctions.
 *
 * @typedef {object} RingInset
 * @property {Float64Array} dIn
 * @property {Float64Array} dOut
 * @property {import('./bevel-junctions').Junction[]} junctions
 * @property {Int32Array} junctionOf - Junction index of every vertex, -1 outside junctions.
 */

/**
 * @typedef {object} GroupBevel
 * @property {RingInset[]} insets - One per ring.
 */

/**
 * Distance from (ox, oy) along the unit direction (ux, uy) to the group outline, within `reach`. The two edges at
 * vertex `index` of `ring` are excluded.
 *
 * @typedef {(
 *     ring: number,
 *     index: number,
 *     ox: number,
 *     oy: number,
 *     ux: number,
 *     uy: number,
 *     reach: number
 * ) => number} RayCaster
 */

/**
 * Inward miter of every vertex.
 *
 * @param {BevelInputRing} ring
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
 * `d[i] <= d[j] + SLOPE * distance(i, j)` around the closed outline (two laps each way cover the wrap). Junctions stop
 * the propagation in both directions: their outer sides are clamped by their neighbours, never the other way (a
 * junction shrunk by the validation does not drag the body down with it).
 *
 * @param {{ x: number[]; y: number[] }} ring
 * @param {RingInset} inset
 */
const clampSlope = ({ x, y }, inset) => {
    const { dIn, dOut } = inset;
    const count = x.length;

    /**
     * @param {number} index
     * @returns {number}
     */
    const length = (index) => {
        const next = (index + 1) % count;
        return Math.hypot(x[next] - x[index], y[next] - y[index]);
    };

    /**
     * @param {number} index
     */
    const join = (index) => {
        if (getJunction(inset, index)) return;
        const value = Math.min(dIn[index], dOut[index]);
        dIn[index] = value;
        dOut[index] = value;
    };

    /**
     * @param {number} index
     * @returns {boolean}
     */
    const canClampIn = (index) => {
        const junction = getJunction(inset, index);
        return !junction || junction.start === index;
    };

    /**
     * @param {number} index
     * @returns {boolean}
     */
    const canClampOut = (index) => {
        const junction = getJunction(inset, index);
        return !junction || junction.end === index;
    };

    for (let index = 0; index < count; index++) join(index);

    for (let step = 1; step < count * 2; step++) {
        const index = step % count;
        const previous = (index - 1 + count) % count;
        // A junction does not push its insets onto its neighbours: the join stays dry.
        if (canClampIn(index) && !getJunction(inset, previous)) {
            dIn[index] = Math.min(
                dIn[index],
                dOut[previous] + SLOPE * length(previous)
            );
        }
        join(index);
    }

    for (let step = count * 2 - 2; step >= 0; step--) {
        const index = step % count;
        const next = (index + 1) % count;
        if (canClampOut(index) && !getJunction(inset, next)) {
            dOut[index] = Math.min(
                dOut[index],
                dIn[next] + SLOPE * length(index)
            );
        }
        join(index);
    }
};

/**
 * @param {BevelInputRing[]} rings
 * @param {ReturnType<typeof createSegmentGrid>} query - Grid of the segments of `rings`.
 * @returns {RayCaster}
 */
const createRayCaster =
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
 * @param {RayCaster} params.castRay
 * @param {BevelInputRing} params.item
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
 * Sharp junction: the corner point moves to the intersection of the two shifted edges, deeper than either inset. That
 * point too stays within `CORNER_FRACTION` of the distance to the opposite side.
 *
 * @param {object} params
 * @param {RayCaster} params.castRay
 * @param {BevelInputRing} params.item
 * @param {number} params.ring
 * @param {number} params.vertex
 * @param {number} params.insetIn - Inset of the edge that ends at the corner.
 * @param {number} params.insetOut - Inset of the edge that starts there.
 * @returns {number} Scale of both insets (their ratio is kept), 1 = no limit.
 */
const getCornerScale = ({ castRay, item, ring, vertex, insetIn, insetOut }) => {
    const { x, y, edgeNormals } = item;
    const count = x.length;
    const before = (vertex - 1 + count) % count;
    const after = (vertex + 1) % count;
    const [pnx, pny] = edgeNormals[before];
    const [cnx, cny] = edgeNormals[vertex];
    const ex = x[after] - x[vertex];
    const ey = y[after] - y[vertex];
    const px = x[vertex] - x[before];
    const py = y[vertex] - y[before];
    const cross = px * ey - py * ex;
    if (Math.abs(cross) <= 1e-12) return 1;

    const ax = x[vertex] - pnx * insetIn;
    const ay = y[vertex] - pny * insetIn;
    const bx = x[vertex] - cnx * insetOut;
    const by = y[vertex] - cny * insetOut;
    const t = ((bx - ax) * ey - (by - ay) * ex) / cross;
    const cornerX = ax + t * px - x[vertex];
    const cornerY = ay + t * py - y[vertex];
    const excursion = Math.hypot(cornerX, cornerY);
    if (excursion === 0) return 1;

    const limit =
        CORNER_FRACTION *
        castRay(
            ring,
            vertex,
            x[vertex],
            y[vertex],
            cornerX / excursion,
            cornerY / excursion,
            excursion / CORNER_FRACTION
        );

    return excursion > limit ? limit / excursion : 1;
};

/**
 * Insets of a ring from the local thickness, before validation.
 *
 * @param {object} params
 * @param {BevelInputRing} params.item
 * @param {number} params.ring
 * @param {number} params.radius
 * @param {RayCaster} params.castRay
 * @returns {RingInset}
 */
const measureRing = ({ item, ring, radius, castRay }) => {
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

    for (const junction of findJunctions(item, radius)) {
        const { start, end } = junction;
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

        junctions.push(junction);

        const scale = isFillet
            ? 1
            : getCornerScale({
                  castRay,
                  item,
                  ring,
                  vertex: start,
                  insetIn,
                  insetOut,
              });
        dIn[start] = insetIn * scale;
        dOut[end] = insetOut * scale;
    }

    const inset = { dIn, dOut, junctions, junctionOf };
    clampSlope(item, inset);
    return inset;
};

/**
 * The outline before the inset: its segments and its own crossings (a self intersecting svg path is not the bevel's
 * fault, those crossings are ignored).
 *
 * @typedef {object} OriginalOutline
 * @property {ReturnType<typeof createSegmentGrid>} query
 * @property {Set<string>} crossingKeys
 * @property {Set<string>} crossingSegments - `ring:index` of the segments that cross.
 */

/**
 * Vertices of the full inset outline that make it invalid (crossing segments), null when an offset consumes a whole
 * ring. Crossings already in the svg outline (a self intersecting path) are not the bevel's fault: ignored.
 *
 * @param {BevelInputRing[]} rings
 * @param {RingInset[]} insets
 * @param {number} cellSize
 * @param {OriginalOutline} original
 * @returns {{ ring: number; index: number }[] | null} Empty when valid.
 */
const getInvalidVertices = (rings, insets, cellSize, original) => {
    /**
    @type {import('./bevel-offset').InsetRing[]}
    */
    const insetRings = [];

    for (const [ring, item] of rings.entries()) {
        const inset = getInsetRing(item, insets[ring], 1);
        if (!inset) return null;
        insetRings.push(inset);
    }

    /**
    @type {{ ring: number; index: number }[]}
    */
    const invalid = [];

    /**
     * @param {import('./bevel-segments').Segment} segment
     */
    const pushSegment = ({ ring, index }) => {
        const ringCount = rings[ring].x.length;
        invalid.push({ ring, index }, { ring, index: (index + 1) % ringCount });
    };

    // Inset outline crossing itself.
    for (const { key, a, b } of getCrossings(insetRings, cellSize)) {
        if (original.crossingKeys.has(key)) continue;
        pushSegment(a);
        pushSegment(b);
    }

    // Inset outline leaving the shape (crossing the original outline).
    for (const segment of getSegments(insetRings)) {
        if (segment.ax === segment.bx && segment.ay === segment.by) continue;

        let isOutside = false;
        original.query(
            Math.min(segment.ax, segment.bx),
            Math.min(segment.ay, segment.by),
            Math.max(segment.ax, segment.bx),
            Math.max(segment.ay, segment.by),
            (other) => {
                if (
                    isOutside ||
                    original.crossingSegments.has(
                        `${other.ring}:${other.index}`
                    )
                )
                    return;
                isOutside = isCrossing(segment, other);
            }
        );

        if (isOutside) pushSegment(segment);
    }

    return invalid;
};

/**
 * A crossing at a junction or next to it: shrink the narrow side of the junction first (the body keeps its bevel), then
 * the wide one, dissolve the junction only when both are negligible.
 *
 * @param {import('./bevel-junctions').Junction} junction
 * @param {RingInset} inset
 * @param {number} radius
 */
const shrinkJunction = (junction, { dIn, dOut }, radius) => {
    const { start, end } = junction;
    const count = dIn.length;
    const minInset = radius * MIN_RADIUS_FRACTION;
    const isInNarrow = dIn[start] <= dOut[end];
    const narrow = Math.min(dIn[start], dOut[end]);
    const wide = Math.max(dIn[start], dOut[end]);

    if (narrow * 0.5 >= minInset) {
        if (isInNarrow) dIn[start] *= 0.5;
        else dOut[end] *= 0.5;
        return;
    }

    if (wide * 0.5 >= minInset) {
        if (isInNarrow) dOut[end] *= 0.5;
        else dIn[start] *= 0.5;
        return;
    }

    junction.isActive = false;
    for (let vertex = start; ; vertex = (vertex + 1) % count) {
        dIn[vertex] = Math.min(dIn[vertex], narrow);
        dOut[vertex] = Math.min(dOut[vertex], narrow);
        if (vertex === end) break;
    }
};

/**
 * Shrink the insets only where the inset outline breaks: the junctions at or next to an invalid vertex (once per
 * pass), the vertex itself elsewhere.
 *
 * @param {{ ring: number; index: number }[]} invalid
 * @param {RingInset[]} insets
 * @param {number} radius
 */
const shrinkInvalid = (invalid, insets, radius) => {
    /**
    @type {Set<string>}
    */
    const visited = new Set();

    /**
    @type {Set<import('./bevel-junctions').Junction>}
    */
    const shrunk = new Set();

    for (const { ring, index } of invalid) {
        const key = `${ring}:${index}`;
        if (visited.has(key)) continue;
        visited.add(key);

        const inset = insets[ring];
        const count = inset.dIn.length;
        const junctions = [
            index,
            (index - 1 + count) % count,
            (index + 1) % count,
        ]
            .map((vertex) => getJunction(inset, vertex))
            .filter((junction) => junction !== null);

        if (junctions.length === 0) {
            inset.dIn[index] *= 0.5;
            inset.dOut[index] *= 0.5;
            continue;
        }

        for (const junction of junctions) {
            if (shrunk.has(junction)) continue;
            shrunk.add(junction);
            shrinkJunction(junction, inset, radius);
        }
    }
};

/**
 * @param {RingInset[]} insets
 */
const shrinkAll = (insets) => {
    for (const { dIn, dOut } of insets) {
        for (let index = 0; index < dIn.length; index++) {
            dIn[index] *= 0.5;
            dOut[index] *= 0.5;
        }
    }
};

/**
 * @param {object} params
 * @param {BevelInputRing[]} params.rings - Outer ring first, then its holes (outer positive area, holes negative).
 * @param {number} params.radius - Requested inset (svg units).
 * @returns {GroupBevel | null} Null when the shape is too small for any bevel.
 */
export const computeGroupBevel = ({ rings, radius }) => {
    if (rings.length === 0 || !(radius > 0)) return null;

    const cellSize = radius / THICKNESS_FRACTION;
    const query = createSegmentGrid(getSegments(rings), cellSize);
    const castRay = createRayCaster(rings, query);
    const insets = rings.map((item, ring) =>
        measureRing({ item, ring, radius, castRay })
    );

    const crossings = getCrossings(rings, cellSize);

    /**
    @type {OriginalOutline}
    */
    const original = {
        query,
        crossingKeys: new Set(crossings.map(({ key }) => key)),
        crossingSegments: new Set(
            crossings.flatMap(({ a, b }) => [
                `${a.ring}:${a.index}`,
                `${b.ring}:${b.index}`,
            ])
        ),
    };

    for (
        let attempt = 0;
        attempt < LOCAL_FIX_ITERATIONS + GLOBAL_FIX_ITERATIONS;
        attempt++
    ) {
        const invalid = getInvalidVertices(rings, insets, cellSize, original);

        if (invalid?.length === 0) {
            const max = Math.max(
                ...insets.map(({ dIn, dOut }) => Math.max(...dIn, ...dOut))
            );
            return max >= radius * MIN_RADIUS_FRACTION ? { insets } : null;
        }

        if (invalid && attempt < LOCAL_FIX_ITERATIONS)
            shrinkInvalid(invalid, insets, radius);
        else shrinkAll(insets);

        for (const [ring, item] of rings.entries())
            clampSlope(item, insets[ring]);
    }

    return null;
};
