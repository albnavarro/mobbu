/**
 * Run the function and observe the props it reads.
 */
export type Track = <T>(fn: () => T) => T;

export type BindDraw = (element: HTMLElement, track: Track) => void;
