import { MobCore } from '../../../mob-core';

/**
 * @param {(time: number, delta: number) => void} rafFunction
 * @returns {void}
 */
export const resume = (rafFunction) => {
    MobCore.useFrame(() => {
        MobCore.useNextTick(({ time, delta }) => {
            rafFunction(time, delta);
        });
    });
};
