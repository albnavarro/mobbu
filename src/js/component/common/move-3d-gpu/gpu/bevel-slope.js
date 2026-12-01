import { getJunction } from './bevel-junctions';

/**
 * Slope: the inset changes gradually along the outline, a narrowing shape gets a narrowing bevel instead of a step.
 */

/**
 * Max change of the inset per unit of outline length.
 */
const SLOPE = 0.5;

/**
 * `d[i] <= d[j] + SLOPE * distance(i, j)` around the closed outline (two laps each way cover the wrap). Outside the
 * junctions the two insets of a vertex are joined (the lower one). Junctions stop the propagation in both directions:
 * their outer sides are clamped by their neighbours, never the other way (a junction shrunk by the validation does not
 * drag the body down with it).
 *
 * @param {{ x: number[]; y: number[] }} ring
 * @param {import('./bevel').RingInset} inset - Changed in place.
 */
export const clampSlope = ({ x, y }, inset) => {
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
