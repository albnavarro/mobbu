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
    relativeIsValid,
    springConfigIsValid,
    springConfigIsValidAndGetNew,
    springConfigPropIsValid,
    valueIsBooleanAndTrue,
} from '../utils/tween-action/tween-validation.js';
import { handleSetUp } from '../../setup.js';
import { MobCore } from '../../../mob-core/index.js';
import { createValues } from '../utils/tween-action/create-values.js';
import {
    getValueObj,
    getValueObjFromNative,
    getValueObjToNative,
} from '../utils/tween-action/get-values.js';
import { mergeArray } from '../utils/tween-action/merge-array.js';
import { springGetValuesOndraw } from './get-values-on-draw.js';
import { springPresetConfig } from './spring-config.js';

export default class MobSpring {
    /**
     * @type {boolean}
     */
    #relative;

    /**
     * @type {import('./type.js').SpringProps} This
     *
     *   Value lives from user call ( goTo etc..) until next call
     */
    #configProps;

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
     * @type {import('./type.js').SpringValues[] | []}
     */
    #values;

    /**
     * @type {import('./type.js').SpringInitialData[]}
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
     * @type {import('./type.js').SpringDefault}
     */
    #defaultProps;

    /**
     * Available methods:
     *
     * ```javascript
     * mySpring.set();
     * mySpring.goTo();
     * mySpring.goFrom();
     * mySpring.goFromTo();
     * mySpring.subscribe();
     * mySpring.subscribeCache();
     * mySpring.onComplete();
     * mySpring.updateConfigProp();
     * mySpring.updateConfig();
     * mySpring.getId();
     * mySpring.get();
     * mySpring.getTo();
     * mySpring.getFrom();
     * mySpring.getToNativeType();
     * mySpring.getFromNativeType();
     * ```
     *
     * @example
     *     ```javascript
     *     const mySpring = new HandleSpring({
     *       data: Object.<string, number>,
     *       config: String,
     *       configProps: {
     *          tension: Number,
     *          mass: Number,
     *          friction: Number,
     *          velocity: Number,
     *          precision: Number,
     *       },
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
     * @param {import('./type.js').SpringTweenProps} [data]
     */
    constructor(data) {
        this.#relative = relativeIsValid(data?.relative, 'spring');
        this.#configProps = springConfigIsValidAndGetNew(data?.config);
        this.updateConfigProp(data?.configProps ?? {});
        this.#uniqueId = MobCore.getUniqueId();
        this.#isRunning = false;
        this.#runPromise = new MobRunPromise();
        this.#subscribers = new MobTweenSubscribers(
            'spring',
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
            configProps: this.#configProps,
            relative: this.#relative,
            immediate: false,
        };

        /**
         * @private Set Initial store data if defined in constructor props If not use setData methods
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

        /**
         * Read at every frame: a call during the run (goTo, goFrom etc..) can change them.
         */
        const { tension, friction, mass, precision } = this.#configProps;

        this.#values = springGetValuesOndraw({
            values: this.#values,
            tension,
            friction,
            mass: Math.max(1, mass),
            precision,
            delta,
        });

        /**
         * Prepare an obj to pass to the callback
         */
        const callbackObject = getValueObj(this.#values, 'currentValue');

        if (!this.#pauseStatus)
            this.#subscribers.fire(callbackObject, this.#useStagger);

        /**
         * Check if all values is completed
         */
        const allSettled = this.#values.every((item) => item.settled === true);

        if (allSettled) {
            /**
             * Prepare an obj to pass to the callback with rounded value ( end user value)
             */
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
     * Merge special props with default props
     *
     * @type {import('./type.js').SpringMergeProps}
     */
    #mergeProps(props) {
        const springParams = handleSetUp.get('spring');

        /**
         * Step 1 Get new config props ( mass, friction etc... ) Get props from new config ( wobble etc.. ) or get each
         * default prop.
         *
         * @type {import('./type.js').SpringPresentConfigType}
         */
        const allPresetConfig = springParams.config;
        const configPreset = springConfigIsValid(props?.config)
            ? (allPresetConfig?.[props?.config ?? 'default'] ??
              springPresetConfig.default)
            : this.#defaultProps.configProps;

        /*
         * Step 2
         * Modify previous config ( newConfigPreset ) single value ( mass ... )
         * Merge single prop or {}
         */
        const configPropsToMerge = springConfigPropIsValid(props?.configProps);
        const configProps = {
            ...configPreset,
            ...configPropsToMerge,
        };

        /*
         * Current config for spring for current cycle.
         */
        const newProps = {
            reverse: props?.reverse ?? this.#defaultProps.reverse,
            relative: props?.relative ?? this.#defaultProps.relative,
            immediate: props?.immediate ?? this.#defaultProps.immediate,
            configProps,
        };

        const { relative } = newProps;

        /**
         * Current spring config used in current cycle. Current relative value used in current cycle.
         */
        this.#configProps = configProps;
        this.#relative = relative;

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
     * @type {import('../../utils/type.js').DoAction<import('./type.js').SpringActions>} obj To Values
     */
    #doAction(newObjectParsed, newObjectRaw, specialProps = {}) {
        /**
         * With stagger onComplete fires some frames after the last draw: the run is still open but its frames are over.
         */
        const isWaitingComplete =
            this.#isRunning && this.#values.every((item) => item.settled);

        const { reverse, immediate } = this.#mergeProps(specialProps);

        this.#updateValues(newObjectParsed, newObjectRaw, reverse);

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

        /**
         * Initial velocity, only at the start: during the run each item keeps its own velocity from frame to frame.
         */
        for (const item of this.#values) {
            item.velocity = Math.trunc(this.#configProps.velocity);
        }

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
     * @example
     *     ```javascript
     *
     *
     *     mySpring.setData({ val: 100 });
     *     ```;
     *
     * @type {import('../../utils/type.js').SetData} obj Initial data structure
     */
    setData(obj) {
        this.#values = createValues(obj).map((item) => ({
            ...item,
            velocity: this.#configProps.velocity,
        }));
        this.#initialData = createValues(obj);
    }

    /**
     * @type {import('../../utils/type.js').TweenResetData}
     */
    resetData() {
        this.#values = mergeDeep(this.#values, this.#initialData);
    }

    /**
     * @type {import('../../utils/type.js').GoTo<import('./type.js').SpringActions>} obj To Values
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
        const toObjectParsed = parseGoToObject(toObject);

        /**
         * Fire action
         */
        return this.#doAction(toObjectParsed, toObject, specialProps);
    }

    /**
     * @type {import('../../utils/type.js').GoFrom<import('./type.js').SpringActions>} obj To Values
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
     * @type {import('../../utils/type.js').GoFromTo<import('./type.js').SpringActions>} obj To Values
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
            compareKeysWarning('spring goFromTo:', htmlObject, toObject);
            return Promise.resolve();
        }

        /**
         * Normalize data
         */
        const objectParsed = parseGoFromToObject(htmlObject, toObject);
        return this.#doAction(objectParsed, htmlObject, specialProps);
    }

    /**
     * @type {import('../../utils/type.js').Set<import('./type.js').SpringActions>} obj To Values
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
     * @type {import('../../utils/type.js').SetImmediate<import('./type.js').SpringActions>} obj To Values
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
     *     const { prop } = mySpring.get();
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
     *     const { prop } = mySpring.getIntialData();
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
     *     const { prop } = mySpring.getFrom();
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
     *     const { prop } = mySpring.getTo();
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
     *     const { prop } = mySpring.getFromNativeType();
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
     *     const { prop } = mySpring.getToNativeType();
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
     *     const type = mySpring.getType();
     *     ```;
     *
     * @type {import('../../utils/type.js').TweenGetType} tween Type
     */
    getType() {
        return 'SPRING';
    }

    /**
     * Get unique Id
     *
     * @example
     *     ```javascript
     *
     *
     *     const type = mySpring.getId();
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
     *     const isRelative = mySpring.getRelative();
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
     * Update config object, every || some properties The change will be persistent
     *
     * @example
     *     ```javascript
     *      mySpring.updateConfigProp({
     *          mass: 2,
     *          friction: 5
     *      })
     *
     *
     *      ```;
     *
     * @type {import('./type.js').SpringUdateConfigProp}
     */
    updateConfigProp(configProps = {}) {
        const configToMerge = springConfigPropIsValid(configProps);
        this.#configProps = { ...this.#configProps, ...configToMerge };

        this.#defaultProps = mergeDeep(this.#defaultProps, {
            configProps: configToMerge,
        });
    }

    /**
     * UpdateConfig - Update config object with new preset
     *
     * @type {import('./type.js').SpringUdateConfig}
     */
    updateConfig(config) {
        this.#configProps = springConfigIsValidAndGetNew(config);
        this.#defaultProps = mergeDeep(this.#defaultProps, {
            configProps: this.#configProps,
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
