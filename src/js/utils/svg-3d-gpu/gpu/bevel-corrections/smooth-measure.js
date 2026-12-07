/**
 * CORRECTION: smoothing of the measured insets.
 *
 * - Problem: the measure (`../bevel-measure.js`) casts one ray per vertex. Where the inset is limited by the thickness
 *   and the side in front is tilted or curved, consecutive rays hit it at slightly different distances: the inset
 *   waves along the outline, every level of the profile waves with it (wide waves, not dents). It shows with a large
 *   radius, where more of the outline is limited by the thickness.
 * - Case: `letter_r_fill` (rdp), the piece at the bottom left, `radius: 30` px.
 * - Fix: a gaussian mean of the insets along the outline (`SIGMA` × radius of outline length), not across the
 *   junctions (their sides have their own measure), never above the measure: the peaks of the waves come down to the
 *   mean, the dips stay (a dip can be a real thin spot). Raising the dips, even to 1.1 × the measure, brought back
 *   crossings between the levels and more shrinks of the validation (`BEVEL.md` §5).
 * - Off: `bevel.corrections.smoothMeasure: false` (skipped by `computeGroupBevel`, `../bevel.js`; listed in
 *   `./index.js`).
 * - See `BEVEL.md` §5.
 */

/**
 * Standard deviation of the gaussian, times the radius (outline length). The window is cut at 3 × `SIGMA`, and at half
 * of the outline on a ring shorter than that.
 */
const SIGMA = 1;

/**
 * @param {import('../bevel-measure').MeasureContext} context
 * @param {import('../bevel').RingInset} inset - Changed in place (outside the junctions).
 */
export const smoothMeasure = ({ radius, edgeLengths: length }, inset) => {
    const { dIn, dOut, junctionOf } = inset;
    const count = dIn.length;
    const sigma = SIGMA * radius;
    if (!(sigma > 0)) return;

    const window = 3 * sigma;
    const measured = Float64Array.from(dIn);

    let perimeter = 0;
    for (let index = 0; index < count; index++) perimeter += length[index];

    /**
     * Weight of a vertex: its gaussian times the outline length it stands for (half of each of its edges).
     *
     * @param {number} vertex
     * @param {number} distance - Along the outline, from the vertex being smoothed.
     * @returns {number}
     */
    const weightOf = (vertex, distance) =>
        Math.exp(-(distance * distance) / (2 * sigma * sigma)) *
        (length[(vertex - 1 + count) % count] + length[vertex]);

    for (let index = 0; index < count; index++) {
        if (junctionOf[index] >= 0) continue;

        let sum = measured[index] * weightOf(index, 0);
        let weights = weightOf(index, 0);

        for (const direction of [1, -1]) {
            let distance = 0;
            let vertex = index;

            for (let step = 1; step < count; step++) {
                const next = (vertex + direction + count) % count;
                distance += length[direction === 1 ? vertex : next];
                vertex = next;

                // Half of the outline each way: on a ring shorter than the window no vertex counts twice.
                const isPastHalf =
                    direction === 1
                        ? distance * 2 > perimeter
                        : distance * 2 >= perimeter;
                if (isPastHalf || distance > window || junctionOf[vertex] >= 0)
                    break;

                const weight = weightOf(vertex, distance);
                sum += measured[vertex] * weight;
                weights += weight;
            }
        }

        if (!(weights > 0)) continue;

        const value = Math.min(sum / weights, measured[index]);
        dIn[index] = value;
        dOut[index] = value;
    }
};
