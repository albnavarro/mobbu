export interface HandleFrame {
    /**
     * The total activity time of the request animation frame
     */
    time: number;

    /**
     * Current fps value. It starts from 60, then takes the value measured on page load (at least 30 frames and about half
     * a second). After the first 2 seconds of the loop it is the average of the last second.
     */
    fps: number;

    /**
     * Duration of the current frame in milliseconds. Use it to move something frame by frame at the same speed on every
     * refresh rate. After a stop of the loop, or a frame longer than 100ms, it is the duration of one regular frame.
     */
    delta: number;
}

export type HandleFrameCallback = (arg0: HandleFrame) => void;

export type HandleFrameArray = HandleFrameCallback[];

export interface LoadFps {
    /**
     * Detected fps value
     */
    averageFPS: number;
}

export type LoadFpsCall = (arg0: LoadFps) => void;

export interface HandleCacheSubscriberValue {
    fn: (arg0: any) => void;
    data: Map<number, object>;
    freeze: {
        active: boolean;
        atFrame: number;
    };
}

export type HandleCacheSubscriberMap = Map<string, HandleCacheSubscriberValue>;
