import { getRoundedValue } from '../utils/animation-utils';

/**
 * Passo di riferimento (ms) dell'integrazione: un frame a 60fps.
 */
const FRAME_DURATION = 1000 / 60;

/**
 * @param {Object} param
 * @param {import('./type').SpringValues[]} param.values
 * @param {number} param.tension
 * @param {number} param.friction
 * @param {number} param.mass
 * @param {number} param.precision
 * @param {number} param.delta - Duration of the current frame in ms
 * @returns {import('./type').SpringValues[]}
 */
export const springGetValuesOndraw = ({
    values,
    tension,
    friction,
    mass,
    precision,
    delta,
}) => {
    /**
     * Un frame lungo si divide in passi da circa 16ms: con un passo solo l'integrazione perde precisione e, con molla o
     * attrito alti, diverge.
     */
    const steps = Math.max(1, Math.round(delta / FRAME_DURATION));
    const stepSeconds = delta / steps / 1000;

    return values.map((item) => {
        const { currentValue, toValue, velocity } = item;

        // New values.
        let newVelocity = velocity;
        let rawCurrentValue = currentValue;

        for (let step = 0; step < steps; step++) {
            const tensionForce = -tension * (rawCurrentValue - toValue);
            const dampingForce = -friction * newVelocity;
            const acceleration = (tensionForce + dampingForce) / mass;

            newVelocity += acceleration * stepSeconds;
            rawCurrentValue += newVelocity * stepSeconds;
        }

        const newCurrentValue = getRoundedValue(rawCurrentValue);

        const isVelocity = Math.abs(newVelocity) <= 0.1;
        const isDisplacement =
            tension === 0 || Math.abs(toValue - newCurrentValue) <= precision;

        const isSettled = isVelocity && isDisplacement;

        if (isSettled) {
            return {
                ...item,
                currentValue: toValue,
                velocity: newVelocity,
                settled: true,
            };
        }

        return {
            ...item,
            currentValue: newCurrentValue,
            velocity: newVelocity,
            settled: false,
        };
    });
};
