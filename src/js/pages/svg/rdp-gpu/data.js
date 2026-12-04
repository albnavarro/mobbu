import { withDetail } from '@commonComponent/move-3d-gpu/utils';

/**
 * Same tree of `../rdp/data.js` without the shadow layers (`rdp_no_shadow.svg`): every node references an svg layer id
 * instead of a dom component.
 *
 * Materials: letters and pieces `plastic`, fills matte. The wireframe variant (`./data-wireframe.js`) is built from
 * this schema: every value except the wireframe lives here.
 *
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
const schema = [
    {
        props: { depth: 200, anchorPoint: 'center', animate: true },
        children: [
            {
                props: {
                    layer: 'letter_d',
                    material: 'plastic',
                    depth: 100,
                    anchorPoint: 'center',
                    animate: true,
                    extrude: 2000,
                },
                children: [
                    {
                        props: {
                            layer: 'letter_d_pieces',
                            material: { preset: 'plastic' },
                            depth: 40,
                            anchorPoint: 'center',
                            animate: true,
                        },
                        children: [],
                    },
                    {
                        props: {
                            layer: 'letter_d_fill',
                            depth: 100,
                            anchorPoint: 'center',
                            animate: true,
                        },
                        children: [],
                    },
                    {
                        props: {
                            layer: 'letter_r',
                            material: 'plastic',
                            depth: -100,
                            initialDepth: -1,
                            anchorPoint: 'right',
                            rotate: 'y',
                            animate: true,
                            extrude: 100,
                        },
                        children: [
                            {
                                props: {
                                    layer: 'letter_r_pieces',
                                    material: { preset: 'plastic' },
                                    depth: 20,
                                    anchorPoint: 'center',
                                    animate: true,
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'letter_r_fill',
                                    depth: 30,
                                    initialDepth: 30,
                                    anchorPoint: 'center',
                                    animate: true,
                                },
                                children: [],
                            },
                        ],
                    },
                    {
                        props: {
                            layer: 'letter_p',
                            material: 'plastic',
                            depth: -100,
                            initialDepth: 0,
                            anchorPoint: 'left',
                            animate: true,
                            rotate: 'y',
                            extrude: 100,
                        },
                        children: [
                            {
                                props: {
                                    layer: 'letter_p_pieces',
                                    material: { preset: 'plastic' },
                                    depth: 20,
                                    anchorPoint: 'center',
                                    animate: true,
                                },
                                children: [],
                            },
                            {
                                props: {
                                    layer: 'letter_p_fill',
                                    depth: 30,
                                    initialDepth: 20,
                                    anchorPoint: 'center',
                                    animate: true,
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
 * Override per layer, es. `{ letter_p_pieces: 300 }` per alleggerire un layer piccolo.
 *
 * @type {Record<string, number>}
 */
const detailByLayer = {};

/**
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
export const rdp_gpu_schema = withDetail({
    shape: schema,
    detail,
    byLayer: detailByLayer,
});
