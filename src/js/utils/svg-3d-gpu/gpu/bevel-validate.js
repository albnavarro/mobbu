import { getJunction } from './bevel-junctions';
import { getInsetRing } from './bevel-offset';
import {
    createSegmentGrid,
    getCrossings,
    getSegments,
    isCrossing,
} from './bevel-segments';

/**
 * Validate: the full inset outline must not cross itself or leave the shape. Where it does the insets shrink, locally
 * first, then the whole group, then no bevel.
 */

/**
 * Local fixes (shrink the inset where the inset outline breaks), then the whole group halved, then no bevel.
 */
const LOCAL_FIX_ITERATIONS = 20;
const GLOBAL_FIX_ITERATIONS = 4;

/**
 * Below this fraction of the radius the bevel is not worth drawing.
 */
const MIN_RADIUS_FRACTION = 0.02;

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
 * @param {import('./bevel').BevelInputRing[]} rings
 * @param {number} cellSize
 * @returns {OriginalOutline}
 */
export const getOriginalOutline = (rings, cellSize) => {
    const crossings = getCrossings(rings, cellSize);

    return {
        query: createSegmentGrid(getSegments(rings), cellSize),
        crossingKeys: new Set(crossings.map(({ key }) => key)),
        crossingSegments: new Set(
            crossings.flatMap(({ a, b }) => [
                `${a.ring}:${a.index}`,
                `${b.ring}:${b.index}`,
            ])
        ),
    };
};

/**
 * Vertices of the full inset outline that make it invalid (crossing segments), null when an offset consumes a whole
 * ring. Crossings already in the svg outline (a self intersecting path) are not the bevel's fault: ignored.
 *
 * @param {import('./bevel').BevelInputRing[]} rings
 * @param {import('./bevel').RingInset[]} insets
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
 * @param {import('./bevel').RingInset} inset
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
 * @param {import('./bevel').RingInset[]} insets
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
 * @param {import('./bevel').RingInset[]} insets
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
 * Shrink the insets until the full inset outline is valid: locally first, then the whole group. After every shrink the
 * transition is applied again (`transition`, step 2 of the flow in `./bevel.js`).
 *
 * @param {object} params
 * @param {import('./bevel').BevelInputRing[]} params.rings
 * @param {import('./bevel').RingInset[]} params.insets - Shrunk in place.
 * @param {number} params.radius
 * @param {number} params.cellSize
 * @param {OriginalOutline} params.original
 * @param {(ring: import('./bevel').BevelInputRing, inset: import('./bevel').RingInset) => void} params.transition
 * @returns {boolean} False: no valid bevel.
 */
export const validateInsets = ({
    rings,
    insets,
    radius,
    cellSize,
    original,
    transition,
}) => {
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
            return max >= radius * MIN_RADIUS_FRACTION;
        }

        if (invalid && attempt < LOCAL_FIX_ITERATIONS)
            shrinkInvalid(invalid, insets, radius);
        else shrinkAll(insets);

        for (const [ring, item] of rings.entries())
            transition(item, insets[ring]);
    }

    return false;
};
