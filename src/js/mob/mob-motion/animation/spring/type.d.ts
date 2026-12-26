import { StaggerObject } from '../utils/stagger/type';

export interface SpringProps {
    friction: number;
    mass: number;
    precision: number;
    tension: number;
    velocity: number;
}

export interface SpringPresentConfigType {
    gentle: SpringProps;
    wobbly: SpringProps;
    bounce: SpringProps;
    scroller: SpringProps;
    default: SpringProps;
    [key: string]: SpringProps;
}

export type SpringChoiceConfig =
    'default' | 'gentle' | 'wobbly' | 'bounce' | 'scroller';

export interface SpringTweenProps {
    data: Record<string, number>;
    relative?: boolean;
    stagger?: Partial<StaggerObject>;
    config?: SpringChoiceConfig;
    configProps?: Partial<SpringProps>;
}

export interface SpringActions {
    reverse?: boolean;
    relative?: boolean;
    immediate?: boolean;
    config?: SpringChoiceConfig;
    configProps?: Partial<SpringProps>;
}

export interface SpringDefault {
    reverse: boolean;
    configProps: SpringProps;
    relative: boolean;
    immediate: boolean;
}

export interface SpringInitialData {
    prop: string;
    toValue: number;
    fromValue: number;
    currentValue: number;
}

export interface SpringValues extends SpringInitialData {
    velocity: number;
    fromFn: () => number;
    fromIsFn: boolean;
    toFn: () => number;
    toIsFn: boolean;
    settled: boolean;
}

export type SpringMergeProps = (props: SpringActions) => SpringDefault;
export type SpringUdateConfigProp = (arg0: Partial<SpringProps>) => void;
export type SpringUdateConfig = (arg0: SpringChoiceConfig) => void;
