import { compareKeys } from '../utils/animation-utils.js';
import {
    setFromCurrentByTo,
    setFromToByCurrent,
    setReverseValues,
    applyRelative,
    setToValProcessed,
} from '../utils/tween-action/set-values.js';
import { mergeDeep } from '../../utils/merge-deep.js';
import { getStaggerFromProps } from '../utils/stagger/stagger-utils.js';
import MobTweenSubscribers from '../utils/callbacks/tween-subscribers.js';
import {
    parseGoToObject,
    parseGoFromObject,
    parseGoFromToObject,
    parseSetObject,
} from '../utils/tween-action/actions.js';
import { initRaf } from '../utils/init-raf.js';
import { nextFrameTick } from '../utils/next-frame-tick.js';
import MobRunPromise from '../utils/run-promise.js';
import { compareKeysWarning } from '../utils/warning.js';
import {
    durationIsNumberOrFunctionIsValid,
    easeTweenIsValid,
    easeTweenIsValidGetFunction,
    relativeIsValid,
    valueIsBooleanAndTrue,
} from '../utils/tween-action/tween-validation.js';
import { MobCore } from '../../../mob-core/index.js';
import { mergeArrayTween } from '../utils/tween-action/merge-array.js';
import { createValues } from '../utils/tween-action/create-values.js';
import {
    getValueObj,
    getValueObjFromNative,
    getValueObjToNative,
} from '../utils/tween-action/get-values.js';
import { tweenGetValueOnDraw } from './get-values-on-draw.js';

export default class MobTimeTween {
    /**
     * @type {Function} This Value lives from user call ( goTo etc..) until next call
     */
    #ease;

    /**
     * @type {number}
     */
    #duration;

    /**
     * @type {boolean}
     */
    #relative;

    /**
     * @type {string}
     */
    #uniqueId;

    /**
     * @type {boolean}
     */
    #isRunning;

    /**
     * @type {MobRunPromise}
     */
    #runPromise;

    /**
     * @type {MobTweenSubscribers}
     */
    #subscribers;

    /**
     * @type {import('./type.js').TimeTweenStoreData[]}
     */
    #values;

    /**
     * @type {import('./type.js').TimeTweenInitialData[]}
     */
    #initialData;

    /**
     * @type {{ validation: () => boolean; callback: () => void }[]}
     */
    #externalValidations;

    /**
     * @type {boolean}
     */
    #pauseStatus;

    /**
     * @type {number}
     */
    #startTime;

    /**
     * Id of the current run. Every start (#startRaf) and every interruption increments it: frame chains and onComplete of a previous run stop by themselves. Needed because a goTo while running restarts the tween without closing the Promise.
     *
     * @type {number}
     */
    #runId;

    /**
     * @type {number}
     */
    #timeElapsed;

    /**
     * @type {number}
     */
    #pauseTime;

    /**
     * @type {boolean}
     */
    #useStagger;

    /**
     * @type {boolean}
     */
    #fpsInLoading;

    /**
     * This value is the base value merged with new value in custom prop passed form user in goTo etc..
     *
     * @type {import('./type.js').TimeTweenDefault}
     */
    #defaultProps;

    /**
     * Available methods:
     *
     * ```javascript
     * myTween.set();
     * myTween.goTo();
     * myTween.goFrom();
     * myTween.goFromTo();
     * myTween.subscribe();
     * myTween.subscribeCache();
     * myTween.onComplete();
     * myTween.updateEase();
     * myTween.getId();
     * myTween.get();
     * myTween.getTo();
     * myTween.getFrom();
     * myTween.getToNativeType();
     * myTween.getFromNativeType();
     * ```
     *
     * @example
     *     ```javascript
     *     const myTween = new HandleTween({
     *       data: Object.<string, number>,
     *       duration: Number,
     *       ease: String,
     *       relative: Boolean
     *       stagger:{
     *          each: Number,
     *          from: Number|String|{x:number,y:number},
     *          grid: {
     *              col: Number,
     *              row: Number,
     *              direction: String
     *          },
     *          waitComplete: Boolean,
     *       },
     *     })
     *
     *
     *     ```;
     *
     * @param {import('./type.js').TimeTweenProps} [data]
     */
    constructor(data) {
        this.#ease = easeTweenIsValidGetFunction(data?.ease);
        this.#duration = durationIsNumberOrFunctionIsValid(data?.duration);
        this.#relative = relativeIsValid(data?.relative, 'tween');
        this.#uniqueId = MobCore.getUniqueId();
        this.#isRunning = false;
        this.#runPromise = new MobRunPromise();
        this.#subscribers = new MobTweenSubscribers(
            'tween',
            getStaggerFromProps(data ?? {})
        );
        this.#values = [];
        this.#initialData = [];
        this.#externalValidations = [];
        this.#pauseStatus = false;
        this.#startTime = 0;
        this.#runId = 0;
        this.#timeElapsed = 0;
        this.#pauseTime = 0;
        this.#useStagger = true;
        this.#fpsInLoading = false;
        this.#defaultProps = {
            duration: this.#duration,
            ease: easeTweenIsValid(data?.ease),
            relative: this.#relative,
            reverse: false,
            immediate: false,
        };

        const props = data?.data;
        if (props) this.setData(props);
    }

    /**
     * @param {number} time
     * @param {number} runId
     * @returns {void}
     */
    #draw(time, runId) {
        this.#isRunning = true;

        if (this.#pauseStatus) {
            this.#pauseTime = time - this.#startTime - this.#timeElapsed;
        }

        this.#timeElapsed = time - this.#startTime - this.#pauseTime;

        if (Math.round(this.#timeElapsed) >= this.#duration) {
            this.#timeElapsed = this.#duration;
        }

        this.#values = tweenGetValueOnDraw({
            values: this.#values,
            timeElapsed: this.#timeElapsed,
            duration: this.#duration,
            ease: this.#ease,
        });

        const isSettled = Math.round(this.#timeElapsed) === this.#duration;

        // Prepare an obj to pass to the callback
        const callbackObject = getValueObj(this.#values, 'currentValue');

        if (!this.#pauseStatus)
            this.#subscribers.fire(callbackObject, this.#useStagger);

        if (isSettled) {
            this.#subscribers.fireComplete(
                callbackObject,
                this.#useStagger,
                () => this.#onSettled(runId)
            );

            return;
        }

        nextFrameTick((time) => {
            if (this.#isRunning && runId === this.#runId)
                this.#draw(time, runId);
        });
    }

    /**
     * End of the run.
     *
     * @param {number} runId
     * @returns {void}
     */
    #onSettled(runId) {
        /**
         * With stagger onComplete fires some frames later: if the tween was restarted or stopped meanwhile, the new run must not be touched.
         */
        if (runId !== this.#runId) return;

        /**
         * End of animation Set fromValue with ended value At the next call fromValue become the start value
         */
        for (const item of this.#values) {
            if (!item.shouldUpdate) {
                continue;
            }

            item.toValue = item.currentValue;
            item.fromValue = item.currentValue;
        }

        this.#runPromise.resolve();

        /**
         * With stagger onComplete fires some frames after the last draw: a pause in that window does not hold it. The run
         * is over, consider the pause ended.
         */
        this.#pauseTime = 0;
        this.#pauseStatus = false;

        this.#isRunning = false;
    }

    /**
     * @param {number} time Current global time
     * @param {number} runId
     * @returns {void}
     */
    #onRequestAnim(time, runId) {
        if (runId !== this.#runId) return;
        this.#startTime = time;
        this.#timeElapsed = 0;
        this.#draw(time, runId);
    }

    /**
     * @returns {Promise<void>}
     */
    async #startRaf() {
        /**
         * A start is already waiting for the fps ( e.g. stop and a new call in the same tick ): that start runs the
         * animation with the updated values and resolves the open Promise.
         */
        if (this.#fpsInLoading) return;

        if (!this.#subscribers.isStaggerReady()) {
            this.#fpsInLoading = true;
            await this.#subscribers.initializeStagger();
            this.#fpsInLoading = false;

            /**
             * While waiting for the fps the run was closed (stop, destroy, immediate) and no new call opened another
             * one: do not start.
             */
            if (!this.#runPromise.isOpen()) return;
        }

        /**
         * - Check if tween should run.
         * - External toll like async-timeline should use this method for avoid a tween that should be in pause run
         *   accidentally.
         */
        const runId = ++this.#runId;
        initRaf({
            validationFunction: this.#externalValidations,
            defaultRafInit: (time) => this.#onRequestAnim(time, runId),
        });
    }

    /**
     * Merge special props with default props
     *
     * @type {import('./type.js').TimeTweenMergeProps}
     */
    #mergeProps(props) {
        const newProps = { ...this.#defaultProps, ...props };
        const { ease, duration, relative } = newProps;
        this.#ease = easeTweenIsValidGetFunction(ease);
        this.#relative = relativeIsValid(relative, 'tween');
        this.#duration = durationIsNumberOrFunctionIsValid(duration);
        return newProps;
    }

    /**
     * New values of a call. Relative values become absolute before the merge (only the keys of the call).
     *
     * @param {import('../utils/tween-action/type.js').AllActionType[]} parsed
     * @param {Record<string, number | (() => number)>} raw
     * @param {boolean} isReverse
     * @returns {void}
     */
    #updateValues(parsed, raw, isReverse) {
        this.#values = mergeArrayTween(
            applyRelative(parsed, this.#values, this.#relative),
            this.#values
        );

        if (valueIsBooleanAndTrue(isReverse, 'reverse'))
            this.#values = setReverseValues(raw, this.#values);

        /**
         * Distance to cover.
         */
        this.#values = setToValProcessed(this.#values);
    }

    /**
     * @type {import('../../utils/type.js').DoAction<import('./type.js').TimeTweenAction>} obj To Values
     */
    #doAction(newObjectParsed, newObjectRaw, specialProps = {}) {
        const { reverse, immediate } = this.#mergeProps(specialProps);

        this.#updateValues(newObjectParsed, newObjectRaw, reverse);

        /**
         * Immediate arrival at the target: the active run ends and its Promise resolves (it is not an explicit stop).
         */
        if (valueIsBooleanAndTrue(immediate, 'immediate ')) {
            this.#interrupt({ updateValues: false });
            this.#values = setFromCurrentByTo(this.#values);
            this.#runPromise.resolve();
            return Promise.resolve();
        }

        /**
         * One Promise per run: the first call creates it. Calls made while the run is active (goTo, goFrom, goFromTo, set) restart the animation from the current value with the new options and return the same Promise, which resolves when the tween comes to rest and is rejected only by an explicit stop.
         */
        const promise = this.#runPromise.open();
        this.#startRaf();

        return promise;
    }

    /**
     * Stop the active run (frames, pause, frozen stagger) without touching the Promise: shared by stop() and by the restart of goTo/goFrom/goFromTo/set.
     *
     * @param {{ updateValues: boolean }} options
     * @returns {void}
     */
    #interrupt({ updateValues }) {
        this.#pauseTime = 0;
        this.#pauseStatus = false;
        if (updateValues) this.#values = setFromToByCurrent(this.#values);
        this.unFreezeStagger();
        this.#isRunning = false;
        this.#runId++;
    }

    /**
     * AsyncTimeline utils.
     *
     * - We perform a Promise.reject() of the tween. We are sure that the tween can start with a new promise to resolve.
     *   If in a Promise.race(), a tween continues because it is slower and risks not resolving its promise, we force
     *   manual cleanup. Importantly, this must not happen when the tween is paused—forcing the this.#isRunning
     *   parameter could interfere with the pause mechanism.
     *
     * @returns {void}
     */
    clearCurrentPromise() {
        if (this.#pauseStatus) {
            return;
        }

        this.#isRunning = false;
        this.#runId++;
        this.#runPromise.reject();
    }

    /**
     * @type {import('../../utils/type.js').TweenStop}
     */
    stop({ clearCache = true, updateValues = true } = {}) {
        this.#interrupt({ updateValues });

        /**
         * Clear stagger cache if needed.
         */
        if (clearCache) this.#subscribers.clean();

        // Explicit stop: the Promise of the active run is rejected.
        this.#runPromise.reject();
    }

    /**
     * @returns {void}
     */
    freezeStagger() {
        this.#subscribers.freeze();
    }

    /**
     * @returns {void}
     */
    unFreezeStagger() {
        this.#subscribers.unFreeze();
    }

    /**
     * @type {import('../../utils/type.js').TweenPause}
     */
    pause() {
        if (this.#pauseStatus) return;
        this.#pauseStatus = true;
        this.freezeStagger();
    }

    /**
     * @type {import('../../utils/type.js').TweenResume}
     */
    resume() {
        if (!this.#pauseStatus) return;
        this.#pauseStatus = false;
        this.unFreezeStagger();
    }

    /**
     * @type {import('../../utils/type.js').SetData}
     */
    setData(obj) {
        this.#initialData = createValues(obj).map((item) => ({
            ...item,
            shouldUpdate: false,
        }));
        this.#values = this.#initialData.map((item) => ({
            ...item,
            toValProcessed: item.toValue,
        }));
    }

    /**
     * @type {import('../../utils/type.js').TweenResetData}
     */
    resetData() {
        this.#values = mergeDeep(this.#values, this.#initialData);
    }

    /**
     * @type {import('../../utils/type.js').GoTo<import('./type.js').TimeTweenAction>} obj To Values
     */
    goTo(toObject, specialProps = {}) {
        /**
         * Time tween needs a clean restart from the current value (it is not 'reactive' like spring or lerp). The Promise of the active run is not closed: #doAction returns it.
         */
        this.#interrupt({ updateValues: true });

        /**
         * Enable stagger.
         */
        this.#useStagger = true;

        /**
         * Normalize data
         */
        const toObjectparsed = parseGoToObject(toObject);

        /**
         * Fire action
         */
        return this.#doAction(toObjectparsed, toObject, specialProps);
    }

    /**
     * @type {import('../../utils/type.js').GoFrom<import('./type.js').TimeTweenAction>} obj To Values
     */
    goFrom(htmlObject, specialProps = {}) {
        /**
         * Time tween needs a clean restart from the current value (it is not 'reactive' like spring or lerp). The Promise of the active run is not closed: #doAction returns it.
         */
        this.#interrupt({ updateValues: true });

        /**
         * Enable stagger.
         */
        this.#useStagger = true;

        /**
         * Normalize data
         */
        const htmlObjectParsed = parseGoFromObject(htmlObject);

        /**
         * Fire action
         */
        return this.#doAction(htmlObjectParsed, htmlObject, specialProps);
    }

    /**
     * @type {import('../../utils/type.js').GoFromTo<import('./type.js').TimeTweenAction>} obj To Values
     */
    goFromTo(htmlObject, toObject, specialProps = {}) {
        /**
         * Set does not need stagger.
         */
        this.#useStagger = true;

        /**
         * Check if keys from/to is equal.
         */
        if (!compareKeys(htmlObject, toObject)) {
            compareKeysWarning('tween goFromTo:', htmlObject, toObject);
            return this.#runPromise.get() ?? Promise.resolve();
        }

        /**
         * Time tween needs a clean restart from the current value (it is not 'reactive' like spring or lerp). The Promise of the active run is not closed: #doAction returns it.
         */
        this.#interrupt({ updateValues: true });

        /**
         * Normalize data
         */
        const objectParsed = parseGoFromToObject(htmlObject, toObject);

        /**
         * Fire action
         */
        return this.#doAction(objectParsed, htmlObject, specialProps);
    }

    /**
     * @type {import('../../utils/type.js').Set<import('./type.js').TimeTweenAction>} obj To Values
     */
    set(setObject, specialProps = {}) {
        /**
         * Time tween needs a clean restart from the current value (it is not 'reactive' like spring or lerp). The Promise of the active run is not closed: #doAction returns it.
         */
        this.#interrupt({ updateValues: true });

        /**
         * Set does not need stagger.
         */
        this.#useStagger = false;

        /**
         * Normalize data
         */
        const setObjectParsed = parseSetObject(setObject);

        /**
         * Immediate is very fast, 1 ms
         */
        const propsParsed = specialProps
            ? { ...specialProps, duration: 1 }
            : { duration: 1 };

        /**
         * Fire action
         */
        return this.#doAction(setObjectParsed, setObject, propsParsed);
    }

    /**
     * @type {import('../../utils/type.js').SetImmediate<import('./type.js').TimeTweenAction>} obj To Values
     */
    setImmediate(setObject, specialProps = {}) {
        /**
         * Secure check, stop tween if is running, TODO:should remove ? updateValues in below
         */
        this.stop({ clearCache: false, updateValues: false });

        /**
         * Immediate does not need stagger.
         */
        this.#useStagger = false;

        /**
         * Normalize data
         */
        const setObjectParsed = parseSetObject(setObject);

        /**
         * Immediate is very fast, 1 ms
         */
        const propsParsed = specialProps
            ? { ...specialProps, duration: 1 }
            : { duration: 1 };

        const { reverse } = this.#mergeProps(propsParsed);

        this.#updateValues(setObjectParsed, setObject, reverse);

        /**
         * Finally update current value.
         */
        this.#values = setFromCurrentByTo(this.#values);
        return;
    }

    /**
     * Get current values, If the single value is a function it returns the result of the function.
     *
     * @example
     *     ```javascript
     *
     *
     *     const { prop } = myTween.get();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetValue}
     */
    get() {
        return getValueObj(this.#values, 'currentValue');
    }

    /**
     * Get initial values, If the single value is a function it returns the result of the function.
     *
     * @example
     *     ```javascript
     *
     *
     *     const { prop } = myTween.getIntialData();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetValue}
     */
    getInitialData() {
        return getValueObj(this.#initialData, 'currentValue');
    }

    /**
     * Get from values, If the single value is a function it returns the result of the function.
     *
     * @example
     *     ```javascript
     *
     *
     *     const { prop } = myTween.getFrom();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetValue}
     */
    getFrom() {
        return getValueObj(this.#values, 'fromValue');
    }

    /**
     * Get to values, If the single value is a function it returns the result of the function.
     *
     * @example
     *     ```javascript
     *
     *
     *     const { prop } = myTween.getTo();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetValue}
     */
    getTo() {
        return getValueObj(this.#values, 'toValue');
    }

    /**
     * Get From values, if the single value is a function it returns the same function.
     *
     * @example
     *     ```javascript
     *
     *
     *     const { prop } = myTween.getFromNativeType();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetValueNative}
     */
    getFromNativeType() {
        return getValueObjFromNative(this.#values);
    }

    /**
     * Get To values, if the single value is a function it returns the same function.
     *
     * @example
     *     ```javascript
     *
     *
     *     const { prop } = myTween.getToNativeType();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetValueNative}
     */
    getToNativeType() {
        return getValueObjToNative(this.#values);
    }

    /**
     * Get tween type
     *
     * @example
     *     ```javascript
     *
     *
     *     const type = myTween.getType();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetType} tween Type
     */
    getType() {
        return 'TWEEN';
    }

    /**
     * Get unique Id
     *
     * @example
     *     ```javascript
     *
     *
     *     const type = myTween.getId();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetId}
     */
    getId() {
        return this.#uniqueId;
    }

    /**
     * Get `relative` set in the constructor. A `relative` passed to a single call is temporary and does not change it.
     *
     * @example
     *     ```javascript
     *
     *
     *     const isRelative = myTween.getRelative();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetRelative}
     */
    getRelative() {
        return this.#defaultProps.relative;
    }

    /**
     * Return active state.
     *
     * @returns {boolean}
     */
    isActive() {
        return this.#isRunning;
    }

    /**
     * Update ease with new preset
     *
     * @type {import('./type.js').TimeTweenUpdateEase}
     */
    updateEase(ease) {
        this.#ease = easeTweenIsValidGetFunction(ease);
        this.#defaultProps = mergeDeep(this.#defaultProps, {
            ease,
        });
    }

    /**
     * Callback that returns updated values ready to be usable, it is advisable to use it for single elements, although
     * it works well on a not too large number of elements (approximately 100-200 elements) for large staggers it is
     * advisable to use the subscribeCache method .
     *
     * @type {import('../../utils/type.js').TweenSubscribe}
     */
    subscribe(cb) {
        return this.#subscribers.subscribe(cb);
    }

    /**
     * Callback that returns updated values ready to be usable, specific to manage large staggers.
     *
     * @type {import('../../utils/type.js').TweenSubscribeCache}
     */
    subscribeCache(cb) {
        return this.#subscribers.subscribeCache(cb);
    }

    /**
     * Support callback to asyncTimeline. Callback to manage the departure of tweens in a timeline. If a delay is
     * applied to the tween and before the delay ends the timeline pauses the tween at the end of the delay will
     * automatically pause. Add callback to start in pause to stack
     *
     * @param {object} params
     * @param {() => boolean} params.validation
     * @param {() => void} params.callback
     * @returns {() => void}
     */
    validateInitialization({ validation, callback }) {
        const valuesUpdated = [
            ...this.#externalValidations,
            { validation, callback },
        ];

        this.#externalValidations = valuesUpdated;
        return () => (this.#externalValidations = []);
    }

    /**
     * Similar to subscribe this callback is launched when the data calculation stops (when the timeline ends or the
     * scroll trigger is inactive). Useful for applying a different style to an inactive element. A typical example is
     * to remove the teansform3D property:
     *
     * @type {import('../../utils/type.js').TweenOnComplete}
     */
    onComplete(cb) {
        return this.#subscribers.onComplete(cb);
    }

    /**
     * Destroy tween
     *
     * @returns {void}
     */
    destroy() {
        if (this.#runPromise.isOpen()) this.stop();
        this.#subscribers.destroy();
        this.#externalValidations = [];
        this.#values = [];
    }
}
