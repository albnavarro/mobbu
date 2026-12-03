/**
 * @import {
 *   BindEffect,
 *   DelegateEvents,
 *   MobComponent,
 *   ProxiSelfState,
 *   ReturnBindProps
 * } from '@mobJsType'
 * @import {Move3DGpuVariants} from './type'
 * @import {Move3DGPUType} from '@commonComponent/move-3d-gpu/type'
 */

import { htmlObject, MobJs } from '@mobJs';
import { Move3DGPU } from '@commonComponent/move-3d-gpu/definition';
import { DetailOffcanvas } from '@commonComponent/detail-off-canvas/definition';
import {
    DEFAULT_AMBIENT,
    DEFAULT_ENVIRONMENT_INTENSITY,
    DEFAULT_LIGHT_DIRECTION,
} from '@commonComponent/move-3d-gpu/gpu/materials';

/**
 * One button per variant, the active one highlighted.
 *
 * @param {object} params
 * @param {DelegateEvents} params.delegateEvents
 * @param {BindEffect<Move3DGpuVariants>} params.bindEffect
 * @param {ProxiSelfState<Move3DGpuVariants>} params.proxi
 * @returns {HTMLElement}
 */
const getControls = ({ delegateEvents, bindEffect, proxi }) => {
    return htmlObject({
        tag: 'li',
        className: 'controls-item',
        content: [
            {
                tag: 'p',
                className: 'controls-label',
                content: 'Variations',
            },
            ...proxi.variants.map(({ label }, index) => ({
                tag: 'button',
                className: 'controls-button',
                attributes: { type: 'button' },
                modules: [
                    delegateEvents({
                        click: () => {
                            proxi.activeVariant = index;
                        },
                    }),
                    bindEffect({
                        toggleClass: {
                            active: () => proxi.activeVariant === index,
                        },
                    }),
                ],
                content: label,
            })),
        ],
    });
};

/**
 * Move3DGPU with a variant switcher in the side panel: the page props are static, this component owns the reactive
 * state and passes the active schema to Move3DGPU (which rebuilds the scene when `shape` changes). Bound to
 * `themeStore`: the theme goes to Move3DGPU, so the color functions of the schemas (e.g. the wireframe color) follow it.
 *
 * @type {MobComponent<Move3DGpuVariants>}
 */
export const Move3DGpuVariantsFunction = ({
    getSelfProxi,
    getBoundedProxi,
    delegateEvents,
    bindEffect,
    bindProps,
}) => {
    const proxi = getSelfProxi();
    const boundedProxi = getBoundedProxi();

    /**
     * Props bound per variant: kept out of the static props (one source per prop), the values here are the fallback.
     */
    const {
        shadow: baseShadow = { enabled: false },
        ambient: baseAmbient = DEFAULT_AMBIENT,
        lightDirection: baseLightDirection = DEFAULT_LIGHT_DIRECTION,
        environmentIntensity:
            baseEnvironmentIntensity = DEFAULT_ENVIRONMENT_INTENSITY,
        ...staticProps
    } = proxi.move3dProps;

    return htmlObject({
        content: [
            {
                component: DetailOffcanvas,
                content: getControls({ delegateEvents, bindEffect, proxi }),
            },
            {
                component: Move3DGPU,
                modules: [
                    MobJs.staticProps(
                        /** @type {Partial<Move3DGPUType['props']>} */ (
                            staticProps
                        )
                    ),
                    bindProps(
                        /**
                        @returns {ReturnBindProps<Move3DGPUType>}
                        */
                        () => {
                            const variant = proxi.variants[proxi.activeVariant];

                            const light = variant?.light ?? {};

                            return {
                                shape: variant?.shape ?? [],
                                theme: boundedProxi.theme,
                                shadow: variant?.shadow ?? baseShadow,
                                ambient: light.ambient ?? baseAmbient,
                                lightDirection:
                                    light.lightDirection ?? baseLightDirection,
                                environmentIntensity:
                                    light.environmentIntensity ??
                                    baseEnvironmentIntensity,
                            };
                        }
                    ),
                ],
            },
        ],
    });
};
