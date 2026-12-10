/**
 * Plugin `MobHorizontalScroller`: una riga di colonne scorre in orizzontale mentre la pagina scorre in verticale
 * (pin + scrollTrigger interno). Gira NEL BROWSER (viewport 1280×800).
 *
 * Spec: nessuna doc del sito; intento dal modulo src/js/mob/mob-motion/plugin/horizontal-scroller/js/ (+ commenti di
 * type.d.ts, esempio resources/example.html.test) e dall'uso nell'app (pagina horizontal-scroller):
 * - larghezza totale = somma delle colonne; trigger e root alti quanto la larghezza (lo scroll verticale disponibile);
 * - la riga trasla da 0 a −(larghezza − schermo) mentre la pagina va da "top del trigger in cima" a "top del trigger
 *   + larghezza − schermo";
 * - `onTick` con valore e percentuale (invertita con `reverse`), onEnter/onLeave/…, `useSticky` al posto del pin,
 *   `useDrag` (trascinare la riga scorre la pagina, click annullato oltre `threshold`), breakpoint, `destroy` che
 *   ripulisce tutto.
 *
 * Geometria: 1000px di spazio sopra la root, 4 colonne da 1000px → larghezza 4000, corsa orizzontale 2720 su 3200px di
 * scroll verticale (da 1000 a 4200). Sotto la root 6000px di spazio: dopo destroy (root senza altezza) ogni posizione
 * usata resta raggiungibile.
 */
import { MobHorizontalScroller } from '@mobMotionPlugin';
import { test, eq, ok, close, done } from '../../../infra/browser-harness.js';
import {
    stage,
    frames,
    scrollToY,
    waitFor,
} from '../../../infra/mob-motion-dom.js';

/**
 * Listener `resize` attivi sulla finestra (MobCore ne tiene uno solo finché c'è almeno un `useResize`). Contati prima
 * di qualsiasi `useResize` di questo file.
 */
let resizeListeners = 0;
const { addEventListener, removeEventListener } = window;
window.addEventListener = function (type, ...rest) {
    if (type === 'resize') resizeListeners++;
    return addEventListener.call(this, type, ...rest);
};
window.removeEventListener = function (type, ...rest) {
    if (type === 'resize') resizeListeners--;
    return removeEventListener.call(this, type, ...rest);
};

const root = stage('');
const START = 1000;
const WIDTH = 4000;
const RANGE = WIDTH - 1280;
const END = START + WIDTH - 800;

const setup = () => {
    root.innerHTML = `
        <div style="height:${START}px"></div>
        <div class="hs-root">
            <div class="hs-container">
                <div class="hs-row">
                    ${[1, 2, 3, 4]
                        .map(
                            (i) =>
                                `<section class="hs-column" style="width:1000px" ${i === 2 ? 'data-shadow="second"' : ''}><a href="#c${i}" class="hs-link">${i}</a></section>`
                        )
                        .join('')}
                </div>
                <div class="hs-trigger"></div>
            </div>
        </div>
        <div style="height:6000px"></div>`;
    return {
        mainRoot: /** @type {HTMLElement} */ (root.querySelector('.hs-root')),
        row: /** @type {HTMLElement} */ (root.querySelector('.hs-row')),
        trigger: /** @type {HTMLElement} */ (root.querySelector('.hs-trigger')),
        link: /** @type {HTMLElement} */ (root.querySelector('.hs-link')),
    };
};

/** @param {Partial<import('../../../../src/js/mob/mob-motion/plugin/horizontal-scroller/js/type').MobHorizontalScroller>} [options] */
const create = async (options = {}) => {
    const instance = new MobHorizontalScroller({
        root: '.hs-root',
        container: '.hs-container',
        row: '.hs-row',
        column: '.hs-column',
        trigger: '.hs-trigger',
        ...options,
    });
    instance.init();
    await frames(5);
    return instance;
};

/** @param {HTMLElement} row */
const rowX = (row) => {
    const match = row.style.transform.match(/translateX\((-?[\d.]+)px\)/);
    return match ? Number(match[1]) : 0;
};

/** @param {any} instance */
const destroy = async (instance) => {
    instance.destroy();
    await frames(5);
    await scrollToY(0);
};

// Primo test: prima di qualsiasi istanza nessun useResize è attivo.
await test('destroy: nessun listener resize rimasto (l’istanza non resta registrata a useResize)', async () => {
    await scrollToY(0);
    setup();
    eq(resizeListeners, 0, 'prima');
    const instance = await create();
    ok(resizeListeners > 0, 'durante');
    await destroy(instance);
    eq(resizeListeners, 0, 'dopo destroy');
});

await test('init: larghezza = somma delle colonne; trigger, root e riga dimensionati; CSS aggiunto; afterInit', async () => {
    await scrollToY(0);
    const { mainRoot, row, trigger } = setup();
    let afterInit = 0;
    const instance = await create({ afterInit: () => afterInit++ });
    eq(trigger.style.height, `${WIDTH}px`);
    eq(mainRoot.style.height, `${WIDTH}px`);
    eq(row.style.width, `${WIDTH}px`);
    ok(mainRoot.querySelector('.scroller-style style'), 'style generato');
    eq(getComputedStyle(row).display, 'flex', 'CSS della riga');
    eq(afterInit, 1);
    await destroy(instance);
});

await test('scroll verticale → traslazione orizzontale lineare, da 0 a −(larghezza − schermo)', async () => {
    await scrollToY(0);
    const { row } = setup();
    /** @type {any[]} */
    const ticks = [];
    const instance = await create({ onTick: (data) => ticks.push(data) });
    await scrollToY(START - 200);
    eq(rowX(row), 0, 'prima');
    await scrollToY(START + (END - START) / 4);
    close(rowX(row), -RANGE / 4, 1, '25%');
    await scrollToY(START + (END - START) / 2);
    close(rowX(row), -RANGE / 2, 1, '50%');
    const tick = ticks.at(-1);
    close(tick.value, -RANGE / 2, 1, 'onTick value');
    eq(tick.percent, 50, 'onTick percent');
    await scrollToY(END + 300);
    close(rowX(row), -RANGE, 1, 'dopo');
    eq(ticks.at(-1).percent, 100);
    await destroy(instance);
});

await test('reverse: traslazione invertita (parte da −corsa e torna a 0); percent resta l’avanzamento', async () => {
    await scrollToY(0);
    const { row } = setup();
    /** @type {any[]} */
    const ticks = [];
    const instance = await create({
        reverse: true,
        onTick: (data) => ticks.push(data),
    });
    await scrollToY(START + (END - START) / 4);
    close(rowX(row), -RANGE * 0.75, 1, '25%');
    eq(ticks.at(-1).percent, 25);
    await scrollToY(END + 300);
    close(rowX(row), 0, 1, 'fine');
    eq(ticks.at(-1).percent, 100);
    await destroy(instance);
});

await test('useSticky: stessa traslazione senza pin (riga sticky)', async () => {
    await scrollToY(0);
    const { row } = setup();
    const instance = await create({ useSticky: true });
    eq(getComputedStyle(row).position, 'sticky');
    await scrollToY(START + (END - START) / 2);
    close(rowX(row), -RANGE / 2, 1, '50%');
    await scrollToY(END + 300);
    close(rowX(row), -RANGE, 1, 'fine');
    await destroy(instance);
});

await test('onEnter, onLeave, onEnterBack, onLeaveBack nell’ordine dello scroll (all’init uno: la posizione)', async () => {
    await scrollToY(0);
    setup();
    /** @type {string[]} */
    const calls = [];
    const instance = await create({
        onEnter: () => calls.push('enter'),
        onLeave: () => calls.push('leave'),
        onEnterBack: () => calls.push('enterBack'),
        onLeaveBack: () => calls.push('leaveBack'),
    });
    for (const y of [START + 500, END + 300, START + 500, 0])
        await scrollToY(y);
    // All'init uno solo, che descrive la posizione (prima → onLeaveBack): doc di scrollTrigger.
    eq(calls.join(','), 'leaveBack,enter,leave,enterBack,leaveBack');
    await destroy(instance);
});

await test('useDrag: trascinare la riga scorre la pagina; click annullato dopo un drag oltre 30px', async () => {
    await scrollToY(0);
    const { row, link } = setup();
    const instance = await create({ useDrag: true });
    eq(link.getAttribute('draggable'), 'false', 'link non trascinabili');
    await scrollToY(2000);
    row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    for (let i = 0; i < 4; i++) {
        row.dispatchEvent(
            new MouseEvent('mousemove', { movementX: -25, bubbles: true })
        );
        await frames(2);
    }
    row.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await frames(3);
    eq(window.scrollY, 2100, 'trascinata verso sinistra = avanti');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    eq(click.defaultPrevented, true, 'click annullato');
    await destroy(instance);
});

await test('useDrag fuori dalla zona del pin: il drag non scorre la pagina', async () => {
    await scrollToY(0);
    const { row } = setup();
    const instance = await create({ useDrag: true });
    row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    row.dispatchEvent(
        new MouseEvent('mousemove', { movementX: -100, bubbles: true })
    );
    row.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await frames(5);
    eq(window.scrollY, 0);
    await destroy(instance);
});

await test('refresh dopo che le colonne cambiano: nuove dimensioni e nuova corsa', async () => {
    await scrollToY(0);
    const { row, trigger } = setup();
    const instance = await create();
    for (const column of root.querySelectorAll('.hs-column'))
        /** @type {HTMLElement} */ (column).style.width = '1200px';
    instance.refresh();
    await frames(5);
    eq(trigger.style.height, '4800px');
    await scrollToY(START + 4800 - 800 + 300);
    close(rowX(row), -(4800 - 1280), 1, 'nuova fine');
    await destroy(instance);
});

await test('fuori dal breakpoint: niente dimensioni, niente traslazione', async () => {
    await scrollToY(0);
    const { mainRoot, row } = setup();
    const instance = await create({ queryType: 'max', breakpoint: 'desktop' });
    eq(mainRoot.style.height, '');
    await scrollToY(START + 1000);
    eq(row.style.transform, '');
    await destroy(instance);
});

await test('destroy: dimensioni, transform, CSS e link ripuliti; afterDestroy; lo scroll non muove più la riga', async () => {
    await scrollToY(0);
    const { mainRoot, row, trigger, link } = setup();
    let afterDestroy = 0;
    const instance = await create({
        useDrag: true,
        afterDestroy: () => afterDestroy++,
    });
    await scrollToY(START + 1000);
    instance.destroy();
    await waitFor(() => afterDestroy === 1, { label: 'afterDestroy' });
    eq(trigger.style.height, '');
    eq(mainRoot.style.height, '');
    eq(row.style.width, '');
    eq(row.style.transform, '');
    eq(mainRoot.querySelector('.scroller-style'), null, 'CSS tolto');
    eq(link.getAttribute('draggable'), null);
    await scrollToY(START + 1500);
    eq(row.style.transform, '');
    await scrollToY(0);
});

done();
