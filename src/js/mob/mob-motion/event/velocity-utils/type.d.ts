export type VelocityMap = Map<string, VelocityCallback>;

export type VelocityCallback = (arg0: VelocityParams) => void;

export interface VelocityParams {
    /**
     * Interpolated by a spring, minimum 1. Same for `speedX` and `speedY`.
     */
    speed: number;
    rawSpeed: number;
    rawSpeedX: number;
    rawSpeedY: number;
    speedX: number;
    speedY: number;
    clientX: number;
    clientY: number;
    directionX: number;
    directionY: number;
    distance: number;
    completed: boolean;
    pointerEnd: boolean;
}
