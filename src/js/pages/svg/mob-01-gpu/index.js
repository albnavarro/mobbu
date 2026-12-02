import { isWebGpuAvailable } from '@commonComponent/move-3d-gpu/gpu/renderer';
import { MouseTrail } from '@commonComponent/mouse-trail/definition';
import { OnlyTablet } from '@commonComponent/only-tablet/definition';
import { updateQuickNavState } from '@commonComponent/quick-nav/utils';
import { H1Standalone } from '@commonComponent/typography/h1-standalone/definition';
import { htmlObject, MobJs } from '@mobJs';
import { MobMotionCore } from '@mobMotion';
import { loadTextContent } from '@utils/utils';
import { Move3DGpuVariants } from '@pagesComponent/svg/move-3d-gpu-variants/definition';
import { mob_01_gpu_schema } from './data';
import { mob_01_gpu_wireframe_schema } from './data-wireframe';
import { mob_01_gpu_mixed_schema } from './data-mixed';
import { mob_01_gpu_shadow_variant } from './data-shadow';
import {
    mob_01_gpu_bevel_variant,
    mob_01_gpu_bevel_wireframe_variant,
    mob_01_gpu_bevel_wireframe_prepare_variant,
    mob_01_gpu_bevel_mixed_variant,
    mob_01_gpu_bevel_mixed_prepare_variant,
} from './data-bevel';

export const mob01Gpu = async () => {
    const { data: bg } = await loadTextContent({
        source: './asset/svg/rdp.svg?v=1.3',
    });

    if (MobMotionCore.mq('max', 'medium')) {
        return htmlObject({
            content: [
                {
                    className: 'l-background-shape',
                    content: bg,
                },
                {
                    component: OnlyTablet,
                },
            ],
        });
    }

    updateQuickNavState({
        active: true,
        prevRoute: '#mob-01',
        nextRoute: '#mob-02',
        backRoute: '#svg-overview',
    });

    const title = {
        component: H1Standalone,
        modules: MobJs.staticProps(
            /** @type {import('@commonComponent/typography/h1-standalone/type').H1Standalone['props']} */ ({
                text: 'WebGPU animation: MOB01',
            })
        ),
    };

    const hasWebGpu = await isWebGpuAvailable();

    if (!hasWebGpu) {
        return htmlObject({
            tag: 'main',
            className: 'l-move-3d-gpu-page',
            content: [
                title,
                {
                    className: 'l-background-shape',
                    content: bg,
                },
                {
                    tag: 'p',
                    className: 'unsupported',
                    content: /* HTML */ `WebGPU is not supported by this
                        browser.<br />
                        <a href="#mob-01">See the svg version</a>`,
                },
            ],
        });
    }

    const { data: svg } = await loadTextContent({
        source: './asset/svg/lettering_mob_no_shadow.svg?v=0.9',
    });

    return htmlObject({
        tag: 'main',
        className: 'l-move-3d-gpu-page',
        content: [
            title,
            {
                className: 'l-background-shape',
                content: bg,
            },
            {
                component: MouseTrail,
            },
            {
                component: Move3DGpuVariants,
                modules: MobJs.staticProps(
                    /** @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariants['props']} */ ({
                        move3dProps: {
                            svg,
                            extrude: 20,
                            xDepth: 100,
                            yDepth: 30,
                            factor: 20,
                            xLimit: 20,
                            yLimit: 20,
                            drag: true,
                            perspective: 1000,
                        },
                        variants: [
                            { label: 'Color', shape: mob_01_gpu_schema },
                            {
                                label: 'Wire',
                                shape: mob_01_gpu_wireframe_schema,
                            },
                            {
                                label: 'Color/Wire',
                                shape: mob_01_gpu_mixed_schema,
                            },
                            mob_01_gpu_shadow_variant,
                            mob_01_gpu_bevel_variant,
                            mob_01_gpu_bevel_wireframe_variant,
                            mob_01_gpu_bevel_wireframe_prepare_variant,
                            mob_01_gpu_bevel_mixed_variant,
                            mob_01_gpu_bevel_mixed_prepare_variant,
                        ],
                    })
                ),
            },
        ],
    });
};
