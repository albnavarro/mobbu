/**
 * Pin e marker di scrollTrigger: l'elemento resta fermo sullo schermo nel range (come position: sticky), viene avvolto
 * in `.pin-wrapper > .pin` e riposizionato dopo; i marker start/end sono aggiunti al body. destroy ripristina il DOM.
 * Gira NEL BROWSER con scroll reale della finestra (viewport 1280×800).
 *
 * Geometria: elemento alto 200px a 2000px nel flusso; start 'bottom +50vh' (top dell'elemento a metà schermo →
 * scrollY 1600), end 'top' (top dell'elemento sul bordo alto → scrollY 2000).
 *
 * Spec: docs/data/mob-motion/scroll-trigger.json ("pin props", "marker"), docs/snippets/mob-motion/scroll-trigger-pin.js,
 * scroll-trigger-marker.js; src/js/todo/test-concept/MOB-MOTION.md §5 "Browser".
 */
import { MobScroll } from '@mobMotion';
import { test, eq, ok, done } from '../../infra/browser-harness.js';
import {
    stage,
    frames,
    scrollToY,
    scrollGradually,
} from '../../infra/mob-motion-dom.js';

const root = stage(`<div class="page">
    <div style="height:2000px"></div>
    <div class="item" style="height:200px;width:200px"></div>
    <div style="height:4000px"></div>
</div>`);
const item = /** @type {HTMLElement} */ (root.querySelector('.item'));

/** Top dell'elemento rispetto allo schermo, arrotondato. */
const top = () => Math.round(item.getBoundingClientRect().top);

/** @param {Record<string, any>} [options] */
const create = (options = {}) => {
    const instance = MobScroll.createScrollTrigger({
        item,
        start: 'bottom +50vh',
        end: 'top',
        pin: true,
        ...options,
    });
    instance.init();
    return instance;
};

await test('pin: wrapper creato, elemento fermo nel range, rilasciato dopo', async () => {
    await scrollToY(0);
    const instance = create();
    await frames(3);
    ok(item.parentElement?.classList.contains('pin'), '.pin');
    ok(
        item.parentElement?.parentElement?.classList.contains('pin-wrapper'),
        '.pin-wrapper'
    );

    // Lontano dallo start un salto è innocuo; vicino si scorre a velocità realistica: il pin si attiva in anticipo in
    // base alla velocità dello scroll (anticipatePinOnLoad, doc "pin props").
    await scrollToY(1300, { scrollEnd: true });
    /** @type {Record<number, number>} */
    const tops = {};
    for (const y of [1500, 1700, 1800, 1900, 2100, 2200]) {
        await scrollGradually(y);
        tops[y] = top();
    }
    eq(tops[1500], 500, 'prima: segue lo scroll');
    eq(tops[1700], 400, 'dentro: fermo a metà schermo');
    eq(tops[1800], 400, 'dentro');
    eq(tops[1900], 400, 'dentro');
    eq(tops[2100], 300, 'dopo: riprende a scorrere dal punto di rilascio');
    eq(tops[2200], 200, 'dopo');

    await scrollGradually(1800);
    eq(top(), 400, 'risalendo: di nuovo fermo');
    await scrollGradually(1500);
    eq(top(), 500, 'risalendo: rilasciato prima dello start');
    await scrollToY(1000, { scrollEnd: true });
    eq(top(), 1000, 'risalendo prima dello start');

    instance.destroy();
    await frames(2);
    eq(root.querySelector('.pin-wrapper'), null, 'wrapper rimosso');
    eq(
        item.parentElement,
        root.querySelector('.page'),
        'elemento al suo posto'
    );
    eq(top(), 1000, 'stessa posizione nel flusso');
});

await test('pin con forceTranspond: elemento portato nel body; destroy toglie gli stili copiati e lo rimette al suo posto', async () => {
    await scrollToY(0);
    item.style.color = 'red';
    const instance = create({ forceTranspond: true });
    await scrollToY(1300, { scrollEnd: true });
    await scrollGradually(1800);
    eq(item.closest('.pin')?.parentElement, document.body, 'pin nel body');
    ok(item.style.getPropertyValue('font-size') !== '', 'font-size copiato');
    instance.destroy();
    await frames(2);
    eq(
        item.parentElement,
        root.querySelector('.page'),
        'elemento al suo posto'
    );
    eq(item.style.getPropertyValue('font-size'), '');
    eq(item.style.getPropertyValue('padding'), '');
    eq(item.style.color, 'red', 'stile inline proprio conservato');
    eq(document.querySelector('.pin'), null);
    item.style.color = '';
});

await test('marker: start/end aggiunti al body con l’etichetta, rimossi da destroy', async () => {
    await scrollToY(0);
    const instance = MobScroll.createScrollTrigger({
        item,
        start: 'bottom +50vh',
        end: 'top',
        marker: 'my-label',
    });
    instance.init();
    await frames(3);
    const start = document.querySelector('.p-marker--start.p-marker-my-label');
    const end = document.querySelector('.p-marker--end.p-marker-my-label');
    ok(start && end, 'marker presenti');
    eq(start?.parentElement, document.body);
    eq(start?.textContent, 'start my-label');
    eq(end?.textContent, 'end my-label');
    instance.destroy();
    eq(document.querySelectorAll('.p-marker').length, 0);
});

await scrollToY(0);
done();
