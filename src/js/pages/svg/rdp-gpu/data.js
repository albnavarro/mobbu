/**
 * Same tree of `../rdp/data.js` without the shadow layers (`rdp_no_shadow.svg`): every node references an svg layer id
 * instead of a dom component.
 *
 * Materials test: letters `metal`, pieces iridescent `glass`, fills matte.
 *
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
export const rdp_gpu_schema = [
    {
        props: { depth: 200, anchorPoint: 'center', animate: true },
        children: [
            {
                props: {
                    layer: 'letter_d',
                    material: 'metal',
                    depth: 100,
                    anchorPoint: 'center',
                    animate: true,
                    extrude: 2000,
                },
                children: [
                    {
                        props: {
                            layer: 'letter_d_pieces',
                            material: { preset: 'glass', iridescence: 0.6 },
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
                            material: 'metal',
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
                                    material: {
                                        preset: 'glass',
                                        iridescence: 0.6,
                                    },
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
                                    initialDepth: 1,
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
                            material: 'metal',
                            depth: 100,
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
                                    material: {
                                        preset: 'glass',
                                        iridescence: 0.6,
                                    },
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
                                    initialDepth: 1,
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
