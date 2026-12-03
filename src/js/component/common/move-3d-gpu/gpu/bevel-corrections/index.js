import { measureFacing } from './facing';
import { smoothMeasure } from './smooth-measure';

/**
 * Registry of the corrections of the bevel: the one place that lists them. Defaults, the resolution of
 * `bevel.corrections`, the key of the bevel cache (`../bevel-mesh.js`) and the measure corrections run by the flow
 * (`../bevel.js`) all come from here.
 *
 * A new correction:
 *
 * 1. Its module in this folder (header: problem, case, fix, off).
 * 2. Its flag in `Move3DGPUBevelCorrections` (`../../type.d.ts`) and in `DEFAULT_BEVEL_CORRECTIONS` (the type check asks
 *    for it).
 * 3. A correction of the measure: an entry in `MEASURE_CORRECTIONS`, nothing else. Anything else (as `./cut.js`, which
 *    changes the ring): its own line in the flow.
 */

/**
 * Every flag resolved (`resolveBevelCorrections`).
 *
 * @typedef {Required<import('../../type').Move3DGPUBevelCorrections>} BevelCorrections
 */

/**
 * Default of every correction: on.
 *
 * @type {BevelCorrections}
 */
const DEFAULT_BEVEL_CORRECTIONS = {
    cut: true,
    facing: true,
    smoothMeasure: true,
};

const CORRECTION_KEYS = /** @type {(keyof BevelCorrections)[]} */ (
    Object.keys(DEFAULT_BEVEL_CORRECTIONS)
);

/**
 * Corrections of the measure, in the order they run: each one changes in place the insets of a ring as measured
 * (`../bevel-measure.js`), before the cut and the transition.
 *
 * @type {{
 *     key: keyof BevelCorrections;
 *     apply: (
 *         context: import('../bevel-measure').MeasureContext,
 *         inset: import('../bevel').RingInset
 *     ) => void;
 * }[]}
 */
export const MEASURE_CORRECTIONS = [
    { key: 'facing', apply: measureFacing }, // ./facing.js
    { key: 'smoothMeasure', apply: smoothMeasure }, // ./smooth-measure.js
];

/**
 * `true` / `false`: all on / off. An object: the named ones on / off, the others keep their default.
 *
 * @param {import('../../type').Move3DGPUBevel['corrections']} corrections
 * @returns {BevelCorrections}
 */
export const resolveBevelCorrections = (corrections) => {
    const resolved = { ...DEFAULT_BEVEL_CORRECTIONS };

    for (const key of CORRECTION_KEYS) {
        const value =
            typeof corrections === 'boolean' ? corrections : corrections?.[key];
        if (typeof value === 'boolean') resolved[key] = value;
    }

    return resolved;
};

/**
 * Part of the key of the bevel cache: one character per correction.
 *
 * @param {BevelCorrections} corrections
 * @returns {string}
 */
export const getCorrectionsKey = (corrections) =>
    CORRECTION_KEYS.map((key) => (corrections[key] === true ? '1' : '0')).join(
        ''
    );
