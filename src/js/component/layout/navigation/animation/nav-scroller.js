import { outerHeight } from '@mobCoreUtils';
import { MobSmoothScroller } from '@mobMotionPlugin';
import { navigationStore } from '@stores/navigation';

let currentPercent = 0;

/**
 * @param {object} params
 * @param {HTMLElement} params.root
 * @returns {{ scrollNavigationToTop: () => void; refreshScroller: () => void }}
 */
export const initNavigationScroller = ({ root }) => {
    const screenEl = /** @type {HTMLElement} */ (
        root.querySelector('.js-nav-col')
    );
    const scrollerEl = /** @type {HTMLElement} */ (
        root.querySelector('.js-nav-scroll')
    );
    const percentEl =
        /**
        @type {HTMLElement}
        */
        (root.querySelector('.js-nav-percent'));
    const setDelay = 200;

    /**
     * Initialize Scroller.
     */
    const navScroller = new MobSmoothScroller({
        screen: screenEl,
        scroller: scrollerEl,
        direction: 'vertical',
        drag: true,
        scopedEvent: true,
        syncTab: true,
        fixedTab: false,
        syncArrow: true,
        arrowThreshold: 200,
        breakpoint: 'tablet',
        onUpdate: ({ percent }) => {
            const { navigationIsOpen } = navigationStore.get();
            if (!navigationIsOpen) return;

            currentPercent = Math.round(percent) / 100;
            percentEl.style.transform = `translateZ(0) scaleX(${currentPercent})`;
        },
    });

    navScroller.init();

    /**
     * Align menu to current active main section label
     */
    navigationStore.watch('activeNavigationSection', (section) => {
        const currentSection = /** @type {HTMLElement} */ (
            document.querySelector(
                `[data-sectionname='${CSS.escape(section)}']`
            )
        );

        if (!currentSection) return;

        const header = /** @type {HTMLElement} */ (
            document.querySelector('.js-header')
        );
        const footer = /** @type {HTMLElement} */ (
            document.querySelector('.js-footer')
        );
        const navHeight = outerHeight(scrollerEl);
        const headerHeight = outerHeight(header);
        const footerHeight = outerHeight(footer);
        const percent =
            (100 * currentSection.offsetTop) /
            (navHeight - window.innerHeight + headerHeight + footerHeight);

        const maxValue = percent;

        setTimeout(() => {
            const navIsOpen = navigationStore.getProp('navigationIsOpen');
            if (navIsOpen) return;

            navScroller.set(maxValue);
        }, 400);
    });

    /**
     * Open/close nav.
     */
    navigationStore.watch('navigationIsOpen', (val) => {
        if (val) {
            percentEl.style.transform = `translateZ(0) scaleX(${currentPercent})`;
            return;
        }

        percentEl.style.transform = `translateZ(0) scaleX(0)`;
    });

    return {
        scrollNavigationToTop: () => {
            setTimeout(() => {
                void navScroller.move(0).catch(() => {});

                /**
                 * Reset active section to scroll.
                 */
                percentEl.style.transform = `translateZ(0) scaleX(0)`;
            }, setDelay);
        },
        refreshScroller: () => {
            navScroller.refresh();
        },
    };
};
