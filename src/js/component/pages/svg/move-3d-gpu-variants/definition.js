//@ts-check

import { MobJs } from '@mobJs';
import { Move3DGpuVariantsFunction } from './move-3d-gpu-variants';
import { themeStore } from '@stores/theme';

/**
 * @import {CreateComponentParams} from '@mobJsType'
 */

export const Move3DGpuVariants = MobJs.createComponent(
    /**
    @type {CreateComponentParams<import('./type').Move3DGpuVariants>}
    */
    ({
        tag: 'move-3d-gpu-variants',
        component: Move3DGpuVariantsFunction,
        bindStore: themeStore,
        props: {
            move3dProps: {
                __value: {},
                __type: 'any',
            },
            variants: {
                __value: [],
                __type: Array,
            },
        },
        state: {
            activeVariant: {
                __value: 0,
                __type: Number,
            },
        },
    })
);
