import { MobCore } from '../../../mob-core/index.js';
import { NOOP } from '../../utils/functions-utils.js';
import { directionConstant } from '../utils/timeline/timeline-constant.js';
import {
    addAsyncFunctionIsValid,
    asyncTimelineDelayIsValid,
    asyncTimelineTweenIsValid,
    functionIsValidAndReturnDefault,
    playLabelIsValid,
    repeatIsValid,
    timelineSetTweenArrayIsValid,
    timelineSetTweenLabelIsValid,
    valueIsBooleanAndReturnDefault,
    valueStringIsValid,
} from '../utils/tween-action/tween-validation.js';
import {
    asyncTimelineMethodsInsideGroupWarning,
    relativePropInsideTimelineWarning,
    relativeTweenInsideTimelineWarning,
    timelineReverseGoFromWarning,
    timelineSetTweenFailWarning,
    timelineSetTweenLabelNotFoundWarning,
    timelineSuspendWarning,
} from '../utils/warning.js';
import { reduceTweenUntilIndex } from './reduce-tween-until-index.js';
import { revertTweenList } from './revert-tween-list.js';
import { settlePrevValueTo } from './settle-prev-value-to.js';

/**
 * Default data of a step.
 *
 * @type {import('./type.js').AsyncTimelineRowData}
 */
const DEFAULT_STEP = {
    tween: undefined,
    callback: NOOP,
    action: '',
    valuesFrom: {},
    valuesTo: {},
    prevValueTo: {},
    prevValueSettled: false,
    tweenProps: {},
    groupProps: {},
    labelProps: {},
};

/**
 * @type {import('./type.js').AsyncTimelineStatus}
 */
const STOPPED = {
    isStopped: true,
    isInPause: false,
    isInSuspension: false,
    isStepOnHold: false,
};

/**
 * @type {import('./type.js').AsyncTimelineStatus}
 */
const PLAYING = { ...STOPPED, isStopped: false };

/**
 * No label to reach: every row is visible.
 *
 * @type {import('./type.js').AsyncTimelineLabelState}
 */
const NO_LABEL = {
    active: false,
    index: -1,
    isReverse: false,
    callback: undefined,
};

/**
 * How a play works:
 *
 * 1. Start: play*() waits for the fps, stops the current play and opens a new session ( #startSession ).
 * 2. Walk ( #walkTimeline ): all the steps run once in immediate mode, to know the value of each tween before each step.
 *    It is needed to go backward. Only play() in freeMode skips it.
 * 3. Run: #run starts the steps of a row and waits for them, #goToNextStep chooses what comes next.
 *
 * Backward the list of the steps is reversed ( #revertTween ), so the current index always goes up.
 */
export default class MobAsyncTimeline {
    /**
     * Options of the constructor, they never change.
     *
     * @type {import('./type.js').AsyncTimelineOptions}
     */
    #options;

    /**
     * Steps of the timeline. The steps of a group share the same row and start together, any other step has its own row.
     *
     * @type {import('./type.js').AsyncTimelineTweenItem[][]}
     */
    #tweenList;

    /**
     * True if #tweenList is reversed.
     *
     * @type {boolean}
     */
    #isReverse;

    /**
     * True if the steps added by the timeline itself are already in #tweenList ( see #prepareTweenList ).
     *
     * @type {boolean}
     */
    #isTweenListCompleted;

    /**
     * Group open during the definition of the steps, from createGroup() to closeGroup().
     *
     * @type {import('./type.js').AsyncTimelineGroup | undefined}
     */
    #openGroup;

    /**
     * All the tweens used by the steps.
     *
     * @type {import('./type.js').AsyncTimelineTweenStore[]}
     */
    #tweenStore;

    /**
     * Tweens moved by the steps in progress.
     *
     * @type {import('./type.js').AsyncTimelineCurrentTween[]}
     */
    #currentTween;

    /**
     * Id of the next item of #currentTween: the same tween can be there more than once.
     *
     * @type {number}
     */
    #activeTweenCounter;

    /**
     * Last step that used each tween ( see #isOverrun ).
     *
     * @type {WeakMap<object, import('./type.js').AsyncTimelineRunningStep>}
     */
    #lastStepOfTween;

    /**
     * A copy of STOPPED or PLAYING. pause() and suspend() turn on their own flag.
     *
     * @type {import('./type.js').AsyncTimelineStatus}
     */
    #status;

    /**
     * Starting phase: from the call of play() / playReverse() / etc... to the first visible step.
     *
     * In this phase the timeline waits for the fps, walks the steps in immediate mode and sets the tweens to the start
     * position. A pause() does not interrupt this work: it is stored here and the first step waits for resume().
     *
     * Undefined when the timeline is not starting. Each play opens its own, stop() closes it.
     *
     * @type {import('./type.js').AsyncTimelineStartingPhase | undefined}
     */
    #startingPhase;

    /**
     * Each play has its own session: what is left of a previous play ( steps, delays ) stops when it finds a different
     * one ( see #isSessionActive ).
     *
     * @type {number}
     */
    #sessionId;

    /**
     * Promise of the current play.
     *
     * @type {import('./type.js').AsyncTimelinePromise | undefined}
     */
    #currentPromise;

    /**
     * Row in progress.
     *
     * @type {number}
     */
    #currentIndex;

    /**
     * Loop in progress, from 1. The walk is loop 0.
     *
     * @type {number}
     */
    #loopCounter;

    /**
     * Change direction when the current row ends ( reverseNext() ).
     *
     * @type {boolean}
     */
    #isReverseNext;

    /**
     * Change direction when the current loop ends, like yoyo but only once ( playReverse() ).
     *
     * @type {boolean}
     */
    #forceYoyo;

    /**
     * When active, the rows before `index` run in immediate mode. At the end `callback` is fired, or the timeline goes
     * on from there ( backward with `isReverse` ).
     *
     * @type {import('./type.js').AsyncTimelineLabelState}
     */
    #useLabel;

    /**
     * Callbacks of onLoopEnd().
     *
     * @type {{ cb: (arg0: import('../utils/timeline/type.js').DirectionTypeObjectLoop) => void }[]}
     */
    #callbackLoop;

    /**
     * Callbacks of onComplete().
     *
     * @type {{ cb: () => void }[]}
     */
    #callbackComplete;

    /**
     * Available methods:
     *
     * ```javascript
     * `Methods to create timeline`;
     * myTimeline.set();
     * myTimeline.goTo();
     * myTimeline.goFrom();
     * myTimeline.goFromTo();
     * myTimeline.add();
     * myTimeline.addAsync();
     * myTimeline.createGroup();
     * myTimeline.closeGroup();
     * myTimeline.suspend();
     * myTimeline.label();
     * `Methods to control timeline`;
     * myTimeline.play();
     * myTimeline.playFrom();
     * myTimeline.playFromReverse();
     * myTimeline.playReverse();
     * myTimeline.reverseNext();
     * myTimeline.stop();
     * myTimeline.pause();
     * myTimeline.resume();
     * myTimeline.isActive();
     * myTimeline.isPaused();
     * myTimeline.isSuspended();
     * myTimeline.getDirection();
     * myTimeline.setTween();
     * myTimeline.get();
     * myTimeline.onLoopEnd();
     * myTimeline.onComplete();
     * myTimeline.destroy();
     * ```
     *
     * @example
     *     ```javascript
     *     const myTimeline = new MobAsyncTimeline({
     *       yoyo: [ boolean ],
     *       repeat: [ number ],
     *       freeMode: [ boolean ],
     *       autoSet: [ boolean ],
     *       inheritProps: [ boolean ],
     *       forceFromTo: [ boolean ],
     *     })
     *
     *
     *     ```;
     *
     * @param {import('./type.js').AsyncTimeline} data
     */
    constructor(data) {
        const repeat = repeatIsValid(data?.repeat);
        const yoyo = valueIsBooleanAndReturnDefault(
            data?.yoyo,
            'asyncTimeline: yoyo',
            false
        );
        const freeMode = valueIsBooleanAndReturnDefault(
            data?.freeMode,
            'asyncTimeline: freeMode',
            false
        );
        const autoSet = valueIsBooleanAndReturnDefault(
            data?.autoSet,
            'asyncTimeline: autoSet',
            true
        );
        const forceFromTo = valueIsBooleanAndReturnDefault(
            data?.forceFromTo,
            'asyncTimeline: forceFromTo',
            false
        );

        /**
         * `forceFromTo` uses the inherited values, so it enables `inheritProps` too.
         */
        const inheritProps =
            forceFromTo ||
            valueIsBooleanAndReturnDefault(
                data?.inheritProps,
                'asyncTimeline: inheritProps',
                true
            );

        this.#options = {
            repeat,
            yoyo,
            freeMode,
            autoSet,
            forceFromTo,
            inheritProps,
        };
        this.#tweenList = [];
        this.#isReverse = false;
        this.#isTweenListCompleted = false;
        this.#openGroup = undefined;
        this.#tweenStore = [];
        this.#currentTween = [];
        this.#activeTweenCounter = 0;
        this.#lastStepOfTween = new WeakMap();
        this.#status = { ...STOPPED };
        this.#startingPhase = undefined;
        this.#sessionId = 0;
        this.#currentPromise = undefined;
        this.#currentIndex = 0;
        this.#loopCounter = 1;
        this.#isReverseNext = false;
        this.#forceYoyo = false;
        this.#useLabel = NO_LABEL;
        this.#callbackLoop = [];
        this.#callbackComplete = [];
    }

    /**
     * Back to the initial state. The direction of the list is up to #resetTweens.
     *
     * @type {() => void}
     */
    #transitionToStopped() {
        this.#status = { ...STOPPED };
        this.#currentIndex = 0;
        this.#loopCounter = 1;
        this.#isReverseNext = false;
        this.#forceYoyo = false;
        this.#useLabel = NO_LABEL;
    }

    /**
     * New session: what is left of the previous one stops.
     *
     * @type {() => void}
     */
    #transitionToPlaying() {
        this.#status = { ...PLAYING };
        this.#sessionId++;
    }

    /**
     * True if the session started with `sessionId` is still running: no stop() and no new play since.
     *
     * @param {number} sessionId
     * @returns {boolean}
     */
    #isSessionActive(sessionId) {
        return !this.#status.isStopped && sessionId === this.#sessionId;
    }

    /**
     * True if the current row runs in immediate mode ( see #useLabel ).
     *
     * @returns {boolean}
     */
    #isImmediateStep() {
        const { active, index } = this.#useLabel;
        return active && this.#currentIndex < index;
    }

    /**
     * First visible step: the starting phase is over, a pause() called meanwhile becomes a normal pause.
     *
     * @type {() => void}
     */
    #closeStartingPhase() {
        if (!this.#startingPhase) return;

        const { isPaused, previousSessionId } = this.#startingPhase;
        const isPreviousPlay = previousSessionId === this.#sessionId;
        if (isPreviousPlay || this.#isImmediateStep()) return;

        if (isPaused) this.#status.isInPause = true;
        this.#startingPhase = undefined;
    }

    /**
     * Run the current row: start its steps, wait for them, then go on.
     *
     * @type {() => Promise<void>}
     */
    async #run() {
        this.#closeStartingPhase();

        /**
         * No step starts in pause, resume() runs it. The previous step can end in pause: an addAsync resolved by the
         * user, the last frames of a stagger.
         */
        if (this.#status.isInPause) {
            this.#status.isStepOnHold = true;
            return;
        }

        /**
         * The row is missing if the timeline was destroyed.
         */
        const row = this.#tweenList[this.#currentIndex];
        if (!row) return;

        const sessionId = this.#sessionId;
        this.#tweenList[this.#currentIndex] = settlePrevValueTo(row);

        const steps = row.map(({ data }) => this.#startStep(data));
        const shouldWaitAll = row.some(({ data }) => {
            return data.groupProps?.waitComplete;
        });

        try {
            await (shouldWaitAll ? Promise.all(steps) : Promise.race(steps));

            if (
                this.#status.isInSuspension ||
                !this.#isSessionActive(sessionId)
            )
                return;

            this.#goToNextStep();
        } catch (error) {
            if (error) console.log(error);
        }
    }

    /**
     * The current row is over, choose what comes next.
     *
     * @type {() => void}
     */
    #goToNextStep() {
        const { active, index, isReverse, callback } = this.#useLabel;
        const isLabelReached = active && this.#currentIndex === index - 1;

        /**
         * End of the walk of play() / playFrom() / playFromReverse(): the callback starts the visible run.
         */
        if (isLabelReached && callback) {
            this.#useLabel = NO_LABEL;
            this.#loopCounter++;
            callback();
            return;
        }

        /**
         * Label of playFromReverse(): go backward from here.
         */
        if (isLabelReached && isReverse) this.reverseNext();

        /**
         * Same row, seen from the reversed list: it runs again, backward.
         */
        if (this.#isReverseNext) {
            this.#isReverseNext = false;
            this.#currentIndex =
                this.#tweenList.length - this.#currentIndex - 1;
            this.#useLabel = NO_LABEL;
            this.#revertTween();
            this.#run();
            return;
        }

        if (this.#currentIndex < this.#tweenList.length - 1) {
            this.#currentIndex++;
            this.#run();
            return;
        }

        const { repeat, freeMode } = this.#options;

        if (repeat !== -1 && this.#loopCounter >= repeat) {
            this.#onTimelineEnd();
            return;
        }

        /**
         * End of the walk of playReverse().
         */
        if (active && !freeMode && index === this.#tweenList.length) {
            this.#setTweenToEndAndRepeat();
            return;
        }

        this.#onRepeat();
    }

    /**
     * Start a new loop.
     *
     * @type {() => void}
     */
    #onRepeat() {
        const sessionId = this.#sessionId;

        if (this.#loopCounter > 0) {
            const direction = this.getDirection();

            for (const { cb } of this.#callbackLoop)
                cb({ direction, loop: this.#loopCounter });
        }

        /**
         * A callback stopped the timeline, or started a new play: there is nothing to repeat.
         */
        if (!this.#isSessionActive(sessionId)) return;

        this.#loopCounter++;
        this.#currentIndex = 0;
        this.#useLabel = NO_LABEL;
        if (this.#options.yoyo || this.#forceYoyo) this.#revertTween();
        this.#forceYoyo = false;
        this.#run();
    }

    /**
     * End of timeline: fire the onComplete callback, stop the timeline and resolve the promise of play().
     *
     * @type {() => void}
     */
    #onTimelineEnd() {
        /**
         * Promise of the play that is ending now, a callback can start a new one.
         */
        const promise = this.#currentPromise;

        for (const { cb } of this.#callbackComplete) cb();
        this.#transitionToStopped();

        /**
         * The last step can end when the loop is idle ( addAsync ): useFrame starts it, useNextFrame alone does not.
         */
        MobCore.useFrame(() => {
            MobCore.useNextTick(() => promise?.resolve({ resolve: true }));
        });
    }

    /**
     * Start a step of the current row. The promise is settled when the step ends.
     *
     * @param {import('./type.js').AsyncTimelineRowData} data
     * @returns {Promise<any>}
     */
    #startStep(data) {
        return new Promise((resolve, reject) => {
            const step = {
                ...data,
                index: this.#currentIndex,
                isImmediate: this.#isImmediateStep(),
                isReverse: this.#isReverse,
                sessionId: this.#sessionId,
                resolve,
                reject,
            };

            if (step.tween) this.#lastStepOfTween.set(step.tween, step);

            if (step.tweenProps.delay && !step.isImmediate) {
                this.#waitDelay(step);
                return;
            }

            this.#runStep(step);
        });
    }

    /**
     * Wait for the delay of a step. The time spent in pause does not count.
     *
     * @param {import('./type.js').AsyncTimelineRunningStep} step
     */
    #waitDelay(step) {
        const delay = step.tweenProps.delay ?? 0;
        const start = MobCore.getTime();
        let lastFrameTime = start;
        let timeInPause = 0;

        const checkDelay = () => {
            const { isStopped, isInPause } = this.#status;
            const current = MobCore.getTime();
            if (isInPause) timeInPause += current - lastFrameTime;
            lastFrameTime = current;

            /**
             * A stop or a change of direction ends the delay in advance.
             */
            const isOver =
                current - start - timeInPause >= delay ||
                isStopped ||
                (this.#isReverseNext && !isInPause);

            if (!isOver) {
                requestAnimationFrame(checkDelay);
                return;
            }

            if (this.#isOverrun(step)) {
                step.reject({ reason: 'delay overrun' });
                return;
            }

            this.#runStep(step);
        };

        requestAnimationFrame(checkDelay);
    }

    /**
     * A delay can outlast its group ( waitComplete: false ): the timeline is already on another row. The tween starts
     * anyway, like the other tweens that outlast the group, unless it is in conflict with the timeline:
     *
     * - A later step used the same tween.
     * - The direction changed ( yoyo, reverseNext ).
     *
     * @param {import('./type.js').AsyncTimelineRunningStep} step
     * @returns {boolean}
     */
    #isOverrun(step) {
        const { tween, index, isReverse } = step;
        if (index === this.#currentIndex) return false;

        const isOverridden = tween && this.#lastStepOfTween.get(tween) !== step;
        const hasChangedDirection =
            this.#isReverseNext || isReverse !== this.#isReverse;

        return isOverridden || hasChangedDirection;
    }

    /**
     * Fire the action of a step and release its row when the action ends.
     *
     * @param {import('./type.js').AsyncTimelineRunningStep} step
     * @returns {Promise<void>}
     */
    async #runStep(step) {
        const { tween, sessionId, resolve, reject } = step;

        /**
         * Stopped, or replaced by a new play, during the delay.
         */
        if (!this.#isSessionActive(sessionId)) {
            reject();
            return;
        }

        const unsubscribeActiveTween = this.#addToActiveTween(tween);

        /**
         * A tween that starts its first frame when the timeline is in pause goes in pause too.
         */
        const unsubscribeValidation =
            tween?.validateInitialization?.({
                validation: () => this.#status.isInPause,
                callback: () => tween.pause?.(),
            }) ?? NOOP;

        try {
            await this.#fireAction(step);
            resolve({ resolve: true });
        } catch (error) {
            console.log(error);

            /**
             * Resolve, not reject: a stopped tween must not end the whole row ( Promise.race ), the other tweens of the
             * group can still do it. If the timeline itself was stopped, #run stops on its own.
             */
            resolve({ resolve: false });
        } finally {
            unsubscribeActiveTween();
            unsubscribeValidation();
        }
    }

    /**
     * Action of a step. The steps without a case ( createGroup, closeGroup, label ) have nothing to do.
     *
     * @param {import('./type.js').AsyncTimelineRunningStep} step
     * @returns {Promise<any> | undefined}
     */
    #fireAction(step) {
        const { action, callback, valuesFrom, valuesTo, isImmediate } = step;

        switch (action) {
            case 'set':
            case 'goFrom': {
                return this.#moveTween(step, valuesFrom);
            }

            case 'goTo': {
                return this.#moveTween(step, valuesTo);
            }

            case 'goFromTo': {
                return this.#moveTween(step, valuesFrom, valuesTo);
            }

            case 'add': {
                if (isImmediate) return;

                callback({
                    direction: this.getDirection(),
                    loop: this.#loopCounter,
                });
                return;
            }

            case 'addAsync': {
                if (isImmediate) return;
                return this.#fireAddAsync(step);
            }

            case 'suspend': {
                if (isImmediate) return;

                const shouldSuspend = callback();
                const isValid = MobCore.checkType(Boolean, shouldSuspend);
                if (!isValid) timelineSuspendWarning(() => shouldSuspend);

                if (shouldSuspend || !isValid)
                    this.#status.isInSuspension = true;
            }
        }
    }

    /**
     * @param {import('./type.js').AsyncTimelineRunningStep} step
     * @param {Record<string, number | (() => number)>[]} values
     * @returns {Promise<any>}
     */
    #moveTween({ tween, action, tweenProps, isImmediate }, ...values) {
        /**
         * The timeline works only with absolute values. `relative: false` wins over the one of the tween.
         */
        const props = { ...tweenProps, relative: false };
        delete props.delay;
        if (isImmediate) props.immediate = true;

        /**
         * Each step waits for its own promise. A tween still running ( waitComplete: false ) returns the promise of its
         * current run, the one of a previous step: close it, so the action opens a new one.
         */
        const currentTween = /** @type {any} */ (tween);
        currentTween.clearCurrentPromise?.();
        return currentTween[action](...values, props);
    }

    /**
     * The step ends when the user calls `resolve`.
     *
     * @param {import('./type.js').AsyncTimelineRunningStep} step
     * @returns {Promise<any>}
     */
    #fireAddAsync({ callback, sessionId }) {
        return new Promise((resolve, reject) => {
            callback({
                direction: this.getDirection(),
                loop: this.#loopCounter,
                resolve: () => {
                    /**
                     * The step belongs to a play already replaced: it must not release the row of the new one.
                     */
                    if (sessionId !== this.#sessionId) {
                        reject();
                        return;
                    }

                    resolve({ resolve: true });
                },
            });
        });
    }

    /**
     * @type {import('./type.js').AsyncTimelineAddToActiveTween}
     */
    #addToActiveTween(tween) {
        if (!tween) return NOOP;

        const currentId = this.#activeTweenCounter++;
        this.#currentTween.push({
            tween,
            uniqueId: tween.getId(),
            id: currentId,
        });

        return () => {
            this.#currentTween = this.#currentTween.filter(
                ({ id }) => id !== currentId
            );
        };
    }

    /**
     * Change direction.
     *
     * @type {() => void}
     */
    #revertTween() {
        /**
         * A 'goFrom' does not know where it ends, so it can not be reverted. With forceFromTo it is stored as 'goFromTo'.
         *
         * The check comes first: stop() must find the list and #isReverse untouched.
         */
        const hasGoFrom = this.#tweenList.some((row) => {
            return row.some(({ data }) => data.action === 'goFrom');
        });

        if (hasGoFrom) {
            timelineReverseGoFromWarning();
            this.stop();
            return;
        }

        this.#isReverse = !this.#isReverse;
        this.#tweenList = revertTweenList(this.#tweenList);
    }

    /**
     * Values of a tween after the first `index` rows.
     *
     * @param {import('./type.js').AsyncTimelineTween} tween
     * @param {number} index
     * @returns {Record<string, number | (() => number)>}
     */
    #getValuesAt(tween, index) {
        return reduceTweenUntilIndex({
            timeline: this.#tweenList,
            tween,
            index,
        });
    }

    /**
     * Values that a new step inherits from the previous ones. Without `inheritProps` there is nothing to compute, the
     * tween stays where it is.
     *
     * @param {import('./type.js').AsyncTimelineTween} tween
     * @returns {Record<string, number | (() => number)>}
     */
    #getInheritedValues(tween) {
        return this.#options.inheritProps
            ? this.#getValuesAt(tween, this.#tweenList.length)
            : {};
    }

    /**
     * @param {string} label
     * @returns {number} -1 if not found.
     */
    #getLabelIndex(label) {
        return this.#tweenList.findIndex(([{ data }]) => {
            return data.labelProps?.name === label;
        });
    }

    /**
     * @param {Partial<import('./type.js').AsyncTimelineRowData>} data
     * @returns {import('./type.js').AsyncTimelineRowData}
     */
    #createStep(data) {
        const waitComplete = this.#openGroup?.waitComplete ?? false;
        return { ...DEFAULT_STEP, groupProps: { waitComplete }, ...data };
    }

    /**
     * Add a step to the row of the open group, or to a new row.
     *
     * @param {Partial<import('./type.js').AsyncTimelineRowData>} data
     * @returns {void}
     */
    #addStep(data) {
        const item = { group: this.#openGroup, data: this.#createStep(data) };
        const groupRow = this.#tweenList.find(([{ group }]) => {
            return group && group === this.#openGroup;
        });

        if (groupRow) groupRow.push(item);
        else this.#tweenList.push([item]);
    }

    /**
     * Common part of set / goTo / goFrom / goFromTo.
     *
     * @param {{
     *     action: string;
     *     tween: import('./type.js').AsyncTimelineTween;
     *     valuesFrom?: Record<string, number | (() => number)>;
     *     valuesTo?: Record<string, number | (() => number)>;
     *     tweenProps: import('./type.js').AsyncTimelineTypeSpecialProps;
     * }} data
     * @returns {void}
     */
    #addTweenStep(data) {
        const { tween, tweenProps } = data;
        tweenProps.delay = asyncTimelineDelayIsValid(tweenProps.delay);
        if (tweenProps.relative) relativePropInsideTimelineWarning();

        this.#addStep(data);
        this.#addTweenToStore(tween);
    }

    /**
     * Register all tween used in timeline.
     *
     * @type {import('./type.js').AsyncTimelineAddTweenToStore} tween
     */
    #addTweenToStore(tween) {
        const uniqueId = tween?.getId?.();
        if (this.#tweenStore.some(({ id }) => id === uniqueId)) return;

        /**
         * The timeline works only with absolute values: warn once, when the tween enters the timeline.
         */
        if (tween?.getRelative?.()) relativeTweenInsideTimelineWarning();
        this.#tweenStore.push({ id: uniqueId, tween });
    }

    /**
     * Some steps can not be added inside a group.
     *
     * @param {string} method
     * @returns {boolean}
     */
    #isInsideGroup(method) {
        if (!this.#openGroup) return false;

        asyncTimelineMethodsInsideGroupWarning(method);
        return true;
    }

    /**
     * @param {Partial<import('./type.js').AsyncTimelineRowData>} data
     * @returns {import('./type.js').AsyncTimelineTweenItem[]}
     */
    #createRow(data) {
        return [{ group: undefined, data: this.#createStep(data) }];
    }

    /**
     * @param {import('./type.js').AsyncTimelineTween} tween
     * @param {Record<string, number | (() => number)>} values
     * @returns {import('./type.js').AsyncTimelineTweenItem[]}
     */
    #createSetRow(tween, values) {
        return this.#createRow({
            action: 'set',
            tween,
            valuesFrom: values,
            valuesTo: values,
        });
    }

    /**
     * Before a play: check that there is something to run, then, only once, add the steps of the timeline itself:
     *
     * - `autoSet`: each tween is set to its initial data at the start and to its last values at the end.
     * - An empty step at both ends: resume() after a suspend() can skip the first or the last row without side effects.
     *
     * @type {() => void}
     */
    #prepareTweenList() {
        /**
         * Nothing to run: the play is rejected, its promise must not stay open forever.
         */
        if (this.#tweenList.length === 0) {
            this.#startingPhase = undefined;
            throw MobCore.ANIMATION_STOP_REJECT;
        }

        if (this.#isTweenListCompleted) return;
        this.#isTweenListCompleted = true;

        if (this.#options.autoSet) {
            const startRows = this.#tweenStore.map(({ tween }) => {
                return this.#createSetRow(tween, tween.getInitialData());
            });
            this.#tweenList.unshift(...startRows.toReversed());

            const endRows = this.#tweenStore.map(({ tween }) => {
                const values = this.#getValuesAt(tween, this.#tweenList.length);
                return this.#createSetRow(tween, values);
            });
            this.#tweenList.push(...endRows);
        }

        this.#tweenList.unshift(this.#createRow({ action: 'add' }));
        this.#tweenList.push(this.#createRow({ action: 'add' }));
    }

    /**
     * Set the tweens to the given values, without a step. The promise is rejected if one of them is stopped meanwhile.
     *
     * @param {import('./type.js').AsyncTimelineTweenStore[]} tweens
     * @param {(tween: import('./type.js').AsyncTimelineTween) => Record<string, number | (() => number)>} getValues
     * @returns {Promise<any[]>}
     */
    #setTweens(tweens, getValues) {
        return Promise.all(
            tweens.map(({ tween }) => {
                return tween.set(getValues(tween), { relative: false });
            })
        );
    }

    /**
     * After the walk of play(): the tweens go back to the start, then the timeline runs. The promise of play() stays
     * open.
     *
     * @type {() => Promise<void>}
     */
    async #setTweenToStartAndRun() {
        this.#transitionToStopped();
        this.#resetTweens();
        this.#transitionToPlaying();
        const sessionId = this.#sessionId;

        try {
            await this.#setTweens(this.#tweenStore, (tween) => {
                return tween.getInitialData();
            });

            if (this.#isSessionActive(sessionId)) this.#run();
        } catch {
            /**
             * Tween was stopped, timeline should not start.
             */
        }
    }

    /**
     * After the walk of playReverse(): the tweens go to the end, then the timeline runs backward.
     *
     * @type {() => Promise<void>}
     */
    async #setTweenToEndAndRepeat() {
        const sessionId = this.#sessionId;

        try {
            await this.#setTweens(this.#tweenStore, (tween) => {
                return this.#getValuesAt(tween, this.#tweenList.length);
            });

            if (this.#isSessionActive(sessionId)) this.#onRepeat();
        } catch {
            /**
             * Tween was stopped, timeline should not repeat.
             */
        }
    }

    /**
     * Stop used by the play methods too: they close the previous play, the starting phase of the new one stays open.
     *
     * @type {import('./type.js').AsyncTimelineStop}
     */
    #stopCurrentPlay({ clearCache = true } = {}) {
        this.#transitionToStopped();
        this.#currentPromise?.reject(MobCore.ANIMATION_STOP_REJECT);
        this.#currentPromise = undefined;
        this.#resetTweens({ clearCache });
    }

    /**
     * Stop every tween and bring the list back to its original direction. Without freeMode the next play starts from the
     * initial data.
     *
     * @param {{ clearCache?: boolean }} [options]
     * @returns {void}
     */
    #resetTweens({ clearCache = true } = {}) {
        for (const { tween } of this.#tweenStore) tween?.stop?.({ clearCache });
        this.#currentTween = [];
        if (this.#isReverse) this.#revertTween();

        if (this.#options.freeMode) return;
        for (const { tween } of this.#tweenStore) tween.resetData();
    }

    /**
     * Open the starting phase of a new play and wait for the fps. Another play during the wait is rejected.
     *
     * The caller must pass the result to #rejectIfStopped.
     *
     * @returns {Promise<import('./type.js').AsyncTimelineStartingPhase>}
     */
    async #waitFps() {
        if (this.#startingPhase?.isWaitingFps)
            throw MobCore.ANIMATION_STOP_REJECT;

        const startingPhase = {
            isWaitingFps: true,
            isPaused: false,
            previousSessionId: this.#sessionId,
        };
        this.#startingPhase = startingPhase;

        await MobCore.useFps();
        startingPhase.isWaitingFps = false;
        return startingPhase;
    }

    /**
     * A stop() during the wait of the fps closes the starting phase ( a new play() can open another one ): the play that
     * was waiting should not start, its promise is rejected.
     *
     * @param {import('./type.js').AsyncTimelineStartingPhase} startingPhase
     */
    #rejectIfStopped(startingPhase) {
        if (startingPhase !== this.#startingPhase)
            throw MobCore.ANIMATION_STOP_REJECT;
    }

    /**
     * Start a new session. The first step runs on the next frame, so it does not overlap with the promises settled by
     * the stop of the previous play.
     *
     * @param {import('./type.js').AsyncTimelinePromise} promise
     */
    #startSession(promise) {
        this.#transitionToPlaying();
        const sessionId = this.#sessionId;

        MobCore.useFrameIndex(() => {
            /**
             * Stopped or replaced during this frame: this was not the current promise yet, stop() could not reject it.
             */
            if (!this.#isSessionActive(sessionId)) {
                promise.reject(MobCore.ANIMATION_STOP_REJECT);
                return;
            }

            this.#currentPromise = promise;
            this.#run();
        }, 1);
    }

    /**
     * Walk all the steps in immediate mode.
     *
     * - With `callback` ( play, playFrom, playFromReverse ): it starts the visible run at the end of the walk.
     * - Without `callback` ( playReverse ): the walk is a loop, the next one goes backward ( #forceYoyo ).
     *
     * @param {import('./type.js').AsyncTimelinePromise} promise
     * @param {() => void} [callback]
     */
    #walkTimeline(promise, callback) {
        this.#loopCounter--;
        this.#forceYoyo = !callback;
        this.#useLabel = {
            active: true,
            index: this.#tweenList.length,
            isReverse: false,
            callback,
        };

        this.#startSession(promise);
    }

    /**
     * @type {import('./type.js').AsyncTimelinePlayFromLabel}
     */
    #playFromLabel(label, isReverse) {
        this.#stopCurrentPlay();
        this.#prepareTweenList();

        const isName = MobCore.checkType(String, label);
        const index = isName ? this.#getLabelIndex(label) : Number(label);

        /**
         * Checked before the walk: with a missing label the timeline stays stopped and the tweens do not move.
         */
        if (isName && !playLabelIsValid(index, label)) {
            this.#startingPhase = undefined;
            throw MobCore.ANIMATION_STOP_REJECT;
        }

        return new Promise((resolve, reject) => {
            this.#walkTimeline({ resolve, reject }, () => {
                this.#currentIndex = 0;
                this.#useLabel = {
                    active: true,
                    index,
                    isReverse,
                    callback: undefined,
                };
                this.#run();
            });
        });
    }

    /**
     * @type {import('./type.js').AsyncTimelineSet}
     */
    set(tween, valuesSet = {}, tweenProps = {}) {
        if (!asyncTimelineTweenIsValid(tween)) return this;

        const inheritedValues = this.#getInheritedValues(tween);
        const values = { ...inheritedValues, ...valuesSet };

        this.#addTweenStep({
            action: 'set',
            tween,
            valuesFrom: values,
            valuesTo: values,
            tweenProps,
        });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineGoTo}
     */
    goTo(tween, valuesTo = {}, tweenProps = {}) {
        if (!asyncTimelineTweenIsValid(tween)) return this;

        const { forceFromTo } = this.#options;
        const inheritedValues = this.#getInheritedValues(tween);

        this.#addTweenStep({
            action: forceFromTo ? 'goFromTo' : 'goTo',
            tween,
            valuesFrom: forceFromTo ? inheritedValues : {},
            valuesTo: { ...inheritedValues, ...valuesTo },
            tweenProps,
        });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineGoFrom}
     */
    goFrom(tween, valuesFrom = {}, tweenProps = {}) {
        if (!asyncTimelineTweenIsValid(tween)) return this;

        const { forceFromTo } = this.#options;
        const inheritedValues = this.#getInheritedValues(tween);

        this.#addTweenStep({
            action: forceFromTo ? 'goFromTo' : 'goFrom',
            tween,
            valuesFrom: { ...inheritedValues, ...valuesFrom },
            valuesTo: forceFromTo ? inheritedValues : {},
            tweenProps,
        });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineGoFromTo}
     */
    goFromTo(tween, valuesFrom = {}, valuesTo = {}, tweenProps = {}) {
        if (!asyncTimelineTweenIsValid(tween)) return this;

        const inheritedValues = this.#getInheritedValues(tween);

        this.#addTweenStep({
            action: 'goFromTo',
            tween,
            valuesFrom: { ...inheritedValues, ...valuesFrom },
            valuesTo: { ...inheritedValues, ...valuesTo },
            tweenProps,
        });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineAdd}
     */
    add(fn = NOOP) {
        if (this.#isInsideGroup('add')) return this;

        this.#addStep({
            action: 'add',
            callback: functionIsValidAndReturnDefault(
                fn,
                NOOP,
                'timeline add function'
            ),
        });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineAddAsync}
     */
    addAsync(fn) {
        if (this.#isInsideGroup('addAsync')) return this;

        this.#addStep({
            action: 'addAsync',
            callback: addAsyncFunctionIsValid(fn),
        });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineCreateGroup}
     */
    createGroup(groupProps = {}) {
        if (this.#isInsideGroup('createGroup')) return this;

        this.#addStep({ action: 'createGroup', groupProps });
        this.#openGroup = { waitComplete: groupProps?.waitComplete ?? false };
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineCloseGroup}
     */
    closeGroup() {
        this.#openGroup = undefined;
        this.#addStep({ action: 'closeGroup' });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineSuspend}
     */
    suspend(fn = () => true) {
        if (this.#isInsideGroup('suspend')) return this;

        this.#addStep({ action: 'suspend', callback: fn });
        return this;
    }

    /**
     * @type {import('./type.js').AsyncTimelineLabel}
     */
    label(labelProps = {}) {
        if (this.#isInsideGroup('label')) return this;
        if (!valueStringIsValid(labelProps?.name, 'asyncTimeline label:'))
            return this;

        this.#addStep({ action: 'label', labelProps });
        return this;
    }

    /**
     * Execute a set() method of specified tweens at specified label
     *
     * @type {import('./type.js').AsyncTimelineSetTween}
     */
    async setTween(label = '', items = []) {
        this.stop();

        const itemsIsArray = timelineSetTweenArrayIsValid(items);
        const labelIsString = timelineSetTweenLabelIsValid(label);

        if (!itemsIsArray || !labelIsString)
            throw new Error('timeline setTween: props is wrong');

        const itemsId = new Set(items.map((item) => item?.getId?.()));
        const tweens = this.#tweenStore.filter(({ id }) => itemsId.has(id));
        const index = this.#getLabelIndex(label);

        if (index === -1) {
            timelineSetTweenLabelNotFoundWarning(label);
            throw new Error(
                `asyncTimeline.setTween() label: ${label} not found`
            );
        }

        try {
            await this.#setTweens(tweens, (tween) => {
                return this.#getValuesAt(tween, index);
            });
            return { resolve: true };
        } catch {
            timelineSetTweenFailWarning();
        }
    }

    /**
     * @type {import('./type.js').AsyncTimelinePlayFrom}
     */
    async playFrom(label) {
        this.#rejectIfStopped(await this.#waitFps());
        return this.#playFromLabel(label, false);
    }

    /**
     * @type {import('./type.js').AsyncTimelinePlayFrom}
     */
    async playFromReverse(label) {
        this.#rejectIfStopped(await this.#waitFps());
        return this.#playFromLabel(label, true);
    }

    /**
     * A play() on a running timeline replaces it, but only when the fps are ready: until then the current one goes on.
     *
     * @type {() => Promise<any>}
     */
    async play() {
        this.#rejectIfStopped(await this.#waitFps());
        this.#stopCurrentPlay();
        this.#prepareTweenList();

        return new Promise((resolve, reject) => {
            /**
             * In freeMode the tweens start from their current value.
             */
            if (this.#options.freeMode) {
                this.#startSession({ resolve, reject });
                return;
            }

            this.#walkTimeline({ resolve, reject }, () => {
                this.#setTweenToStartAndRun();
            });
        });
    }

    /**
     * Unlike play() the current play is stopped at once, before waiting for the fps.
     *
     * @type {import('./type.js').AsyncTimelinePlayReverse}
     */
    async playReverse() {
        this.#stopCurrentPlay();
        this.#rejectIfStopped(await this.#waitFps());
        this.#prepareTweenList();

        return new Promise((resolve, reject) => {
            this.#walkTimeline({ resolve, reject });
        });
    }

    /**
     * @type {() => void}
     */
    reverseNext() {
        this.#isReverseNext = true;
    }

    /**
     * @type {import('./type.js').AsyncTimelineStop}
     */
    stop({ clearCache = true } = {}) {
        this.#startingPhase = undefined;
        this.#stopCurrentPlay({ clearCache });
    }

    /**
     * @type {import('./type.js').AsyncTimelinePause}
     */
    pause() {
        /**
         * Nothing to freeze yet, the first step will wait for resume().
         */
        if (this.#startingPhase) {
            this.#startingPhase.isPaused = true;
            return;
        }

        const { isInPause, isStopped } = this.#status;
        if (isInPause || isStopped) return;

        this.#status.isInPause = true;
        for (const { tween } of this.#currentTween) tween?.pause?.();
    }

    /**
     * @type {import('./type.js').AsyncTimelineResume}
     */
    resume() {
        if (this.#startingPhase) {
            this.#startingPhase.isPaused = false;
            return;
        }

        const { isStopped, isInPause, isInSuspension, isStepOnHold } =
            this.#status;
        if (isStopped || (!isInPause && !isInSuspension)) return;

        this.#status = { ...PLAYING };

        if (isInPause) {
            for (const { tween } of this.#currentTween) tween?.resume?.();
        }

        /**
         * A step was reached in pause: run it.
         */
        if (isStepOnHold) {
            this.#run();
            return;
        }

        /**
         * End of a suspend(): go to the next step.
         */
        if (!isInSuspension) return;
        if (this.#currentIndex < this.#tweenList.length - 1)
            this.#currentIndex++;
        this.#run();
    }

    /**
     * Get an array of active instance.
     *
     * @example
     *     ```javascript
     *     const tweens = myTimeline.get()
     *
     *
     *     ```;
     *
     * @returns {import('./type.js').AsyncTimelineCurrentTween[]} - Returns an array with all tweens active at the time
     *   the method is called
     */
    get() {
        return this.#currentTween;
    }

    /**
     * Return active state.
     *
     * @example
     *     ```javascript
     *     const isActive = myTimeline.isActive();
     *
     *
     *     ```;
     *
     * @returns {boolean} Returns a boolean value indicating whether the timeline is active
     */
    isActive() {
        return !this.#status.isStopped;
    }

    /**
     * Return pause state.
     *
     * @example
     *     ```javascript
     *     const isPaused = myTimeline.isPaused():
     *
     *
     *     ```;
     *
     * @returns {boolean} Returns a boolean value indicating whether the timeline is in pause
     */
    isPaused() {
        return this.#status.isInPause || Boolean(this.#startingPhase?.isPaused);
    }

    /**
     * Return suspended state.
     *
     * @example
     *     ```javascript
     *     const isSuspended = myTimeline.isSuspended();
     *
     *
     *     ```;
     *
     * @returns {boolean} Returns a boolean value indicating whether the timeline is suspended
     */
    isSuspended() {
        return this.#status.isInSuspension;
    }

    /**
     * Return current direction.
     *
     * @example
     *     ```javascript
     *     const direction = myTimeline.getDirection();
     *
     *
     *     ```;
     *
     * @returns {import('../utils/timeline/type.js').DirectionType} Direction of the timeline, `none` if it is stopped.
     */
    getDirection() {
        if (this.#status.isStopped) return directionConstant.NONE;

        return this.#isReverse
            ? directionConstant.BACKWARD
            : directionConstant.FORWARD;
    }

    /**
     * @type {import('./type.js').AsyncTimelineOnLoopEnd}
     */
    onLoopEnd(cb) {
        const item = { cb };
        this.#callbackLoop.push(item);

        return () => {
            this.#callbackLoop = this.#callbackLoop.filter((current) => {
                return current !== item;
            });
        };
    }

    /**
     * @type {import('./type.js').AsyncTimelineOnComplete}
     */
    onComplete(cb) {
        const item = { cb };
        this.#callbackComplete.push(item);

        return () => {
            this.#callbackComplete = this.#callbackComplete.filter(
                (current) => {
                    return current !== item;
                }
            );
        };
    }

    /**
     * Destroy the timeline and all its tweens.
     */
    destroy() {
        this.stop();
        for (const { tween } of this.#tweenStore) tween?.destroy?.();

        this.#tweenList = [];
        this.#tweenStore = [];
        this.#callbackLoop = [];
        this.#callbackComplete = [];

        /**
         * Close the session: an addAsync still waiting for its `resolve` is rejected.
         */
        this.#sessionId++;
    }
}
