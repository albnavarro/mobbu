import {
    createRayCaster,
    measureRing,
    THICKNESS_FRACTION,
} from './bevel-measure';
import { createSegmentGrid, getSegments } from './bevel-segments';
import { clampSlope } from './bevel-slope';
import { cutRing, measureCuts } from './bevel-corrections/cut';
import { flattenJunctionSides } from './bevel-corrections/flat-sides';
import { remeasureWithoutDissolved } from './bevel-corrections/remeasure';
import { getOriginalOutline, validateInsets } from './bevel-validate';

/**
 * Bevel insets of a group of wall rings (an outer ring followed by its holes): how far every vertex of the outline
 * moves inward to make the smaller outline of the cap. All values in centered svg user units.
 *
 * The flow (`computeGroupBevel`), one module per step:
 *
 * 1. Measure (`./bevel-measure.js`): the requested radius where the shape allows it, less where it gets thin; the two
 *    sides of a junction (`./bevel-junctions.js`) are measured on their own.
 * 2. Smooth (`./bevel-slope.js`): the inset changes gradually along the outline.
 * 3. Validate (`./bevel-validate.js`): the inset outline (`./bevel-offset.js`) must not cross itself or leave the shape,
 *    the insets shrink where it does.
 *
 * Corrections (`./bevel-corrections/`): fixes for specific failures of the base flow, tuned on the current drawings, each in its
 * own module with problem, case, fix and how to turn it off (`BEVEL.md` §5). Every correction has its flag in `bevel.corrections`
 * (`BevelCorrections`): off, the base flow alone.
 *
 * - `remeasure.js` (on by default): measure again without the junctions the validation dissolved.
 * - `cut.js` (on by default): cut the corner point of a junction that goes too far.
 * - `flat-sides.js` (on by default): constant inset along the first stretch of every junction side.
 * - `cleanup.js` (off by default; before the flow, on the svg outline: `getRingGroups` in `./extrude.js`): micro edges
 *   merged.
 *
 * `cut` and `flatSides` work together: with only one of them the levels of the profile can cross again (folded bevel
 * faces). The validation still keeps the inset outline inside the shape.
 */

/**
 * Corrections of the bevel (`./bevel-corrections/`), resolved from `bevel.corrections` (`resolveBevel` in `./materials.js`).
 *
 * @typedef {object} BevelCorrections
 * @property {boolean} remeasure - `./bevel-corrections/remeasure.js`.
 * @property {boolean} cut - `./bevel-corrections/cut.js`.
 * @property {boolean} flatSides - `./bevel-corrections/flat-sides.js`.
 * @property {boolean} cleanup - `./bevel-corrections/cleanup.js`, applied to the outline before the flow (`./extrude.js`).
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
 * @param {BevelCorrections} params.corrections
 * @param {number} [params.close] - Radius of the closing of the outline (svg units, `prepare.close`, `./prepare.js`):
 *   its arcs are never junctions (`./bevel-junctions.js`).
 * @returns {GroupBevel | null} Null when the shape is too small for any bevel.
 */
export const computeGroupBevel = ({
    rings,
    radius,
    corrections,
    close = 0,
}) => {
    if (rings.length === 0 || !(radius > 0)) return null;

    const cellSize = radius / THICKNESS_FRACTION;
    const castRay = createRayCaster(
        rings,
        createSegmentGrid(getSegments(rings), cellSize)
    );

    /**
     * Outline the validation compares with: the input rings, built again only when a junction is cut.
     */
    const uncut = getOriginalOutline(rings, cellSize);

    /**
     * Step 2, also after every shrink of the validation.
     *
     * @param {BevelInputRing} item
     * @param {RingInset} inset
     */
    const smooth = (item, inset) => {
        if (corrections.flatSides) flattenJunctionSides(item, inset, radius); // Correction: ./bevel-corrections/flat-sides.js
        clampSlope(item, inset);
    };

    /**
     * One full bevel of the group without the junctions in `dissolved`.
     *
     * @param {Set<string>[]} dissolved
     */
    const attempt = (dissolved) => {
        const cuts = rings.map((item, ring) => {
            const inset = measureRing({
                item,
                ring,
                radius,
                castRay,
                close,
                dissolved: dissolved[ring],
            });
            if (corrections.cut) measureCuts({ item, ring, inset, castRay }); // Correction: ./bevel-corrections/cut.js
            smooth(item, inset);
            return cutRing(item, inset); // Correction: ./bevel-corrections/cut.js (the ring as it is without cuts)
        });

        const cutRings = cuts.map(({ ring }) => ring);
        const insets = cuts.map(({ inset }) => inset);
        const hasCuts = cutRings.some((ring, index) => ring !== rings[index]);

        const isValid = validateInsets({
            rings: cutRings,
            insets,
            radius,
            cellSize,
            original: hasCuts ? getOriginalOutline(cutRings, cellSize) : uncut,
            smooth,
        });

        return {
            result: isValid ? { rings: cutRings, insets } : null,
            insets,
        };
    };

    // Correction: ./bevel-corrections/remeasure.js (off: one attempt, nothing dissolved)
    return corrections.remeasure
        ? remeasureWithoutDissolved(rings.length, attempt)
        : attempt(rings.map(() => new Set())).result;
};
