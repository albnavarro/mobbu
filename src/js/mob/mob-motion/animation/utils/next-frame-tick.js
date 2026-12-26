import { MobCore } from '../../../mob-core/index.js';

/**
 * Next step of an animation: next frame, after the callbacks of the frame.
 *
 * @param {(time: number, delta: number) => void} fn
 * @returns {void}
 */
export const nextFrameTick = (fn) => {
    MobCore.useFrame(() => {
        MobCore.useNextTick(({ time, delta }) => fn(time, delta));
    });
};
