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
                content: 'Variant',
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
 * state and passes the active schema to Move3DGPU (which rebuilds the scene when `shape` changes).
 *
 * @type {MobComponent<Move3DGpuVariants>}
 */
export const Move3DGpuVariantsFunction = ({
    getSelfProxi,
    delegateEvents,
    bindEffect,
    bindProps,
}) => {
    const proxi = getSelfProxi();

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
                            proxi.move3dProps
                        )
                    ),
                    bindProps(
                        /**
                        @returns {ReturnBindProps<Move3DGPUType>}
                        */
                        () => ({
                            shape:
                                proxi.variants[proxi.activeVariant]?.shape ??
                                [],
                        })
                    ),
                ],
            },
        ],
    });
};
