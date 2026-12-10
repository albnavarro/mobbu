/**
 * Helper condivisi dai test di `MobSmoothScroller` (smooth-scroller.test.js, smooth-scroller-options.test.js). Gira NEL
 * BROWSER.
 *
 * Geometria: screen 800×400, contenuto 2000 di altezza → corsa 1600. Eventi sintetici sul contenuto, che risalgono
 * alla finestra (dove ascolta MobCore); rotella come Chrome reale (`wheelDeltaY` = −1.2 × `deltaY`).
 */
import { MobSmoothScroller } from '@mobMotionPlugin';
import { frames, stage, waitFor } from '../../../infra/mob-motion-dom.js';

export const root = stage('');

/**
 * @param {{ direction?: 'vertical' | 'horizontal'; size?: number }} [options]
 */
export const setup = ({ direction = 'vertical', size = 2000 } = {}) => {
    root.innerHTML =
        direction === 'vertical'
            ? `<div class="screen" tabindex="0" style="position:relative;width:800px;height:400px;overflow:hidden">
                 <div class="scroller" style="position:relative;height:${size}px"><a href="#x" class="link">link</a></div>
               </div>
               <div class="outside" style="height:200px"></div>`
            : `<div class="screen" tabindex="0" style="position:relative;width:800px;height:400px;overflow:hidden">
                 <div class="scroller" style="position:relative;width:${size}px;height:400px"></div>
               </div>
               <div class="outside" style="height:200px"></div>`;
    return {
        screen: /** @type {HTMLElement} */ (root.querySelector('.screen')),
        scroller: /** @type {HTMLElement} */ (root.querySelector('.scroller')),
        outside: /** @type {HTMLElement} */ (root.querySelector('.outside')),
    };
};

/**
 * Uno scatto di rotella su `target`.
 *
 * @param {Element} target
 * @param {{ y?: number; x?: number }} [delta] - In scatti (±1 = 100px).
 */
export const wheel = (target, { y = 1, x = 0 } = {}) => {
    const event = new WheelEvent('wheel', {
        deltaY: 100 * y,
        wheelDeltaY: -120 * y,
        deltaX: 100 * x,
        wheelDeltaX: -120 * x,
        bubbles: true,
        cancelable: true,
    });
    target.dispatchEvent(event);
    return event;
};

/**
 * Valore finale dello scroll (transform senza translate3d, lerp fermo).
 *
 * @param {HTMLElement} scroller
 */
export const settledValue = async (scroller) => {
    await waitFor(() => /^translate[XY]\(/.test(scroller.style.transform), {
        label: `scroller fermo (${scroller.style.transform})`,
        timeout: 5000,
    });
    const match = scroller.style.transform.match(
        /translate[XY]\((-?[\d.]+)px\)/
    );
    return match ? -Number(match[1]) : Number.NaN;
};

/**
 * Attende che il moto parta e si fermi; restituisce lo scroll finale (px, positivo).
 *
 * @param {HTMLElement} scroller
 */
export const moved = async (scroller) => {
    await waitFor(() => /translate3d/i.test(scroller.style.transform), {
        label: 'moto partito',
    });
    return settledValue(scroller);
};

/**
 * @param {import('../../../../src/js/mob/mob-motion/plugin/smooth-scroller/type').MobSmoothScroller} options
 */
export const create = async (options) => {
    const instance = new MobSmoothScroller(options);
    instance.init();
    await frames(5);
    return instance;
};
