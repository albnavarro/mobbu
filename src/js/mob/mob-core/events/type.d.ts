export interface EventStore {
    usePassive: boolean;
    instantFps: number;
    requestFrame: () => void;
    deferredNextTick: boolean;
    throttle: number;
    spinYMaxValue: number;
    spinXMaxValue: number;
}
