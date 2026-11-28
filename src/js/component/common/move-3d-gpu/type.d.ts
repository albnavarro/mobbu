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

/**
 * `[r, g, b]` (linear, values above 1 allowed) or any css color string.
 */
export type Move3DGPUColor = string | [number, number, number];

export type Move3DGPUMaterialPreset = 'matte' | 'plastic' | 'metal' | 'glass';

/**
 * Preset name, or preset + overrides (all values 0..1).
 */
export type Move3DGPUMaterial =
    | Move3DGPUMaterialPreset
    | {
          preset?: Move3DGPUMaterialPreset;
          roughness?: number;
          metalness?: number;
          specular?: number;

          /**
           * 1 = opaque, below 1 transparent (glass preset: 0.15).
           */
          opacity?: number;

          /**
           * Thin film tint on reflections (soap bubble / dichroic), 0 = off.
           */
          iridescence?: number;
      };

export interface Move3DGPUNodeProps {
    /**
     * Svg layer id (`g[type="layer"][id]`), omit for pure group nodes.
     */
    layer?: string;

    /**
     * Solid thickness in px, fallback to the component `extrude` prop.
     */
    extrude?: number;

    /**
     * Fallback to the component `material` prop.
     */
    material?: Move3DGPUMaterial;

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
        material: Move3DGPUMaterial;
        environmentIntensity: number;
        skyColor: Move3DGPUColor;
        groundColor: Move3DGPUColor;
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
