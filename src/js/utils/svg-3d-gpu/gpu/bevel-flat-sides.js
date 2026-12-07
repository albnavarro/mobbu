import { getJunction } from './bevel-junctions';

/**
 * Flat junction sides, part of the transition step of the flow (`./bevel.js`, before the slope). Once a correction
 * (`corrections.flatSides`), now always on: without it the levels of the profile cross on every drawing.
 *
 * - Why: an edge with different insets at its two ends is shifted as a tilted copy, and the tilt grows with the profile
 *   fraction. Along a curve it does not matter (consecutive copies meet next to the vertex), but the corner point of a
 *   junction lies far along its sides: there the copies of the profile levels fan out and cross, bevel faces folded over
 *   each other. Case: `letter_r_fill` (rdp), centre of the R, `radius: 20`.
 * - How: every side of a junction gets a constant inset along its first stretch. Parallel copies scale with the
 *   fraction, the levels stay nested. Without it, rdp and mob-01 with `radius` 6 and 20: ~480–650 crossings between
 *   levels (7 levels), with it 0.
 * - See `BEVEL.md` §5.
 */

/**
 * Length (× radius) of the flat stretch on every side of a junction.
 */
const FLAT_SIDE_LENGTH = 1;

/**
 * Every side of a junction gets a constant inset along its first `FLAT_SIDE_LENGTH` × radius: the lowest inset of that
 * stretch, the junction side included. A stretch that reaches another junction takes that junction's side too (a short
 * edge between two junctions).
 *
 * @param {{ x: number[]; y: number[] }} ring
 * @param {import('./bevel').RingInset} inset - Changed in place.
 * @param {number} radius
 */
export const flattenJunctionSides = ({ x, y }, inset, radius) => {
    const { dIn, dOut } = inset;
    const count = x.length;
    const maxLength = radius * FLAT_SIDE_LENGTH;

    for (const junction of inset.junctions) {
        if (!junction.isActive) continue;

        for (const isIn of [true, false]) {
            const step = isIn ? count - 1 : 1;

            /**
             * Vertices of the stretch (both insets), then the facing side of a junction reached by the stretch.
             *
            @type {number[]}
            */
            const vertices = [];
            let facing = -1;
            let travelled = 0;
            let vertex = isIn ? junction.start : junction.end;

            while (travelled < maxLength && vertices.length < count) {
                const next = (vertex + step) % count;
                const other = getJunction(inset, next);
                if (other) {
                    if (next === (isIn ? other.end : other.start))
                        facing = next;
                    break;
                }

                travelled += Math.hypot(
                    x[next] - x[vertex],
                    y[next] - y[vertex]
                );
                vertices.push(next);
                vertex = next;
            }

            const sides = isIn ? dOut : dIn;
            let value = isIn ? dIn[junction.start] : dOut[junction.end];
            for (const index of vertices)
                value = Math.min(value, dIn[index], dOut[index]);
            if (facing >= 0) value = Math.min(value, sides[facing]);

            if (isIn) dIn[junction.start] = value;
            else dOut[junction.end] = value;
            if (facing >= 0) sides[facing] = value;
            for (const index of vertices) {
                dIn[index] = value;
                dOut[index] = value;
            }
        }
    }
};
