import {
    Svg3DBend,
    Svg3DBevel,
    Svg3DBevelCorrections,
    Svg3DChildren,
    Svg3DColor,
    Svg3DColorContext,
    Svg3DColorValue,
    Svg3DDeformOrigin,
    Svg3DLayerPrepare,
    Svg3DMaterial,
    Svg3DMaterialPreset,
    Svg3DNodeProps,
    Svg3DPrepare,
    Svg3DShadow,
    Svg3DTaper,
    Svg3DTheme,
    Svg3DWireframe,
} from '@utils/svg-3d-gpu/type';

/**
 * Drawing, materials and geometry: types of the library (`@utils/svg-3d-gpu/type`), the names of the component kept
 * for the pages.
 */
export type Move3DGPUTheme = Svg3DTheme;
export type Move3DGPUColorContext = Svg3DColorContext;
export type Move3DGPUColorValue = Svg3DColorValue;
export type Move3DGPUColor = Svg3DColor;
export type Move3DGPUMaterialPreset = Svg3DMaterialPreset;
export type Move3DGPUMaterial = Svg3DMaterial;
export type Move3DGPUWireframe = Svg3DWireframe;
export type Move3DGPUBevel = Svg3DBevel;
export type Move3DGPUBevelCorrections = Svg3DBevelCorrections;
export type Move3DGPULayerPrepare = Svg3DLayerPrepare;
export type Move3DGPUPrepare = Svg3DPrepare;
export type Move3DGPUTaper = Svg3DTaper;
export type Move3DGPUDeformOrigin = Svg3DDeformOrigin;
export type Move3DGPUBend = Svg3DBend;
export type Move3DGPUShadow = Svg3DShadow;

type Rotate = 'x' | 'y' | 'xy' | '';

/**
 * Node props: the ones of the library and the orbit (`getNodeTarget`, same math of `Move3DItem`).
 */
export interface Move3DGPUNodeProps extends Svg3DNodeProps {
    /**
     * Px added at the largest orbit distance (`depth × delta / factor`).
     */
    depth?: number;
    rotate?: Rotate;
    range?: number;
    initialRotate?: number;

    /**
     * Default true: false keeps the node still (depth, rotation and bend at rest).
     */
    animate?: boolean;
}

export type Move3DGPUChildren = Svg3DChildren<Move3DGPUNodeProps>;

export interface Move3DGPUSvgSize {
    viewportWidth: number;
    viewportHeight: number;
    /**
     * Component (canvas) size in css px.
     */
    availableWidth: number;
    availableHeight: number;
    intrinsicWidth: number;
    intrinsicHeight: number;
    /**
     * Largest width that keeps the drawing within `fitRatio` of the available size on both axes, capped by `maxWidth`.
     */
    fitWidth: number;
}

export interface Move3DGPUType {
    props: {
        svg: string;
        shape: Move3DGPUChildren[];
        extrude: number;
        material: Move3DGPUMaterial;
        wireframe: Move3DGPUWireframe;
        bevel: Move3DGPUBevel;
        prepare: Move3DGPUPrepare;
        /**
         * Default taper of the layers (a node `taper` replaces it), default off.
         */
        taper: Move3DGPUTaper;
        /**
         * Curve resolution: segments along the viewBox width, 60..2400, default 600. Sets the density of the whole mesh:
         * caps, walls, bevel, wireframe. Lower: fewer triangles, faceted curves.
         */
        detail: number;
        /**
         * Color theme passed to the color functions (`Move3DGPUColor`), default `light`. A change rebuilds the scene and
         * the environment colors.
         */
        theme: Move3DGPUTheme;
        shadow: Move3DGPUShadow;
        environmentIntensity: number;
        skyColor: Move3DGPUColor;
        groundColor: Move3DGPUColor;
        ambient: number;
        lightDirection: [number, number, number];
        getSvgWidth: (arg0: Move3DGPUSvgSize) => number;
        fitRatio: number;
        maxWidth: number;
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
