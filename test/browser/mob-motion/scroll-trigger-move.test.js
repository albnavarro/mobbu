/**
 * ScrollTrigger collegati (`move`): un padre fissato (pin) trasla in orizzontale una riga di sezioni mentre la pagina
 * scorre in verticale; nel suo `onTick` chiama `move({ value, parentIsMoving })` sui figli, che hanno la riga come
 * `scroller` e `direction: 'horizontal'`. È lo schema dello snippet `scroll-trigger-move.js` e di
 * `plugin/horizontal-scroller` (`#initScroller`, onTick → `element.move` sui children). Gira NEL BROWSER con scroll
 * reale (viewport 1280×800).
 *
 * Geometria: 1000px di spazio, poi una riga di 5 sezioni da 1280px (6400px, alta 800px) e un trigger alto 6400px che
 * parte allo stesso top (margin-top: -800px).
 * - Padre: start con il trigger sul bordo alto (scrollY 1000), end dopo 5600px (scrollY 6600); range -(6400 − 1280) =
 *   -5120px → valore = -5120 × (scrollY − 1000) / 5600.
 * - Figlio A, all'inizio della sezione 3 (x 2560): start 'right' (bordo sinistro sul bordo destro dello schermo: padre
 *   a -1280, scrollY 2400), end 'left +50vw' (bordo sinistro a 640: padre a -1920, scrollY 3100), range 50vw = 640px.
 * - Figlio B, a 100px dall'inizio della sezione 2 (x 1380): start 'right' (padre a -100), end 'left' (padre a -1380),
 *   range 100px.
 *
 * Spec: docs/data/mob-motion/scroll-trigger.json ("move (connect instances)"), docs/snippets/mob-motion/
 * scroll-trigger-move.js; src/js/mob/mob-motion/plugin/horizontal-scroller/js/horizontal-scroller.js (~riga 1080).
 */
import { MobScroll } from '@mobMotion';
import { test, eq, done } from '../../infra/browser-harness.js';
import {
    stage,
    frames,
    scrollToY,
    scrollGradually,
} from '../../infra/mob-motion-dom.js';

const W = 1280;
const SECTIONS = 5;
const TOTAL = W * SECTIONS;

const root = stage(`
<div style="height:1000px"></div>
<div class="row" style="display:flex;width:${TOTAL}px;height:800px">
    <section style="flex:0 0 ${W}px"></section>
    <section style="flex:0 0 ${W}px">
        <div class="child-b" style="margin-left:100px;width:100px;height:100px"></div>
    </section>
    <section style="flex:0 0 ${W}px">
        <div class="child-a" style="width:100px;height:100px"></div>
    </section>
    <section style="flex:0 0 ${W}px"></section>
    <section style="flex:0 0 ${W}px"></section>
</div>
<div class="trigger" style="margin-top:-800px;height:${TOTAL}px"></div>
<div style="height:3000px"></div>`);

/** @param {string} selector */
const $ = (selector) =>
    /** @type {HTMLElement} */ (root.querySelector(selector));
const row = $('.row');
const childA = $('.child-a');
const childB = $('.child-b');

const FORCE_3D = 'translate3d(0px, 0px, 0px) ';
/** @param {HTMLElement} el */
const transform = (el) => el.style.transform.split(FORCE_3D).join('');
const rowTop = () => Math.round(row.getBoundingClientRect().top);

const childAInstance = MobScroll.createScrollTrigger({
    item: childA,
    scroller: row,
    direction: 'horizontal',
    propierties: 'x',
    range: '50vw',
    start: 'right',
    end: 'left +50vw',
});

const childBInstance = MobScroll.createScrollTrigger({
    item: childB,
    scroller: row,
    direction: 'horizontal',
    propierties: 'x',
    range: '100px',
    start: 'right',
    end: 'left',
});

/** @type {{ value: number; parentIsMoving: boolean }[]} */
const ticks = [];

const parent = MobScroll.createScrollTrigger({
    item: row,
    trigger: $('.trigger'),
    propierties: 'x',
    pin: true,
    dynamicRange: () => -(TOTAL - window.innerWidth),
    dynamicStart: { position: 'bottom', value: () => window.innerHeight },
    dynamicEnd: { position: 'bottom', value: () => TOTAL },
    onTick: ({ value, parentIsMoving }) => {
        ticks.push({ value, parentIsMoving });
        childAInstance.move({ value, parentIsMoving });
        childBInstance.move({ value, parentIsMoving });
    },
});

childAInstance.init();
childBInstance.init();
parent.init();
await frames(3);

/**
 * Scroll graduale. Il pin si attiva in anticipo in proporzione alla velocità: dove si attraversa lo start o l'end del
 * padre si usa `SLOW`, dentro il range un passo più lungo (file lungo: ~7s a 60Hz, timeout del runner 30s per file).
 *
 * @param {number} y
 * @param {number} [step]
 */
const go = (y, step = 120) => scrollGradually(y, { step });
const SLOW = 40;

await test('padre: riga traslata in proporzione allo scroll, fissata nel range, rilasciata dopo', async () => {
    await scrollToY(600, { scrollEnd: true });
    await go(900, SLOW);
    eq(rowTop(), 100, 'prima dello start segue la pagina');
    eq(transform(row), 'translateX(0px)');

    await go(1200, SLOW);
    eq(transform(row), 'translateX(-182.857px)');
    eq(rowTop(), 0, 'fissata');
    await go(2400);
    eq(transform(row), 'translateX(-1280px)');
    eq(rowTop(), 0);
    await go(6600);
    eq(transform(row), 'translateX(-5120px)');
    await go(7000, SLOW);
    eq(transform(row), 'translateX(-5120px)', 'dopo: valore finale');
    eq(rowTop(), -400, 'dopo: rilasciata, segue la pagina');
});

await test('onTick del padre: riceve il valore applicato', () => {
    eq(ticks.at(-1)?.value, -5120);
});

await test('figlio collegato con move: 0 prima del suo start, lineare nel suo range, range pieno dopo', async () => {
    await go(2400);
    eq(transform(childA), 'translateX(0px)', 'start (padre a -1280)');
    await go(2700);
    // padre a -1554.29: progresso (1554.29 - 1280) / 640 = 0.4286 → 274.29px.
    eq(transform(childA), 'translateX(274.286px)');
    await go(3000);
    eq(transform(childA), 'translateX(548.571px)');
    await go(3600);
    eq(transform(childA), 'translateX(640px)', 'dopo il suo end');
    await go(2100);
    eq(transform(childA), 'translateX(0px)', 'risalendo prima del suo start');
});

await test('figlio collegato: scroll graduale fino allo start del padre, il figlio torna al valore iniziale', async () => {
    await go(1800);
    // padre a -731.43: figlio B a (731.43 - 100) / 1280 × 100 = 49.33px.
    eq(transform(childB), 'translateX(49.3304px)');
    await go(900, SLOW);
    eq(transform(row), 'translateX(0px)');
    eq(transform(childB), 'translateX(0px)');
});

// INCOERENZA 19 (corretta): move({ value: 0 }) non è più ignorato.
await test('figlio collegato: salto indietro fino allo start del padre (valore 0), il figlio torna al valore iniziale', async () => {
    await go(1800);
    eq(transform(childB), 'translateX(49.3304px)');
    await scrollToY(900, { scrollEnd: true });
    await frames(10);
    eq(transform(row), 'translateX(0px)');
    eq(transform(childB), 'translateX(0px)');
});

await test('destroy del padre: pin rimosso, nessun tick ai figli', async () => {
    parent.destroy();
    childAInstance.destroy();
    childBInstance.destroy();
    await frames(2);
    eq(root.querySelector('.pin-wrapper'), null);
    const count = ticks.length;
    await scrollToY(2000);
    eq(ticks.length, count);
});

await scrollToY(0);
done();
