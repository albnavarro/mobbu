/**
 * @import {MobComponent} from '@mobJsType'
 * @import {RouteLoader} from './type'
 */

import { htmlObject, MobJs } from '@mobJs';
import { MobTween } from '@mobMotion';

/**
@type {MobComponent<RouteLoader>}
*/
export const RouteLoaderFunction = ({
    onMount,
    getSelfProxi,
    bindEffect,
    addMethod,
}) => {
    const proxi = getSelfProxi();

    addMethod('skip', () => {
        proxi.skip = false;
    });

    onMount(({ element }) => {
        proxi.isDisable = true;

        let tweenOut = MobTween.createTimeTween({
            data: { opacity: 1, scale: 1 },
            duration: 500,
        });

        tweenOut.subscribe(({ opacity, scale }) => {
            element.style.opacity = opacity;
            element.style.transform = `scale(${scale})`;
        });

        /**
         * Id of the last navigation. A new navigation during the fade-out reuses the tween: its Promise then resolves
         * for the new run, so the fade-out of the previous navigation must not disable the loader.
         */
        let navigationId = 0;

        const unsubscribeBeforeRouteChange = MobJs.beforeRouteChange(
            async () => {
                navigationId++;
                if (proxi.skip) return;
                proxi.isDisable = false;

                await tweenOut.set({ opacity: 1 });
                tweenOut.goTo({ scale: 1 });
            }
        );

        const unsubScribeAfterRouteChange = MobJs.afterRouteChange(async () => {
            const currentNavigationId = navigationId;

            try {
                await tweenOut.goTo({ opacity: 0, scale: 0.9 });
            } catch (error) {
                console.log(error);
            }

            if (currentNavigationId !== navigationId) return;
            proxi.isDisable = true;
        });

        return () => {
            tweenOut.destroy();
            // @ts-ignore
            tweenOut = null;
            unsubscribeBeforeRouteChange();
            unsubScribeAfterRouteChange();
        };
    });

    return htmlObject({
        className: 'c-loader center-viewport',
        modules: bindEffect({
            toggleClass: { disable: () => proxi.isDisable },
        }),
    });
};
