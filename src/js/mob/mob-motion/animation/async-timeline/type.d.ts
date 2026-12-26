import { GoFrom, GoFromTo, GoTo, Set, SetImmediate } from '../../utils/type';
import MobLerp from '../lerp/mob-lerp';
import { LerpActions } from '../lerp/type';
import MobSpring from '../spring/mob-spring';
import { SpringActions } from '../spring/type';
import MobTimeTween from '../tween/mob-time-tween';
import { TimeTweenAction } from '../tween/type';
import {
    DirectionTypeAsync,
    DirectionTypeObjectLoop,
} from '../utils/timeline/type';
import MobAsyncTimeline from './async-timeline';

export interface AsyncTimeline {
    /**
     * Reverse the direction each time the animation ends.
     */
    yoyo?: boolean;

    /**
     * How many times the animation should be repeated. -1 means that the animation will run in an infinite loop.
     */
    repeat?: number;

    /**
     * By default when a play or a playReverse is performed a `set method` is executed on each tween using the `initial
     * values` (play) or the `final values` (playReverse) to make each tween start from a 'neutral' position regardless
     * of its value current. Sets are not saved in the timeline but are temporary. If the `freeMode` property is set to
     * `true` the sets are not executed so that multiple timelines can control the same tweens always starting from the
     * current value of each tween. `The default is false`.
     */
    freeMode?: boolean;

    /**
     * If `autoSet` is set to true for each tween a `set method` corresponding to the `beginning` and `end` of the same
     * timeline will be created. The newly created methods will be `permanently` added to the ends of the timeline. As
     * these sets are permanent unlike the default behavior (with freeMode = false) during a repeat the timeline will
     * always restart from the initial (or final) value. `The default is true`
     */
    autoSet?: boolean;

    inheritProps?: boolean;

    forceFromTo?: boolean;
}

export interface AsyncTimelineTypeSpecialProps
    extends TimeTweenAction, SpringActions, LerpActions {
    delay?: number;
}

export type AsyncTimelineTween = (MobSpring | MobLerp | MobTimeTween) & {
    set: Set<LerpActions | SpringActions | TimeTweenAction>;
    setImmediate: SetImmediate<LerpActions | SpringActions | TimeTweenAction>;
    goTo: GoTo<LerpActions | SpringActions | TimeTweenAction>;
    goFrom: GoFrom<LerpActions | SpringActions | TimeTweenAction>;
    goFromTo: GoFromTo<LerpActions | SpringActions | TimeTweenAction>;
};

/**
 * Options of the constructor with their default values.
 */
export type AsyncTimelineOptions = Required<AsyncTimeline>;

export interface AsyncTimelineRowData {
    action: string;
    groupProps: {
        waitComplete?: boolean;
    };
    labelProps: { name?: string };
    prevValueSettled: boolean;
    prevValueTo: Record<string, number | (() => number)>;
    tween?: AsyncTimelineTween;
    callback: (arg0?: any) => any;
    tweenProps: AsyncTimelineTypeSpecialProps;
    valuesFrom: Record<string, number | (() => number)>;
    valuesTo: Record<string, number | (() => number)>;
}

/**
 * Group open during the definition of the steps: its steps share the same row.
 */
export interface AsyncTimelineGroup {
    waitComplete: boolean;
}

export interface AsyncTimelineTweenItem {
    data: AsyncTimelineRowData;
    group: AsyncTimelineGroup | undefined;
}

/**
 * A step in progress: its data, how the timeline was when it started, and the promise that its row waits for.
 */
export interface AsyncTimelineRunningStep extends AsyncTimelineRowData {
    index: number;
    isImmediate: boolean;
    isReverse: boolean;
    sessionId: number;
    resolve: (value?: any) => void;
    reject: (value?: any) => void;
}

export interface AsyncTimelineCurrentTween {
    uniqueId: string;
    id: number;
    tween: AsyncTimelineTween;
}

export interface AsyncTimelineTweenStore {
    id: string;
    tween: AsyncTimelineTween;
}

export interface AsyncTimelineLabelState {
    active: boolean;
    index: number;
    isReverse: boolean;
    callback: (() => void) | undefined;
}

/**
 * Pause and suspension can be active together, so this is not a single value.
 */
export interface AsyncTimelineStatus {
    isStopped: boolean;
    isInPause: boolean;
    isInSuspension: boolean;

    /**
     * A step was reached in pause: resume() runs it.
     */
    isStepOnHold: boolean;
}

/**
 * Functions that settle the promise of a play.
 */
export interface AsyncTimelinePromise {
    resolve: (value: any) => void;
    reject: (value: any) => void;
}

export type AsyncTimelineAddToActiveTween = (
    tween: AsyncTimelineTween | undefined
) => () => void;
export type AsyncTimelineAddTweenToStore = (tween: AsyncTimelineTween) => void;

export type AsyncTimelineSet = (
    tween: AsyncTimelineTween,
    valuesSet: Record<string, number>,
    tweenProps?: AsyncTimelineTypeSpecialProps
) => MobAsyncTimeline;

export type AsyncTimelineGoTo = (
    tween: AsyncTimelineTween,
    valuesTo: Record<string, number | (() => number)>,
    tweenProps?: AsyncTimelineTypeSpecialProps
) => MobAsyncTimeline;

export type AsyncTimelineGoFrom = (
    tween: AsyncTimelineTween,
    valuesFrom: Record<string, number | (() => number)>,
    tweenProps?: AsyncTimelineTypeSpecialProps
) => MobAsyncTimeline;

export type AsyncTimelineGoFromTo = (
    tween: AsyncTimelineTween,
    valuesFrom: Record<string, number | (() => number)>,
    valuesTo: Record<string, number | (() => number)>,
    tweenProps?: AsyncTimelineTypeSpecialProps
) => MobAsyncTimeline;

export type AsyncTimelineAdd = (arg0: () => void) => MobAsyncTimeline;
export type AsyncTimelineAddAsync = (
    fn: (arg0: DirectionTypeAsync) => void
) => MobAsyncTimeline;

export type AsyncTimelineCreateGroup = (groupProps?: {
    waitComplete?: boolean;
}) => MobAsyncTimeline;

export type AsyncTimelineCloseGroup = () => MobAsyncTimeline;
export type AsyncTimelineSuspend = (
    shouldSuspend: () => boolean
) => MobAsyncTimeline;
export type AsyncTimelineLabel = (labelProps?: any) => MobAsyncTimeline;

export type AsyncTimelineSetTween = (
    label: string,
    items: any[]
) => Promise<any>;

export type AsyncTimelinePlayFrom = (label: string) => Promise<any>;
export type AsyncTimelinePlayFromLabel = (
    label: string,
    isReverse: boolean
) => Promise<any>;

export type AsyncTimelinePlayReverse = () => Promise<any>;

export interface AsyncTimelineStartingPhase {
    /**
     * The play is waiting for the fps, another play is rejected.
     */
    isWaitingFps: boolean;

    /**
     * pause() was called.
     */
    isPaused: boolean;

    /**
     * Session to be replaced: its last steps can still run while the new play waits for the fps.
     */
    previousSessionId: number;
}

export type AsyncTimelineStop = (arg0?: { clearCache?: boolean }) => void;
export type AsyncTimelinePause = () => void;
export type AsyncTimelineResume = () => void;

export type AsyncTimelineOnLoopEnd = (
    arg0: (arg0: DirectionTypeObjectLoop) => void
) => () => void;

export type AsyncTimelineOnComplete = (arg0: () => void) => () => void;
