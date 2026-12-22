/**
 * Plugin `MobSlide`: apre e chiude un elemento animando l'altezza (tendina). Gira NEL BROWSER (viewport 1280×800).
 *
 * Spec: nessuna doc del sito; intento dal modulo src/js/mob/mob-motion/plugin/slide/slide.js (+ type.d.ts) e dall'uso
 * nell'app (sottomenu della navigazione, albero del debug overlay): `subscribe` + `reset` (chiuso), `down` apre fino
 * all'altezza del contenuto e lascia `height: auto`, `up` chiude a 0; un elemento per volta nello store.
 */
import { MobSlide } from '@mobMotionPlugin';
import {
    test,
    eq,
    ok,
    captureConsole,
    done,
} from '../../../infra/browser-harness.js';
import { stage, frames, waitFor } from '../../../infra/mob-motion-dom.js';

const root = stage('<div class="list"></div>');
const list = /** @type {HTMLElement} */ (root.querySelector('.list'));

/** Contenuto alto 150px. */
const panel = () => {
    const el = document.createElement('div');
    el.innerHTML = '<div style="height:150px"></div>';
    list.append(el);
    return el;
};

await test('reset: altezza 0 e overflow hidden (chiuso)', async () => {
    const el = panel();
    const unsubscribe = MobSlide.subscribe(el);
    MobSlide.reset(el);
    eq(el.style.height, '0px');
    eq(el.style.overflow, 'hidden');
    eq(el.offsetHeight, 0);
    unsubscribe();
    el.remove();
});

await test('down: apre fino all’altezza del contenuto, poi height auto', async () => {
    const el = panel();
    const unsubscribe = MobSlide.subscribe(el);
    MobSlide.reset(el);
    /** @type {number[]} */
    const heights = [];
    const observer = new ResizeObserver(() => heights.push(el.offsetHeight));
    observer.observe(el);
    await MobSlide.down(el);
    await waitFor(() => el.style.height === 'auto', { label: 'height auto' });
    observer.disconnect();
    eq(el.offsetHeight, 150);
    ok(
        heights.some((h) => h > 0 && h < 150),
        `altezze intermedie (animazione): ${heights.join(',')}`
    );
    // Con height auto l'elemento segue il contenuto.
    /** @type {HTMLElement} */ (el.firstElementChild).style.height = '200px';
    eq(el.offsetHeight, 200);
    unsubscribe();
    el.remove();
});

await test('up: chiude a 0 partendo dall’altezza attuale', async () => {
    const el = panel();
    const unsubscribe = MobSlide.subscribe(el);
    MobSlide.reset(el);
    await MobSlide.down(el);
    await frames(2);
    await MobSlide.up(el);
    await frames(2);
    eq(el.style.height, '0px');
    eq(el.offsetHeight, 0);
    unsubscribe();
    el.remove();
});

await test('down durante up (doppio clic rapido): finisce aperto, height auto', async () => {
    const el = panel();
    const unsubscribe = MobSlide.subscribe(el);
    MobSlide.reset(el);
    await MobSlide.down(el);
    await frames(2);
    const closing = MobSlide.up(el);
    await frames(5);
    ok(el.offsetHeight > 0 && el.offsetHeight < 150, 'a metà chiusura');
    await MobSlide.down(el);
    await closing.catch(() => {});
    await waitFor(() => el.style.height === 'auto', {
        label: 'height auto dopo la riapertura',
    });
    eq(el.offsetHeight, 150);
    unsubscribe();
    el.remove();
});

await test('up durante down (doppio clic rapido): finisce chiuso a 0', async () => {
    const el = panel();
    const unsubscribe = MobSlide.subscribe(el);
    MobSlide.reset(el);
    const opening = MobSlide.down(el);
    await frames(5);
    ok(el.offsetHeight > 0 && el.offsetHeight < 150, 'a metà apertura');
    await MobSlide.up(el);
    await opening.catch(() => {});
    await frames(3);
    eq(el.style.height, '0px', 'height');
    eq(el.offsetHeight, 0, 'resta chiuso');
    unsubscribe();
    el.remove();
});

await test('subscribe due volte: warning, la seconda restituisce una funzione vuota', async () => {
    const el = panel();
    /** @type {() => void} */
    let first = () => {};
    /** @type {() => void} */
    let second = () => {};
    const { warn } = await captureConsole(() => {
        first = MobSlide.subscribe(el);
        second = MobSlide.subscribe(el);
    });
    eq(warn.length, 1);
    ok(/already subscribed/.test(warn[0]), warn[0]);
    // La seconda unsubscribe non toglie la prima registrazione.
    second();
    MobSlide.reset(el);
    await MobSlide.down(el);
    eq(el.offsetHeight, 150);
    first();
    el.remove();
});

await test('elemento non registrato o non valido: warning, nessuna animazione, Promise risolta', async () => {
    const el = panel();
    const { warn } = await captureConsole(async () => {
        eq(await MobSlide.down(el), true);
        eq(await MobSlide.up(el), true);
        // @ts-ignore
        eq(await MobSlide.down('.list'), true);
        // @ts-ignore
        eq(MobSlide.subscribe(null)(), undefined);
    });
    eq(warn.length, 4, warn.join(' | '));
    eq(el.style.height, '');
    el.remove();
});

await test('dopo unsubscribe l’elemento non è più nello store (down: warning) e si può registrare di nuovo', async () => {
    const el = panel();
    const unsubscribe = MobSlide.subscribe(el);
    MobSlide.reset(el);
    unsubscribe();
    const { warn } = await captureConsole(() => MobSlide.down(el));
    eq(warn.length, 1);
    eq(el.offsetHeight, 0);
    const again = MobSlide.subscribe(el);
    await MobSlide.down(el);
    eq(el.offsetHeight, 150);
    again();
    el.remove();
});

done();
