import { MobCore } from '../../../../mob-core/index.js';
import { fpsLoadedLog } from '../fps-log-initialization.js';
import { applyStagger } from '../stagger/apply-stagger.js';
import { shouldInitializeStagger } from '../stagger/should-initialize.js';
import { STAGGER_DEFAULT_INDEX_OBJ } from '../stagger/stagger-constant.js';
import {
    defaultCallback,
    defaultCallbackOnComplete,
} from './default-callback.js';
import { updateSubScribers, updateSubscribersCache } from './set-callback.js';

/**
 * Subscribers of time tween, spring and lerp and their stagger: who receives the values and in which frame. It knows
 * nothing about the animation ( values, run, pause ).
 */
export default class MobTweenSubscribers {
    /**
     * @type {string}
     */
    #label;

    /**
     * @type {import('../stagger/type.js').StaggerObject}
     */
    #stagger;

    /**
     * @type {import('./type.js').CallbackDefault}
     */
    #callback = [];

    /**
     * @type {import('./type.js').CallbackCache}
     */
    #callbackCache = [];

    /**
     * @type {import('./type.js').CallbackDefault}
     */
    #callbackOnComplete = [];

    /**
     * @type {(() => void)[]}
     */
    #unsubscribeCache = [];

    /**
     * @type {import('../stagger/type.js').StaggerFrameIndexObject}
     */
    #slowestStagger = STAGGER_DEFAULT_INDEX_OBJ;

    /**
     * @type {import('../stagger/type.js').StaggerFrameIndexObject}
     */
    #fastestStagger = STAGGER_DEFAULT_INDEX_OBJ;

    /**
     * @type {boolean}
     */
    #isStaggerReady = false;

    /**
     * @type {boolean}
     */
    #isFreezed = false;

    /**
     * @param {string} label
     * @param {import('../stagger/type.js').StaggerObject} stagger
     */
    constructor(label, stagger) {
        this.#label = label;
        this.#stagger = stagger;
    }

    /**
     * @param {(arg0: any) => void} cb
     * @returns {() => void}
     */
    subscribe(cb) {
        const { arrayOfCallbackUpdated, unsubscribeCb } = updateSubScribers(
            cb,
            this.#callback
        );
        this.#callback = arrayOfCallbackUpdated;

        return () => (this.#callback = unsubscribeCb(this.#callback));
    }

    /**
     * @param {(arg0: any) => void} cb
     * @returns {() => void}
     */
    subscribeCache(cb) {
        const { arrayOfCallbackUpdated, unsubscribeCb, unsubscribeCache } =
            updateSubscribersCache(
                cb,
                this.#callbackCache,
                this.#unsubscribeCache
            );
        this.#callbackCache = arrayOfCallbackUpdated;
        this.#unsubscribeCache = unsubscribeCache;

        return () => (this.#callbackCache = unsubscribeCb(this.#callbackCache));
    }

    /**
     * @param {(arg0: any) => void} cb
     * @returns {() => void}
     */
    onComplete(cb) {
        const { arrayOfCallbackUpdated, unsubscribeCb } = updateSubScribers(
            cb,
            this.#callbackOnComplete
        );
        this.#callbackOnComplete = arrayOfCallbackUpdated;

        return () =>
            (this.#callbackOnComplete = unsubscribeCb(
                this.#callbackOnComplete
            ));
    }

    /**
     * @returns {boolean}
     */
    isStaggerReady() {
        return this.#isStaggerReady;
    }

    /**
     * The stagger needs the real fps: the first run waits for them. Without stagger or subscribers there is nothing to
     * wait for, the check is repeated at the next run.
     *
     * @returns {Promise<void>}
     */
    async initializeStagger() {
        if (
            !shouldInitializeStagger(
                this.#stagger.each,
                !this.#isStaggerReady,
                this.#callbackCache,
                this.#callback
            )
        )
            return;

        const { averageFPS } = await MobCore.useFps();
        fpsLoadedLog(this.#label, averageFPS);

        const result = applyStagger({
            stagger: this.#stagger,
            callback: this.#callback,
            callbackCache: this.#callbackCache,
            callbackOnComplete: this.#callbackOnComplete,
        });

        this.#callback = result.callback;
        this.#callbackCache = result.callbackCache;
        this.#callbackOnComplete = result.callbackOnComplete;
        this.#slowestStagger = result.slowestStagger;
        this.#fastestStagger = result.fastestStagger;
        this.#isStaggerReady = true;
    }

    /**
     * Values of the current frame.
     *
     * @param {Record<string, number>} callbackObject
     * @param {boolean} shouldStagger
     * @returns {void}
     */
    fire(callbackObject, shouldStagger) {
        defaultCallback({
            stagger: this.#stagger,
            callback: this.#callback,
            callbackCache: this.#callbackCache,
            callbackObject,
            useStagger: shouldStagger,
        });
    }

    /**
     * Final values. With stagger `onComplete` is fired by the fastest or by the slowest subscriber ( waitComplete ).
     *
     * @param {Record<string, number>} callbackObject
     * @param {boolean} shouldStagger
     * @param {() => void} onComplete
     * @returns {void}
     */
    fireComplete(callbackObject, shouldStagger, onComplete) {
        defaultCallbackOnComplete({
            onComplete,
            callback: this.#callback,
            callbackCache: this.#callbackCache,
            callbackOnComplete: this.#callbackOnComplete,
            callbackObject,
            stagger: this.#stagger,
            slowestStagger: this.#slowestStagger,
            fastestStagger: this.#fastestStagger,
            useStagger: shouldStagger,
        });
    }

    /**
     * @returns {void}
     */
    freeze() {
        if (this.#isFreezed) return;

        for (const { cb } of this.#callbackCache) MobCore.useCache.freeze(cb);
        this.#isFreezed = true;
    }

    /**
     * @returns {void}
     */
    unFreeze() {
        if (!this.#isFreezed) return;

        for (const { cb } of this.#callbackCache)
            MobCore.useCache.unFreeze({ id: cb });
        this.#isFreezed = false;
    }

    /**
     * Remove the values not delivered yet.
     *
     * @returns {void}
     */
    clean() {
        for (const { cb } of this.#callbackCache) MobCore.useCache.clean(cb);
    }

    /**
     * @returns {void}
     */
    destroy() {
        this.#callback = [];
        this.#callbackCache = [];
        this.#callbackOnComplete = [];
        for (const unsubscribe of this.#unsubscribeCache) unsubscribe();
        this.#unsubscribeCache = [];
    }
}
