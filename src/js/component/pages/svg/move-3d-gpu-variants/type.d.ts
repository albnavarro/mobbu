import {
    Move3DGPUChildren,
    Move3DGPUShadow,
    Move3DGPUType,
} from '@commonComponent/move-3d-gpu/type';
import { WithSource } from '@mobJsType';
import { ThemeStore } from '@stores/theme/type';

/**
 * Light of a variant: every key falls back to `move3dProps`, then to the Move3DGPU default.
 */
export type Move3DGpuVariantLight = Partial<
    Pick<
        Move3DGPUType['props'],
        'ambient' | 'lightDirection' | 'environmentIntensity'
    >
>;

export interface Move3DGpuVariant {
    label: string;
    shape: Move3DGPUChildren[];

    /**
     * Shadows of this variant, fallback to `move3dProps.shadow` (off when both are missing).
     */
    shadow?: Move3DGPUShadow;

    light?: Move3DGpuVariantLight;
}

export interface Move3DGpuVariants {
    props: {
        /**
         * Static props of Move3DGPU (svg, extrude, orbit settings...). `shape`, `shadow` and the light
         * (`ambient`, `lightDirection`, `environmentIntensity`) are bound to the active variant, the values here are
         * their fallback.
         * `theme` comes from `themeStore`.
         */
        move3dProps: Partial<Omit<Move3DGPUType['props'], 'shape' | 'theme'>>;
        variants: Move3DGpuVariant[];
    };
    state: {
        activeVariant: number;
    };
    bindStore: WithSource<ThemeStore>;
}
