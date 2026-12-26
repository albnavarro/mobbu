import { AllActionType } from '../animation/utils/tween-action/type';

export type StringWithAutocomplete<T> = T | (string & Record<never, never>);

export type MqAction = 'min' | 'max';
export type MqActionMethods = 'min' | 'max' | 'get';
export type MqValues = StringWithAutocomplete<
    | 'xSmall'
    | 'small'
    | 'medium'
    | 'tablet'
    | 'desktop'
    | 'large'
    | 'xLarge'
    | 'xxLarge'
>;

// Tween/Spring/Lerp common action type

export type SetData = (arg0: Record<string, number>) => void;

export type GoTo<K> = (
    obj: Record<string, number | (() => number)>,
    props?: K
) => Promise<void>;

export type GoFrom<K> = (
    obj: Record<string, number | (() => number)>,
    props?: K
) => Promise<void>;

export type GoFromTo<K> = (
    fromObj: Record<string, number | (() => number)>,
    toObj: Record<string, number | (() => number)>,
    props?: K
) => Promise<void>;

export type Set<K> = (
    obj: Record<string, number | (() => number)>,
    props?: K
) => Promise<void>;

export type SetImmediate<K> = (
    obj: Record<string, number | (() => number)>,
    props?: K
) => void;

export type DoAction<K> = (
    data: AllActionType[],
    obj: Record<string, number | (() => number)>,
    props?: K
) => Promise<void>;

// Tween/Spring/Lerp common methods type

export interface TweenStopProps {
    clearCache?: boolean;
    updateValues?: boolean;
}

export type TweenStop = (arg0?: TweenStopProps) => void;
export type TweenPause = () => void;
export type TweenResume = () => void;
export type TweenResetData = () => void;
export type TweenGetValue = () => Record<string, number>;
export type TweenGetValueNative = () => Record<string, number | (() => number)>;
export type TweenGetType = () => string;
export type TweenGetId = () => string;
export type TweenGetRelative = () => boolean;
export type TweenSubscribe = (cb: (arg0: any) => void) => () => void;
export type TweenSubscribeCache = (
    cb: (arg0: Record<string, number>) => void
) => () => void;
export type TweenOnComplete = (cb: (arg0: any) => void) => () => void;

export type tweenMergeProps = (props: tweenAction) => tweenDefault;
