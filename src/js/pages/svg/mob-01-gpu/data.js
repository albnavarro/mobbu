import { withDetail } from '@commonComponent/move-3d-gpu/utils';

/**
 * Same tree of `../mob-01/data.js`: every node references an svg layer id instead of a dom component.
 *
 * Materials: blocks with white shapes `glass`, every other block `plastic`. The wireframe variant
 * (`./data-wireframe.js`) is built from this schema: every value except the wireframe lives here.
 *
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
const schema = [
    {
        props: { depth: 200, anchorPoint: 'center', animate: true },
        children: [
            {
                props: {
                    layer: 'U1_block',
                    material: 'plastic',
                    depth: -50,
                    anchorPoint: 'center',
                    initialDepth: -100,
                    animate: true,
                    extrude: 50,
                },
                children: [
                    {
                        props: {
                            layer: 'U0_block',
                            material: 'plastic',
                            depth: -200,
                            anchorPoint: 'center',
                            initialDepth: -150,
                            animate: true,
                            extrude: 100,
                        },
                        children: [],
                    },
                ],
            },
            {
                props: {
                    layer: 'O_block',
                    material: 'glass',
                    depth: 20,
                    initialDepth: -10,
                    anchorPoint: 'center',
                    animate: true,
                },
                children: [
                    {
                        props: {
                            layer: 'O_b_block',
                            material: 'plastic',
                            depth: 21,
                            initialDepth: 0,
                            anchorPoint: 'center',
                            animate: true,
                        },
                        children: [],
                    },
                    {
                        props: {
                            layer: 'M1_block',
                            material: 'plastic',
                            depth: 100,
                            anchorPoint: 'right',
                            initialDepth: 10,
                            animate: true,
                            rotate: 'y',
                        },
                        children: [
                            {
                                props: {
                                    layer: 'M1_b_block',
                                    material: 'plastic',
                                    depth: 20,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'M4_block',
                                    material: 'plastic',
                                    depth: 45,
                                    initialDepth: 50,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'M4_b_block',
                                    material: 'plastic',
                                    depth: 40,
                                    initialDepth: 72,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                    extrude: 8,
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'Mstone_1_block',
                                    material: 'plastic',
                                    depth: 20,
                                    initialDepth: 20,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'M2_block',
                                    material: 'glass',
                                    depth: 65,
                                    initialDepth: 80,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'sign',
                                    material: 'plastic',
                                    depth: 20,
                                    initialDepth: 1,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'M3_block',
                                    material: 'plastic',
                                    depth: 30,
                                    initialDepth: 20,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'M3_b_block',
                                    material: 'plastic',
                                    depth: 20,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                        ],
                    },
                    {
                        props: {
                            layer: 'B1_b_block',
                            material: 'plastic',
                            depth: 100,
                            anchorPoint: 'left',
                            initialDepth: 0,
                            animate: true,
                            rotate: 'y',
                        },
                        children: [
                            {
                                props: {
                                    layer: 'B2_block',
                                    material: 'plastic',
                                    depth: 40,
                                    anchorPoint: 'center',
                                    initialDepth: 15,
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'B1_block',
                                    material: 'glass',
                                    depth: 51,
                                    anchorPoint: 'center',
                                    initialDepth: 40,
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'Bstone_1_block',
                                    material: 'plastic',
                                    depth: 120,
                                    anchorPoint: 'center',
                                    initialDepth: 60,
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'B3_block',
                                    material: 'glass',
                                    depth: 70,
                                    initialDepth: 40,
                                    anchorPoint: 'center',
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'B4_block',
                                    material: 'plastic',
                                    depth: 170,
                                    anchorPoint: 'center',
                                    initialDepth: 60,
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'B5_block',
                                    material: 'plastic',
                                    depth: 100,
                                    anchorPoint: 'center',
                                    initialDepth: 65,
                                    animate: true,
                                    rotate: 'y',
                                },
                                children: [],
                            },
                        ],
                    },
                ],
            },
        ],
    },
];

/**
 * Densità della mesh (`detail`, README §3): numero di segmenti sulla larghezza del `viewBox`, 60..2400, default 600.
 * Più basso ⇒ meno triangoli e curve sfaccettate. Vale per tutte le varianti (sono costruite da questo schema).
 */
const detail = 400;

/**
 * Override per layer, es. `{ sign: 300 }` per alleggerire un layer piccolo.
 *
 * @type {Record<string, number>}
 */
const detailByLayer = {};

/**
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
export const mob_01_gpu_schema = withDetail({
    shape: schema,
    detail,
    byLayer: detailByLayer,
});
