type AnchorPoint =
    | 'left'
    | 'top'
    | 'right'
    | 'bottom'
    | 'bottom-left'
    | 'bottom-right'
    | 'top-left'
    | 'top-right'
    | 'center';

type Rotate = 'x' | 'y' | 'xy' | '';

export interface Move3DGPUNodeProps {
    /**
     * Svg layer id (`g[type="layer"][id]`), omit for pure group nodes.
     */
    layer?: string;

    /**
     * Solid thickness in px, fallback to the component `extrude` prop.
     */
    extrude?: number;
    depth?: number;
    initialDepth?: number;
    rotate?: Rotate;
    range?: number;
    initialRotate?: number;
    anchorPoint?: AnchorPoint;
    animate?: boolean;

    /**
     * Px translation.
     */
    offsetX?: number;
    offsetY?: number;
    id?: number | string;
}

export interface Move3DGPUChildren {
    props: Move3DGPUNodeProps;
    children?: Move3DGPUChildren[];
}

export interface Move3DGPUSvgSize {
    viewportWidth: number;
    viewportHeight: number;
    intrinsicWidth: number;
    intrinsicHeight: number;
}

export interface Move3DGPUType {
    props: {
        svg: string;
        shape: Move3DGPUChildren[];
        extrude: number;
        ambient: number;
        lightDirection: [number, number, number];
        getSvgWidth: (arg0: Move3DGPUSvgSize) => number;
        unsupportedMessage: string;
        drag: boolean;
        centerToViewoport: boolean;
        perspective: number;
        xDepth: number;
        yDepth: number;
        xLimit: number;
        yLimit: number;
        factor: number;
        afterInit: (element: HTMLElement) => void;
        onUpdate: (arg0: {
            delta: number;
            deltaX: number;
            deltaY: number;
        }) => void;
    };
    state: {
        useScroll: boolean;
        isUnsupported: boolean;
    };
    ref: {
        canvas: HTMLCanvasElement;
    };
}
