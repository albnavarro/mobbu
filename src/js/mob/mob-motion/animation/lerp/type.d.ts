import { StaggerObject } from '../utils/stagger/type';

export interface LerpTweenProps {
    data: Record<string, number>;
    relative?: boolean;
    stagger?: Partial<StaggerObject>;
    precision?: number;
    velocity?: number;
}

export interface LerpActions {
    reverse?: boolean;
    relative?: boolean;
    immediate?: boolean;
    precision?: number;
    velocity?: number;
}

export interface LerpDefault {
    reverse: boolean;
    velocity: number;
    precision: number;
    relative: boolean;
    immediate: boolean;
}

export interface LerpInitialData {
    prop: string;
    toValue: number;
    fromValue: number;
    currentValue: number;
}

export interface LerpValues extends LerpInitialData {
    fromFn: () => number;
    fromIsFn: boolean;
    toFn: () => number;
    toIsFn: boolean;
    settled: boolean;
}

export type LerpMergeProps = (props: LerpActions) => LerpDefault;
export type LerpUpdateVelocity = (number) => void;
export type LerpUpdatePrecision = (number) => void;
