import {
    Move3DGPUChildren,
    Move3DGPUType,
} from '@commonComponent/move-3d-gpu/type';

export interface Move3DGpuVariant {
    label: string;
    shape: Move3DGPUChildren[];
}

export interface Move3DGpuVariants {
    props: {
        /**
         * Static props of Move3DGPU (svg, extrude, orbit settings...): `shape` comes from the active variant.
         */
        move3dProps: Partial<Omit<Move3DGPUType['props'], 'shape'>>;
        variants: Move3DGpuVariant[];
    };
    state: {
        activeVariant: number;
    };
}
