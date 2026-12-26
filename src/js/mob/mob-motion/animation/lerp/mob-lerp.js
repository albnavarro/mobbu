import { compareKeys } from '../utils/animation-utils.js';
import {
    setFromByCurrent,
    setFromCurrentByTo,
    setFromToByCurrent,
    setReverseValues,
    applyRelative,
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
    lerpPrecisionIsValid,
    lerpVelocityIsValid,
    relativeIsValid,
    valueIsBooleanAndTrue,
} from '../utils/tween-action/tween-validation.js';
import { MobCore } from '../../../mob-core/index.js';
import { createValues } from '../utils/tween-action/create-values.js';
import {
    getValueObj,
    getValueObjFromNative,
    getValueObjToNative,
} from '../utils/tween-action/get-values.js';
import { mergeArray } from '../utils/tween-action/merge-array.js';
import { lerpGetValuesOnDraw } from './get-values-on-draw.js';

export default class MobLerp {
    /**
     * @type {boolean}
     */
    #relative;

    /**
     * @type {number}
     */
    #velocity;

    /**
     * @type {number}
     */
    #precision;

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
     * @type {import('./type.js').LerpValues[] | []}
     */
    #values;

    /**
     * @type {import('./type.js').LerpInitialData[]}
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
     * @type {boolean}
     */
    #useStagger;

    /**
     * @type {boolean}
     */
    #fpsInLoading;

    /**
     * Id of the current run. Every start (#startRaf, resume) and every interruption increments it: frame chains and
     * onComplete of a previous run stop by themselves, also when they are still waiting for the first frame.
     *
     * @type {number}
     */
    #runId;

    /**
     * This value is the base value merged with new value in custom prop passed form user in goTo etc..
     *
     * @type {import('./type.js').LerpDefault}
     */
    #defaultProps;

    /**
     * Available methods:
     *
     * ```javascript
     * myLerp.set();
     * myLerp.goTo();
     * myLerp.goFrom();
     * myLerp.goFromTo();
     * myLerp.subscribe();
     * myLerp.subscribeCache();
     * myLerp.onComplete();
     * myLerp.updateVelocity();
     * myLerp.updatePrecision();
     * myLerp.getId();
     * myLerp.get();
     * myLerp.getTo();
     * myLerp.getFrom();
     * myLerp.getToNativeType();
     * myLerp.getFromNativeType();
     * ```
     *
     * @example
     *     ```javascript
     *     const myLerp = new MobLerp({
     *       data: Object.<string, number>,
     *       precision: Number,
     *       velocity: Number,
     *       relative: Boolean
     *       stagger:{
     *          each: Number,
     *          from: Number|String|{x:number,y:number},
     *          grid: {
     *              col: Number,
     *              row: Number,
     *              direction: String,
     *          },
     *          waitComplete: Boolean,
     *       },
     *     })
     *
     *
     *     ```;
     *
     * @param {import('./type.js').LerpTweenProps} [data]
     */
    constructor(data) {
        this.#relative = relativeIsValid(data?.relative, 'lerp');
        this.#velocity = lerpVelocityIsValid(data?.velocity);
        this.#precision = lerpPrecisionIsValid(data?.precision);
        this.#uniqueId = MobCore.getUniqueId();
        this.#isRunning = false;
        this.#runPromise = new MobRunPromise();
        this.#subscribers = new MobTweenSubscribers(
            'lerp',
            getStaggerFromProps(data ?? {})
        );
        this.#values = [];
        this.#initialData = [];
        this.#externalValidations = [];
        this.#pauseStatus = false;
        this.#useStagger = true;
        this.#fpsInLoading = false;
        this.#runId = 0;
        this.#defaultProps = {
            reverse: false,
            velocity: this.#velocity,
            precision: this.#precision,
            relative: this.#relative,
            immediate: false,
        };

        /**
         * Set initial store data if defined in constructor props If not use setData methods
         */
        const props = data?.data;
        if (props) this.setData(props);
    }

    /**
     * @param {number} _time
     * @param {number} delta Duration of the current frame in ms
     * @param {number} runId
     * @returns {void}
     */
    #draw(_time, delta, runId) {
        this.#isRunning = true;

        // Update values.
        this.#values = lerpGetValuesOnDraw({
            values: this.#values,
            delta,
            velocity: this.#velocity,
            precision: this.#precision,
        });

        // Prepare an obj to pass to the callback.
        const callbackObject = getValueObj(this.#values, 'currentValue');

        if (!this.#pauseStatus)
            this.#subscribers.fire(callbackObject, this.#useStagger);

        // Check if all values is completed.
        const allSettled = this.#values.every((item) => item.settled === true);

        if (allSettled) {
            // Prepare an obj to pass to the callback with rounded value ( end user value)
            const cbObjectSettled = getValueObj(this.#values, 'toValue');

            this.#subscribers.fireComplete(
                cbObjectSettled,
                this.#useStagger,
                () => this.#onSettled(runId)
            );

            return;
        }

        nextFrameTick((time, delta) => {
            if (this.#isRunning && runId === this.#runId)
                this.#draw(time, delta, runId);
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
         * With stagger onComplete fires some frames later: if the run was stopped or resumed meanwhile, the new run must
         * not be touched.
         */
        if (runId !== this.#runId) return;

        /**
         * End of animation Set fromValue with ended value At the next call fromValue become the start value
         */
        for (const item of this.#values) {
            item.fromValue = item.toValue;
        }

        this.#runPromise.resolve();

        /**
         * With stagger onComplete fires some frames after the last draw: a pause in that window does not hold it. The run
         * is over, consider the pause ended.
         */
        this.#pauseStatus = false;

        this.#isRunning = false;
    }

    /**
     * @param {number} time Current global time
     * @param {number} delta Duration of the current frame in ms
     * @param {number} runId
     * @returns {void}
     */
    #onRequestAnim(time, delta, runId) {
        /**
         * Paused before the first frame: resume() starts the run.
         */
        if (runId !== this.#runId || this.#pauseStatus) return;

        this.#draw(time, delta, runId);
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
            defaultRafInit: (time, delta) =>
                this.#onRequestAnim(time, delta, runId),
        });
    }

    /**
     * @type {import('./type.js').LerpMergeProps}
     */
    #mergeProps(props) {
        const newProps = { ...this.#defaultProps, ...props };
        const { velocity, precision, relative } = newProps;
        this.#relative = relativeIsValid(relative, 'lerp');
        this.#velocity = lerpVelocityIsValid(velocity);
        this.#precision = lerpPrecisionIsValid(precision);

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
        this.#values = mergeArray(
            applyRelative(parsed, this.#values, this.#relative),
            this.#values
        );

        if (valueIsBooleanAndTrue(isReverse, 'reverse'))
            this.#values = setReverseValues(raw, this.#values);
    }

    /**
     * @type {import('../../utils/type.js').DoAction<import('./type.js').LerpActions>} obj To Values
     */
    #doAction(newObjectparsed, newObjectRaw, specialProps = {}) {
        /**
         * With stagger onComplete fires some frames after the last draw: the run is still open but its frames are over.
         */
        const isWaitingComplete =
            this.#isRunning && this.#values.every((item) => item.settled);

        const { reverse, immediate } = this.#mergeProps(specialProps ?? {});

        this.#updateValues(newObjectparsed, newObjectRaw, reverse);

        /**
         * Immediate arrival at the target: the active run ends and its Promise resolves (it is not an explicit stop).
         */
        if (valueIsBooleanAndTrue(immediate, 'immediate ')) {
            this.#runPromise.resolve();
            if (this.#isRunning) this.stop({ updateValues: false });
            this.#runId++;
            this.#values = setFromCurrentByTo(this.#values);
            return Promise.resolve();
        }

        /**
         * Start the frames on the first call of a run, or when they are over but the run is still open: the pending
         * onComplete belongs to the previous runId.
         */
        const shouldStart = !this.#runPromise.isOpen() || isWaitingComplete;

        /**
         * One Promise per run: calls made while the run is active update the target and return the same Promise, which resolves on arrival and is rejected only by an explicit stop.
         */
        const promise = this.#runPromise.open();
        if (shouldStart) this.#startRaf();

        return promise;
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
        if (this.#pauseStatus) this.#pauseStatus = false;
        if (updateValues) this.#values = setFromToByCurrent(this.#values);

        this.unFreezeStagger();

        /**
         * Clear stagger cache if needed.
         */
        if (clearCache) this.#subscribers.clean();

        // Explicit stop: the Promise of the active run is rejected.
        this.#runPromise.reject();

        this.#isRunning = false;
        this.#runId++;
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
        this.#isRunning = false;
        this.#values = setFromByCurrent(this.#values);
        this.freezeStagger();
    }

    /**
     * @type {import('../../utils/type.js').TweenResume}
     */
    resume() {
        if (!this.#pauseStatus) return;
        this.#pauseStatus = false;
        this.unFreezeStagger();

        /**
         * Nothing to restart. If the start is still waiting for the fps, it will run the animation by itself.
         */
        if (this.#isRunning || !this.#runPromise.isOpen() || this.#fpsInLoading)
            return;

        const runId = ++this.#runId;
        nextFrameTick((time, delta) => this.#onRequestAnim(time, delta, runId));
    }

    /**
     * Set initial data structure, the method is call by data prop in constructor. In case of need it can be called
     * after creating the instance
     *
     * @type {import('../../utils/type.js').SetData}
     */
    setData(obj) {
        this.#values = createValues(obj);
        this.#initialData = createValues(obj);
    }

    /**
     * @type {import('../../utils/type.js').TweenResetData}
     */
    resetData() {
        this.#values = mergeDeep(this.#values, this.#initialData);
    }

    /**
     * @type {import('../../utils/type.js').GoTo<import('./type.js').LerpActions>} obj To Values
     */
    goTo(toObject, specialProps = {}) {
        /**
         * Skip if is in pause
         */
        if (this.#pauseStatus)
            return Promise.reject(MobCore.ANIMATION_STOP_REJECT);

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
     * @type {import('../../utils/type.js').GoFrom<import('./type.js').LerpActions>} obj To Values
     */
    goFrom(htmlObject, specialProps = {}) {
        /**
         * Skip if is in pause
         */
        if (this.#pauseStatus)
            return Promise.reject(MobCore.ANIMATION_STOP_REJECT);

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
     * @type {import('../../utils/type.js').GoFromTo<import('./type.js').LerpActions>} obj To Values
     */
    goFromTo(htmlObject, toObject, specialProps = {}) {
        /**
         * Skip if is in pause
         */
        if (this.#pauseStatus)
            return Promise.reject(MobCore.ANIMATION_STOP_REJECT);

        /**
         * Set does not need stagger.
         */
        this.#useStagger = true;

        /**
         * Check if keys from/to is equal.
         */
        if (!compareKeys(htmlObject, toObject)) {
            compareKeysWarning('lerp goFromTo:', htmlObject, toObject);
            return Promise.resolve();
        }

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
     * @type {import('../../utils/type.js').Set<import('./type.js').LerpActions>} obj To Values
     */
    set(setObject, specialProps = {}) {
        /**
         * Skip if is in pause
         */
        if (this.#pauseStatus)
            return Promise.reject(MobCore.ANIMATION_STOP_REJECT);

        /**
         * Set does not need stagger.
         */
        this.#useStagger = false;

        /**
         * Normalize data
         */
        const setObjectParsed = parseSetObject(setObject);

        /**
         * Fire action
         */
        return this.#doAction(setObjectParsed, setObject, specialProps);
    }

    /**
     * @type {import('../../utils/type.js').SetImmediate<import('./type.js').LerpActions>} obj To Values
     */
    setImmediate(setObject, specialProps = {}) {
        /**
         * Skip if is in pause
         */
        if (this.#pauseStatus) return;

        /**
         * Close the active run, also when it is still waiting for the first frame.
         */
        if (this.#runPromise.isOpen())
            this.stop({ clearCache: false, updateValues: false });

        /**
         * Immediate does not need stagger.
         */
        this.#useStagger = false;

        /**
         * Normalize data
         */
        const setObjectParsed = parseSetObject(setObject);

        const { reverse } = this.#mergeProps(specialProps ?? {});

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
     *     const { prop } = myLerp.get();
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
     *     const { prop } = myLerp.getIntialData();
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
     *     const { prop } = myLerp.getFrom();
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
     *     const { prop } = myLerp.getTo();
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
     *     const { prop } = myLerp.getFromNativeType();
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
     *     const { prop } = myLerp.getToNativeType();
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
     *     const type = myLerp.getType();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetType} tween Type
     */
    getType() {
        return 'LERP';
    }

    /**
     * Get unique Id
     *
     * @example
     *     ```javascript
     *
     *
     *     const type = myLerp.getId();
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
     *     const isRelative = myLerp.getRelative();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetRelative}
     */
    getRelative() {
        return this.#defaultProps.relative;
    }

    /**
     * Return active state: true while moving and while paused with a run still pending (as time tween and
     * timelines). `#isRunning` is false in pause because `resume()` uses it to restart the frames.
     *
     * @returns {boolean}
     */
    isActive() {
        return (
            this.#isRunning || (this.#pauseStatus && this.#runPromise.isOpen())
        );
    }

    /**
     * Update velocity value. `default value is 0.06`,the closer the value is to 1, the faster the transition will be.
     * The change will be persistent
     *
     * @example
     *     ```javascript
     *     myLerp.updateVelocity(0.1)
     *
     *
     *     ```;
     *
     * @type {import('./type.js').LerpUpdateVelocity}
     */
    updateVelocity(velocity) {
        this.#velocity = lerpVelocityIsValid(velocity);
        this.#defaultProps = mergeDeep(this.#defaultProps, {
            velocity: this.#velocity,
        });
    }

    /**
     * Update precision value. When the calculated value is less than this number, the transition will be considered
     * completed, the smaller the value, the greater the precision of the calculation, the `default value is 0.01`. The
     * change will be persistent
     *
     * @example
     *     ```javascript
     *     myLerp.updatePrecision(0.5)
     *
     *
     *     ```;
     *
     * @type {import('./type.js').LerpUpdatePrecision}
     */
    updatePrecision(precision) {
        this.#precision = lerpPrecisionIsValid(precision);
        this.#defaultProps = mergeDeep(this.#defaultProps, {
            precision: this.#precision,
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
     */
    destroy() {
        if (this.#runPromise.isOpen()) this.stop();
        this.#subscribers.destroy();
        this.#externalValidations = [];
        this.#values = [];
    }
}
