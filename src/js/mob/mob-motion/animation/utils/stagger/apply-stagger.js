import { staggerIsOutOfRangeWarning } from '../warning.js';
import { setStagger } from './set-stagger.js';
import { STAGGER_DEFAULT_INDEX_OBJ } from './stagger-constant.js';
import { getStaggerArray } from './stagger-utils.js';

/**
 * Assign index and frame to every subscriber. Used by time tween, spring, lerp, sequencer and scroller tween. With a
 * grid out of range ( more columns than subscribers ) it warns and leaves the subscribers as they are.
 *
 * It must be called when the subscribers are final: in the tweens after `await MobCore.useFps()`, not before, otherwise
 * the subscribers added while waiting are lost.
 *
 * @type {import('./type.js').ApplyStagger}
 */
export const applyStagger = ({
    stagger,
    callback,
    callbackCache,
    callbackOnComplete,
}) => {
    const arrayDefault = getStaggerArray(callbackCache, callback);

    if (stagger.grid.col > arrayDefault.length) {
        staggerIsOutOfRangeWarning(arrayDefault.length);

        return {
            callback,
            callbackCache,
            callbackOnComplete,
            isInRange: false,
            slowestStagger: STAGGER_DEFAULT_INDEX_OBJ,
            fastestStagger: STAGGER_DEFAULT_INDEX_OBJ,
        };
    }

    const {
        staggerArray,
        staggerArrayOnComplete,
        slowestStagger,
        fastestStagger,
    } = setStagger({
        arrayDefault,
        arrayOnStop: callbackOnComplete,
        stagger,
        slowestStagger: STAGGER_DEFAULT_INDEX_OBJ,
        fastestStagger: STAGGER_DEFAULT_INDEX_OBJ,
    });

    const isCache = arrayDefault === callbackCache;

    return {
        callback: isCache
            ? callback
            : /** @type {import('../callbacks/type.js').CallbackDefault} */ (
                  staggerArray
              ),
        callbackCache: isCache
            ? /** @type {import('../callbacks/type.js').CallbackCache} */ (
                  staggerArray
              )
            : callbackCache,
        callbackOnComplete: staggerArrayOnComplete,
        isInRange: true,
        slowestStagger,
        fastestStagger,
    };
};
