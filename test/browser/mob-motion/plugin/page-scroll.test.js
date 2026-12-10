/**
 * Plugin page scroll (`InitMobPageScroll`, `Freeze…`, `UnFreeze…`, `Update…`, `DestroyMobPageScroll`): la rotella
 * sulla pagina diventa uno scroll morbido (lerp) della finestra. Gira NEL BROWSER (viewport 1280×800, pagina alta 6000).
 *
 * Spec: nessuna doc del sito; intento dal modulo src/js/mob/mob-motion/plugin/page-scroll/page-scroller.js (+ type.d.ts)
 * e dall'uso nell'app (src/js/utils/page-scroll.js, navigazione, `MobBodyScroll`): ogni scatto della rotella sposta la
 * destinazione di `velocity` px (default 100) entro i limiti della pagina, lo scroll nativo si blocca
 * (`preventDefault`), `is-whelling` sul body durante la rotella, freeze = rotella ignorata, lo scroll fatto da altri
 * (barra, tastiera, `MobBodyScroll`) diventa il nuovo punto di partenza.
 *
 * Eventi sintetici: `WheelEvent` con `deltaY: ±100` e `wheelDeltaY: ∓120` (come Chrome reale) = uno scatto (`spinY` ±1).
 */
import {
    DestroyMobPageScroll,
    FreezeMobPageScroll,
    InitMobPageScroll,
    MobBodyScroll,
    UnFreezeMobPageScroll,
} from '@mobMotionPlugin';
import { test, eq, ok, done } from '../../../infra/browser-harness.js';
import {
    stage,
    frames,
    waitFor,
    waitMs,
    scrollToY,
} from '../../../infra/mob-motion-dom.js';

const root = stage('<div class="page" style="height:6000px"></div>');
const page = /** @type {HTMLElement} */ (root.querySelector('.page'));
const MAX = 6000 - 800;

/**
 * Uno scatto di rotella sulla finestra; restituisce l'evento (per `defaultPrevented`).
 *
 * @param {number} [direction] - 1 giù, -1 su.
 */
const wheel = (direction = 1) => {
    const event = new WheelEvent('wheel', {
        deltaY: 100 * direction,
        // Come un evento reale di Chrome (il costruttore sintetico mette wheelDeltaY = deltaY, segno sbagliato).
        wheelDeltaY: -120 * direction,
        cancelable: true,
    });
    window.dispatchEvent(event);
    return event;
};

/**
 * Attende che lo scroll resti fermo per 10 frame; restituisce la posizione.
 *
 * @param {string} [label]
 */
const settled = async (label = 'scroll fermo') => {
    let last = Number.NaN;
    let still = 0;
    await waitFor(
        () => {
            still = window.scrollY === last ? still + 1 : 0;
            last = window.scrollY;
            return still >= 10;
        },
        { label, timeout: 5000 }
    );
    return window.scrollY;
};

/** Pagina in cima, page scroll riallineato (fine scroll di MobCore). */
const reset = async (y = 0) => {
    await scrollToY(y, { scrollEnd: y !== window.scrollY });
    await settled();
};

InitMobPageScroll({ rootElement: page });

await test('uno scatto: la finestra scorre di velocity (100) in modo morbido; scroll nativo bloccato', async () => {
    await reset(0);
    /** @type {number[]} */
    const positions = [];
    const onScroll = () => positions.push(window.scrollY);
    window.addEventListener('scroll', onScroll);
    const event = wheel();
    eq(event.defaultPrevented, true, 'preventDefault');
    eq(await settled(), 100);
    window.removeEventListener('scroll', onScroll);
    ok(positions.length > 3, `passi intermedi: ${positions.join(',')}`);
});

await test('più scatti si sommano; verso l’alto tornano indietro', async () => {
    await reset(0);
    wheel();
    wheel();
    wheel();
    eq(await settled(), 300);
    wheel(-1);
    eq(await settled(), 200);
});

await test('limiti: non oltre la fine della pagina né sopra 0', async () => {
    await reset(MAX - 50);
    wheel();
    wheel();
    eq(await settled(), MAX);
    await reset(50);
    wheel(-1);
    eq(await settled(), 0);
});

await test('is-whelling sul body durante la rotella, tolta ~500ms dopo l’ultimo scatto', async () => {
    await reset(0);
    wheel();
    ok(document.body.classList.contains('is-whelling'), 'classe aggiunta');
    await waitMs(300);
    wheel();
    await waitMs(300);
    ok(document.body.classList.contains('is-whelling'), 'ancora presente');
    await waitFor(() => !document.body.classList.contains('is-whelling'), {
        label: 'classe tolta',
    });
    await settled();
});

await test('freeze: rotella ignorata (pagina ferma); unfreeze: riprende da dove è', async () => {
    await reset(1000);
    FreezeMobPageScroll();
    const event = wheel();
    eq(event.defaultPrevented, true, 'scroll nativo bloccato anche in freeze');
    await frames(10);
    eq(window.scrollY, 1000);
    UnFreezeMobPageScroll();
    wheel();
    eq(await settled(), 1100);
});

await test('scroll nativo (barra: pointerdown) poi rotella: riparte dalla nuova posizione', async () => {
    await reset(0);
    window.dispatchEvent(new PointerEvent('pointerdown'));
    window.scrollTo(0, 2000);
    await frames(3);
    wheel();
    eq(await settled(), 2100);
});

await test('scroll fatto da altri (tastiera, codice) e fine scroll: la rotella riparte dalla nuova posizione', async () => {
    await reset(0);
    await scrollToY(2500, { scrollEnd: true });
    wheel();
    eq(await settled(), 2600);
});

await test('la pagina si allunga (rootElement osservato): il limite segue la nuova altezza', async () => {
    await reset(MAX);
    page.style.height = '7000px';
    await frames(5);
    wheel();
    eq(await settled(), MAX + 100);
    page.style.height = '6000px';
    await frames(5);
    await reset(0);
});

await test('MobBodyScroll durante il page scroll: arriva a destinazione, poi la rotella riparte da lì', async () => {
    await reset(0);
    await MobBodyScroll.to(2000, { duration: 300 });
    await waitMs(300);
    eq(window.scrollY, 2000);
    wheel();
    eq(await settled(), 2100);
});

await test('MobBodyScroll appena finito e subito la rotella: riparte dalla destinazione', async () => {
    await reset(0);
    await MobBodyScroll.to(3000, { duration: 300 });
    wheel();
    eq(await settled(), 3100);
});

await test('anchor (MobBodyScroll duration 0) e subito la rotella: la pagina non torna in cima', async () => {
    await reset(0);
    await MobBodyScroll.to(1500, { duration: 0 });
    await frames(3);
    eq(window.scrollY, 1500);
    wheel();
    eq(await settled(), 1600);
});

await test('destroy: rotella non più bloccata né gestita; init di nuovo con velocity diversa', async () => {
    await reset(500);
    DestroyMobPageScroll();
    const event = wheel();
    eq(event.defaultPrevented, false, 'scroll nativo libero');
    await frames(10);
    eq(window.scrollY, 500, 'il plugin non muove la pagina');
    ok(!document.body.classList.contains('is-whelling'), 'classe tolta');
    InitMobPageScroll({ rootElement: page, velocity: 50 });
    // La prima notifica del ResizeObserver (asincrona, all'observe) ferma il lerp: rotella dopo.
    await frames(2);
    wheel();
    eq(await settled(), 550);
});

await test('init due volte: ignorato (uno scatto = uno spostamento)', async () => {
    await reset(0);
    InitMobPageScroll({ rootElement: page, velocity: 200 });
    wheel();
    eq(await settled(), 50, 'resta velocity 50 della prima init');
    DestroyMobPageScroll();
});

await scrollToY(0);
done();
