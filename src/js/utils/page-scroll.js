import { MobJs } from '@mobJs';
import {
    FreezeMobPageScroll,
    InitMobPageScroll,
    UnFreezeAndUpdateMobPageScroll,
} from '@mobMotionPlugin';
import {
    DestroyMobPageScroll,
    enablePreventScroll,
    getActiveStateScroll,
} from '../mob/mob-motion/plugin/page-scroll/page-scroller';
import { MobCore } from '@mobCore';
import { MobMotionCore } from '@mobMotion';

let shouldFreezePageScroll = false;

const routeShouldNotUsePageScroll = new Set(['scrollerN0', 'scrollerN1']);

export const usePageScroll = () => {
    const rootElement = /** @type {HTMLElement} */ (
        document.querySelector('#root')
    );

    if (!rootElement) return;
    if (MobMotionCore.mq('min', 'tablet')) InitMobPageScroll({ rootElement });

    MobJs.mainStore.watch('beforeRouteChange', () => {
        FreezeMobPageScroll();
        enablePreventScroll();
    });

    MobJs.mainStore.watch('afterRouteChange', () => {
        const currentRoute = MobJs.getActiveRoute()?.route;
        shouldFreezePageScroll = routeShouldNotUsePageScroll.has(currentRoute);

        /**
         * SmoothScroll freeze/unfreeze Page scroll. Use 10 frame delay to deactivate page-scroll in case is needed.
         */
        MobCore.useFrameIndex(() => {
            /**
             * Come from route without page-scroll active And current route should not use page-scroll.
             */
            if (shouldFreezePageScroll) {
                DestroyMobPageScroll();
                return;
            }

            const shouldInitialize =
                !getActiveStateScroll() && MobMotionCore.mq('min', 'tablet');

            /**
             * Come from route that use page-scroll and current route use too.
             */
            if (shouldInitialize) InitMobPageScroll({ rootElement });
            UnFreezeAndUpdateMobPageScroll();
        }, 30);
    });
};
