import { getRoundedValue, lerp } from '../utils/animation-utils';

/**
 * Durata (ms) del frame a cui si riferisce `velocity`: 60fps.
 */
const FRAME_DURATION = 1000 / 60;

/**
 * @param {Object} param
 * @param {import('./type').LerpValues[]} param.values
 * @param {number} param.delta - Duration of the current frame in ms
 * @param {number} param.velocity
 * @param {number} param.precision
 * @returns {import('./type').LerpValues[]}
 */
export const lerpGetValuesOnDraw = ({ values, delta, velocity, precision }) => {
    /**
     * Quota della distanza percorsa in questo frame. `velocity` è la quota in un frame a 60fps: la distanza che resta si
     * moltiplica a ogni frame, quindi per una durata diversa serve l'esponente. Due frame da 8ms valgono uno da 16.
     */
    const amount = 1 - (1 - velocity) ** (delta / FRAME_DURATION);

    return values.map((item) => {
        if (item.settled) return item;

        const { currentValue, toValue } = item;

        const lerpValue = lerp(currentValue, toValue, amount);
        const newCurrentValue = getRoundedValue(lerpValue);

        // const settled =
        //     Number(Math.abs(toValue - newCurrentValue).toFixed(4)) <= precision;

        /**
         * Settled when:
         *
         * - The distance from the target is within `precision`.
         * - Or the step was swallowed by the rounding (4 decimals): the value can never get closer.
         *
         * The step per frame is about `distance * velocity * 60 / fps`: near the target it goes below 0.00005 and
         * `getRoundedValue` returns the same value. With an high refresh rate this happens before the distance reaches
         * `precision` (e.g. velocity 0.06, precision 0.001: at 60fps the value stops at < 0.00083, inside precision, at
         * 120fps it stops at ~0.0016, outside). Without the second check the lerp never settles, the promise never
         * resolves and the frame loop never stops.
         * - With `delta` 0 (two frames with the same timestamp) the value does not move, but it is not arrived.
         */
        const isSettled =
            Math.round(Math.abs(toValue - newCurrentValue) * 10_000) / 10_000 <=
                precision ||
            (delta > 0 && newCurrentValue === currentValue);

        if (isSettled) {
            return {
                ...item,
                currentValue: toValue,
                settled: true,
            };
        }

        return {
            ...item,
            currentValue: newCurrentValue,
            settled: false,
        };
    });
};
