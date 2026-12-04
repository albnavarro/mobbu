import { htmlObject, MobJs } from '@mobJs';
import { linksScroller } from './animation/links-scroller';
import { MobCore } from '@mobCore';

/**
 * @import {MobComponent} from '@mobJsType'
 */

/**
 * @param {number} index
 * @returns {string}
 */
const getCounter = (index) => (index < 10 ? `0${index}` : String(index));

/**
 * @param {number} index
 * @returns {string}
 */
const getItemClass = (index) => {
    return `link index-${index} ${index % 2 ? 'is-odd' : 'is-even'} `;
};

/**
@type {MobComponent<import('./type').LayoutLinks>}
*/
export const LayoutLinksFunction = ({
    setRef,
    getRef,
    onMount,
    bindEffect,
    getSelfProxi,
    delegateEvents,
}) => {
    const proxi = getSelfProxi();

    /**
    @type {() => void}
    */
    let destroy;

    /**
    @type {() => void}
    */
    let refresh;

    onMount(() => {
        const { screenElement, scrollerElement } = getRef();
        ({ destroy, refresh } = linksScroller({
            screenElement,
            scrollerElement,
            hideControls: (value) => {
                proxi.showControls = value;
            },
        }));

        /**
         * Update scroller dimensione ( when nom items is < window.innerWidth ).
         */
        MobCore.useNextLoop(() => {
            refresh();
        });

        /**
         * Stagger start later, so show path in background later.
         */
        setTimeout(() => {
            /**
             * Here proxi can be destroyed;
             */
            if (!('isMounted' in proxi)) return;

            proxi.isMounted = true;
        }, 500);

        return () => {
            destroy?.();
            destroy = () => {};
            refresh = () => {};
        };
    });

    /**
     * Empty bottom row
     */
    const bottonRow = {
        className: 'grid-bottom',
        modules: bindEffect({
            toggleClass: {
                active: () => proxi.isMounted,
            },
        }),
    };

    /**
     * Big title on background
     */
    const backgroundTitle = {
        className: 'title',
        modules: bindEffect({
            toggleClass: {
                'is-visible': () => proxi.isMounted,
            },
        }),
        content: {
            tag: 'h1',
            className: 'title-big',
            content: proxi.title,
        },
    };

    /**
     * Scroller items
     */
    const items = proxi.items.map((item, index) => {
        /**
         * Optional label, static (not reactive).
         */
        const label = item.label?.trim() ?? '';

        return htmlObject({
            tag: 'li',
            className: 'item',
            content: {
                tag: 'button',
                className: getItemClass(index),
                attributes: { type: 'button', role: 'link' },
                modules: [
                    delegateEvents({
                        click: () => {
                            MobJs.loadUrl({ url: item.url });
                        },
                    }),
                    bindEffect({
                        toggleClass: {
                            active: () => proxi.isMounted,
                        },
                    }),
                ],
                content: [
                    {
                        tag: 'span',
                        className: `counter index-${index}`,
                        content: getCounter(index),
                    },
                    {
                        tag: 'span',
                        className: `index-${index}`,
                        content: item.title,
                    },
                    ...(label.length > 0
                        ? [
                              {
                                  tag: 'span',
                                  className: `item-label`,
                                  content: label,
                              },
                          ]
                        : []),
                ],
            },
        });
    });

    /**
     * Scroller block
     */
    const scrollerBlock = {
        className: 'scrollable-element',
        modules: [
            setRef('scrollerElement'),
            bindEffect({
                toggleClass: {
                    'use-drag-cursor': () => proxi.showControls,
                },
            }),
        ],
        content: {
            tag: 'ul',
            className: 'items',
            content: items,
        },
    };

    return htmlObject({
        className: 'l-links',
        content: [
            {
                className: 'top',
                content: {
                    className: 'top-title',
                    modules: bindEffect({
                        toggleClass: {
                            'is-visible': () => proxi.isMounted,
                        },
                    }),
                    content: proxi.title,
                },
            },
            {
                className: 'grid',
                content: [
                    {
                        className: 'grid-item',
                        modules: setRef('screenElement'),
                        content: [bottonRow, backgroundTitle, scrollerBlock],
                    },
                    {
                        tag: 'h2',
                        className: 'scroll-label',
                        modules: bindEffect({
                            toggleClass: {
                                active: () => proxi.showControls,
                            },
                        }),
                        content: 'Scroll or drag',
                    },
                ],
            },
        ],
    });
};
