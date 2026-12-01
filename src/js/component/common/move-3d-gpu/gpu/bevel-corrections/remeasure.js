/**
 * CORRECTION: measure again without the dissolved junctions.
 *
 * - Problem: the validation keeps shrinking the insets it already halved. A junction dissolved at the end leaves the
 *   halvings made while it existed (on its own sides and on the outline facing its corner point): a staircase of shrunk
 *   insets along an outline that is valid without the junction.
 * - Case: `letter_p_fill` (rdp), right of the bowl of the P, `radius: 20` on a ~1400px screen.
 * - Fix: when the validation dissolves a junction, the whole group is measured again from scratch without it, until no
 *   new junction is dissolved. When none is dissolved the first result stands: no extra cost.
 * - Off: `bevel.corrections.remeasure: false` (`computeGroupBevel`, `../bevel.js`, calls its `attempt` once with empty
 *   sets).
 * - See `BEVEL.md` §5.
 */

/**
 * Max number of new measures.
 */
const MAX_REMEASURES = 8;

/**
 * @template T
 * @param {number} ringCount
 * @param {(dissolved: Set<string>[]) => {
 *     result: T;
 *     insets: import('../bevel').RingInset[];
 * }} attempt
 *   - One full bevel of the group without the junctions in `dissolved` (`Junction.key`, per ring).
 * @returns {T} The result of the last attempt.
 */
export const remeasureWithoutDissolved = (ringCount, attempt) => {
    /**
    @type {Set<string>[]}
    */
    const dissolved = Array.from({ length: ringCount }, () => new Set());

    for (let pass = 0; ; pass++) {
        const { result, insets } = attempt(dissolved);
        if (pass === MAX_REMEASURES) return result;

        let hasDissolved = false;
        for (const [ring, { junctions }] of insets.entries()) {
            for (const { key, isActive } of junctions) {
                if (isActive || key === undefined) continue;
                dissolved[ring].add(key);
                hasDissolved = true;
            }
        }

        if (!hasDissolved) return result;
    }
};
