import {
    createMeasureContext,
    createRayCaster,
    measureRing,
    THICKNESS_FRACTION,
} from './bevel-measure';
import { createSegmentGrid, getSegments } from './bevel-segments';
import { clampSlope } from './bevel-slope';
import { MEASURE_CORRECTIONS } from './bevel-corrections';
import { cutRing, measureCuts } from './bevel-corrections/cut';
import { flattenJunctionSides } from './bevel-flat-sides';
import { getOriginalOutline, validateInsets } from './bevel-validate';

/**
 * Bevel insets of a group of wall rings (an outer ring followed by its holes): how far every vertex of the outline
 * moves inward to make the smaller outline of the cap. All values in centered svg user units.
 *
 * The flow (`computeGroupBevel`), one module per step:
 *
 * 1. Measure (`./bevel-measure.js`): the requested radius where the shape allows it, less where it gets thin; the two
 *    sides of a junction (`./bevel-junctions.js`: a sharp or almost sharp concave corner, a frame) are measured on
 *    their own.
 * 2. Transition: constant inset along the first stretch of every junction side (`./bevel-flat-sides.js`, the levels of
 *    the profile stay nested), then the inset changes gradually along the outline (`./bevel-slope.js`).
 * 3. Validate (`./bevel-validate.js`): the inset outline (`./bevel-offset.js`) must not cross itself or leave the shape,
 *    the insets shrink where it does.
 *
 * Corrections (`./bevel-corrections/`): fixes for specific failures of the base flow, tuned on the current drawings,
 * each in its own module with problem, case, fix and how to turn it off (`BEVEL.md` §5). Every correction has its flag
 * in `bevel.corrections`: off, the base flow alone. The registry (`./bevel-corrections/index.js`) lists them: the
 * corrections of the measure run from there, in order, with the same context as the measure (`MeasureContext`).
 *
 * - `cut.js` (on by default): cut the corner point of a junction that goes too far, instead of letting the validation
 *   shrink its sides.
 * - `facing.js` (on by default): bound the measure by the distance to the nearest facing side, where the ray along the
 *   bisector slips past the end of a part in front (jagged bevel).
 * - `smooth-measure.js` (on by default): gaussian mean of the measured insets along the outline, where they wave
 *   (thickness measured by one ray per vertex against a tilted side).
 */

/**
 * @typedef {object} BevelInputRing
 * @property {number[]} x
 * @property {number[]} y
 * @property {[number, number][]} edgeNormals - Outward normal of edge index -> index + 1.
 */

/**
 * A ring with its cut junctions split (`./bevel-corrections/cut.js`): every cut corner vertex appears twice, the zero length edge
 * between the two copies is the cut (its normal is the normal of the cut). Without cuts the input ring itself (no maps).
 *
 * @typedef {BevelInputRing & { source?: Int32Array; edgeSource?: Int32Array }} BevelRing
 * @property {Int32Array} [source] - Vertex of the input ring of every vertex.
 * @property {Int32Array} [edgeSource] - Edge of the input ring of every edge, -1 for a cut.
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
 * @property {BevelRing[]} rings - The input rings, split where a junction is cut: the mesh is built on these.
 * @property {RingInset[]} insets - One per ring, indexed as `rings`.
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
 * @param {object} params
 * @param {BevelInputRing[]} params.rings - Outer ring first, then its holes (outer positive area, holes negative).
 * @param {number} params.radius - Requested inset (svg units).
 * @param {number} params.cornerTolerance - Concave arcs with a radius of curvature up to this fraction of `radius` are
 *   corners, with a frame (`./bevel-junctions.js`, `bevel.cornerTolerance`).
 * @param {import('./bevel-corrections').BevelCorrections} params.corrections
 * @param {number} [params.close] - Radius of the closing of the outline (svg units, `prepare.close`, `./prepare.js`):
 *   its arcs are never junctions (`./bevel-junctions.js`).
 * @returns {GroupBevel | null} Null when the shape is too small for any bevel.
 */
export const computeGroupBevel = ({
    rings,
    radius,
    cornerTolerance,
    corrections,
    close = 0,
}) => {
    if (rings.length === 0 || !(radius > 0)) return null;

    const tolerance = Math.max(0, cornerTolerance) * radius;

    const cellSize = radius / THICKNESS_FRACTION;
    const query = createSegmentGrid(getSegments(rings), cellSize);
    const castRay = createRayCaster(rings, query);

    /**
     * Step 2, also after every shrink of the validation.
     *
     * @param {BevelInputRing} item
     * @param {RingInset} inset
     */
    const transition = (item, inset) => {
        flattenJunctionSides(item, inset, radius);
        clampSlope(item, inset);
    };

    const cuts = rings.map((item, ring) => {
        const context = createMeasureContext({
            rings,
            ring,
            radius,
            query,
            castRay,
        });
        const inset = measureRing(context, { tolerance, close });

        // Corrections of the measure: ./bevel-corrections/index.js
        for (const { key, apply } of MEASURE_CORRECTIONS) {
            if (corrections[key] === true) apply(context, inset);
        }

        if (corrections.cut) measureCuts(context, inset); // Correction: ./bevel-corrections/cut.js
        transition(item, inset);
        return cutRing(item, inset); // Correction: ./bevel-corrections/cut.js (the ring as it is without cuts)
    });

    const cutRings = cuts.map(({ ring }) => ring);
    const insets = cuts.map(({ inset }) => inset);

    const isValid = validateInsets({
        rings: cutRings,
        insets,
        radius,
        cellSize,
        // The outline the validation compares with: the input rings, with the cut corners split.
        original: getOriginalOutline(cutRings, cellSize),
        transition,
    });

    return isValid ? { rings: cutRings, insets } : null;
};
