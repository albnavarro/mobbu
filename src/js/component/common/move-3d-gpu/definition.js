import { MobJs } from '@mobJs';
import {
    DEFAULT_AMBIENT,
    DEFAULT_ENVIRONMENT_INTENSITY,
    DEFAULT_GROUND_COLOR,
    DEFAULT_LIGHT_DIRECTION,
    DEFAULT_SKY_COLOR,
} from '@utils/svg-3d-gpu';
import { Move3DGPUFunction } from './move-3d-gpu';

/**
 * @import {CreateComponentParams} from '@mobJsType'
 */

export const Move3DGPU = MobJs.createComponent(
    /**
    @type {CreateComponentParams<import('./type').Move3DGPUType>}
    */
    ({
        tag: 'move-3d-gpu',
        component: Move3DGPUFunction,
        props: {
            svg: {
                __value: '',
                __type: String,
            },
            shape: {
                __value: [],
                __type: Array,
            },
            extrude: {
                __value: 20,
                __type: Number,
                __validate: (value) => {
                    return value >= 0;
                },
                __strict: true,
            },
            material: {
                __value: 'matte',
                __type: 'any',
            },
            wireframe: {
                __value: { mode: 'none' },
                __type: 'any',
            },
            bevel: {
                __value: { segments: 0 },
                __type: 'any',
            },
            prepare: {
                __value: {},
                __type: 'any',
            },
            taper: {
                __value: {},
                __type: 'any',
            },
            shadow: {
                __value: { enabled: false },
                __type: 'any',
            },
            skyColor: {
                __value: DEFAULT_SKY_COLOR,
                __type: 'any',
            },
            groundColor: {
                __value: DEFAULT_GROUND_COLOR,
                __type: 'any',
            },
            environmentIntensity: {
                __value: DEFAULT_ENVIRONMENT_INTENSITY,
                __type: Number,
                __validate: (value) => {
                    return value >= 0;
                },
                __strict: true,
            },
            ambient: {
                __value: DEFAULT_AMBIENT,
                __type: Number,
                __validate: (value) => {
                    return value >= 0 && value <= 1;
                },
                __strict: true,
            },
            lightDirection: {
                __value: DEFAULT_LIGHT_DIRECTION,
                __type: Array,

                /**
                 * Three finite numbers, z > 0: the light must come from the viewer side. The shader normalizes the
                 * diffuse on the front face, a light from behind (or a null vector) burns every color to white / NaN.
                 */
                __validate: (value) => {
                    return (
                        Array.isArray(value) &&
                        value.length === 3 &&
                        value.every((item) => Number.isFinite(item)) &&
                        value[2] > 0
                    );
                },
                __strict: true,
            },
            getSvgWidth: {
                __value: (
                    /** @type {import('./type').Move3DGPUSvgSize} */ {
                        fitWidth,
                    }
                ) => fitWidth,
                __type: Function,
            },
            fitRatio: {
                __value: 0.8,
                __type: Number,
                __validate: (value) => {
                    return value > 0 && value <= 1;
                },
                __strict: true,
            },
            theme: {
                __value: 'light',
                __type: String,
                __validate: (value) => {
                    return value === 'light' || value === 'dark';
                },
                __strict: true,
            },
            detail: {
                __value: 600,
                __type: Number,
                __validate: (value) => {
                    return value >= 60 && value <= 2400;
                },
                __strict: true,
            },
            maxWidth: {
                __value: 1980,
                __type: Number,
                __validate: (value) => {
                    return value > 0;
                },
                __strict: true,
            },
            unsupportedMessage: {
                __value: 'WebGPU is not supported by this browser.',
                __type: String,
            },
            drag: {
                __value: false,
                __type: Boolean,
            },
            centerToViewoport: {
                __value: false,
                __type: Boolean,
            },
            perspective: {
                __value: 700,
                __type: Number,
                __validate: (value) => {
                    return value > 0;
                },
                __strict: true,
            },
            xDepth: {
                __value: 20,
                __type: Number,
                __validate: (value) => {
                    return value > 1;
                },
                __strict: true,
            },
            yDepth: {
                __value: 20,
                __type: Number,
                __validate: (value) => {
                    return value > 1;
                },
                __strict: true,
            },
            xLimit: {
                __value: 10_000,
                __type: Number,
            },
            yLimit: {
                __value: 10_000,
                __type: Number,
            },
            factor: {
                __value: 45,
                __type: Number,
                __validate: (value) => {
                    return value > 1;
                },
                __strict: true,
            },
            afterInit: {
                __value: () => {},
                __type: Function,
            },
            onUpdate: {
                __value: () => {},
                __type: Function,
            },
        },
        state: {
            useScroll: {
                __value: true,
                __type: Boolean,
            },
            isUnsupported: {
                __value: false,
                __type: Boolean,
            },
        },
    })
);
