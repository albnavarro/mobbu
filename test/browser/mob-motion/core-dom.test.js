/**
 * MobMotionCore nel DOM: `mq` (min/max/get sulla larghezza della finestra, breakpoint personalizzati con setDefault,
 * defaultMq usato da scrollTrigger) e `useVelocity` (velocità del puntatore da `pointermove`, minimo 1, direzione,
 * distanza, ritorno a 1 e `completed` dopo la fine del movimento, unsubscribe). Gira NEL BROWSER (viewport 1280×800).
 *
 * Spec: docs/data/mob-motion/{utils,defaults}.json, docs/snippets/mob-motion/{use-velocity,default-media}.js,
 * JSDoc di src/js/mob/mob-motion/core.js; test/docs/MOB-MOTION.md §5 "Browser".
 */
import { MobMotionCore, MobScroll } from '@mobMotion';
import { test, eq, ok, done } from '../../infra/browser-harness.js';
import {
    stage,
    frames,
    scrollToY,
    waitFor,
    waitMs,
} from '../../infra/mob-motion-dom.js';

eq(window.innerWidth, 1280, 'viewport del runner');

await test("mq('min'|'max', breakpoint): confronto con window.innerWidth (min: >=, max: <)", () => {
    eq(MobMotionCore.mq('min', 'large'), true, 'min large (1200)');
    eq(MobMotionCore.mq('max', 'large'), false, 'max large');
    eq(MobMotionCore.mq('min', 'xLarge'), false, 'min xLarge (1600)');
    eq(MobMotionCore.mq('max', 'xLarge'), true, 'max xLarge');
});

await test("mq('get', breakpoint): valore in px dei default", () => {
    const expected = {
        xSmall: 320,
        small: 360,
        medium: 600,
        tablet: 768,
        desktop: 992,
        large: 1200,
        xLarge: 1600,
        xxLarge: 1980,
    };
    for (const [name, value] of Object.entries(expected))
        eq(MobMotionCore.mq('get', /** @type {any} */ (name)), value, name);
});

await test('setDefault mq: breakpoint modificati e aggiunti; defaultMq usato dagli scroller senza breakpoint', async () => {
    const previous = MobMotionCore.getDefault('mq');
    const previousDefaultMq = MobMotionCore.getDefault('defaultMq');
    MobMotionCore.setDefault({
        mq: { desktop: 1300, myBreakpoint: 1000 },
        defaultMq: { value: 'desktop', type: 'min' },
    });
    try {
        eq(MobMotionCore.mq('get', 'desktop'), 1300);
        eq(MobMotionCore.mq('get', /** @type {any} */ ('myBreakpoint')), 1000);
        eq(MobMotionCore.mq('min', 'desktop'), false);
        eq(MobMotionCore.mq('get', 'large'), 1200, 'gli altri restano');

        // Senza breakpoint lo scrollTrigger usa defaultMq (min desktop = 1300): inattivo a 1280.
        const root = stage(
            '<div style="position:relative;height:4000px"><div class="a" style="position:absolute;top:2000px;height:200px"></div></div>'
        );
        const el = /** @type {HTMLElement} */ (root.querySelector('.a'));
        const instance = MobScroll.createScrollTrigger({
            item: el,
            properties: 'x',
            range: '100px',
            start: 'bottom',
            end: 'bottom +50vh',
        });
        instance.init();
        await scrollToY(1400);
        eq(el.style.transform, '');
        instance.destroy();
        await scrollToY(0);
        root.innerHTML = '';
    } finally {
        MobMotionCore.setDefault({
            mq: previous,
            defaultMq: previousDefaultMq,
        });
    }
    eq(MobMotionCore.mq('get', 'desktop'), 992, 'default ripristinati');
});

/**
 * Pointermove sintetici: `count` eventi da `from`, spostati di `dx`,`dy` px ognuno, uno per frame.
 *
 * @param {{ from?: [number, number]; dx?: number; dy?: number; count?: number }} options
 */
const move = async ({ from = [100, 100], dx = 0, dy = 0, count = 10 }) => {
    let [x, y] = from;
    for (let i = 0; i < count; i++) {
        globalThis.dispatchEvent(
            new PointerEvent('pointermove', { clientX: x, clientY: y })
        );
        x += dx;
        y += dy;
        await frames(1);
    }
    return /** @type {[number, number]} */ ([x, y]);
};

await test('useVelocity: velocità > 1 in movimento, direzione e distanza; ritorno a 1 e completed a fine movimento', async () => {
    /** @type {any[]} */
    const calls = [];
    const unsubscribe = MobMotionCore.useVelocity((data) => calls.push(data));
    // La direzione cambia solo se lo spostamento per evento supera una soglia che cresce con la velocità
    // (px/ms, da performance.now) fino a 60px. Il 1° pointermove parte fuori dal rAF, quindi il 1° intervallo è
    // una frazione casuale di frame: con spostamenti piccoli (es. dy 10) un intervallo corto alza la soglia sopra
    // lo spostamento e la direzione resta 0 (fallimento a caso, a seconda di macchina e Hz). Spostamenti > 60px
    // superano sempre la soglia: test indipendente dai tempi.
    await move({ from: [100, 750], dx: 80, dy: -65, count: 10 });
    const moving = calls.at(-1);
    ok(moving.speed > 1, `speed ${moving.speed}`);
    ok(
        moving.speedX > moving.speedY,
        `speedX ${moving.speedX} > speedY ${moving.speedY}`
    );
    eq(moving.directionX, 1, 'directionX');
    eq(moving.directionY, -1, 'directionY');
    ok(moving.distance > 1, `distance ${moving.distance}`);
    eq(moving.completed, false);

    // Fine movimento: debounce 200ms, poi la spring torna a 1; completed dopo altri 120ms.
    // La spring attraversa 1 e prosegue sotto prima di fermarsi: un valore 1 da solo può essere un passaggio
    // (fallimento raro, a caso). È ferma quando non arrivano più chiamate.
    let received = 0;
    let still = 0;
    const end = await waitFor(
        () => {
            still = calls.length === received ? still + 1 : 0;
            received = calls.length;
            const last = calls.at(-1);
            return still >= 5 && last.completed ? last : undefined;
        },
        // La spring impiega ~2.3s a tornare a 1: margine sul timeout di default (3s).
        { label: 'ritorno a 1', timeout: 5000 }
    );
    eq(end.speed, 1);
    eq(end.speedX, 1);
    eq(end.speedY, 1);
    eq(end.directionX, 0);
    eq(end.directionY, 0);
    unsubscribe();
});

// Movimento molto veloce: senza limite la spring scendeva fino a valori negativi (INCOERENZA 109).
await test('useVelocity: speed, speedX e speedY mai sotto 1, anche mentre la spring si ferma', async () => {
    /** @type {any[]} */
    const calls = [];
    const unsubscribe = MobMotionCore.useVelocity((data) => calls.push(data));
    try {
        await move({ from: [100, 750], dx: 300, dy: -200, count: 10 });
        const top = Math.max(...calls.map(({ speed }) => speed));
        ok(top > 1, `in movimento: speed ${top}`);

        // La spring attraversa 1 dopo ~0.9s: a 1.6s è passata dal punto più basso.
        await waitMs(1600);
        for (const name of ['speed', 'speedX', 'speedY']) {
            const min = Math.min(...calls.map((data) => data[name]));
            eq(min, 1, `${name}: minimo`);
        }
    } finally {
        unsubscribe();
    }
});

await test('useVelocity: valori minimi 1 da fermo; nessuna chiamata dopo unsubscribe', async () => {
    /** @type {any[]} */
    const calls = [];
    const unsubscribe = MobMotionCore.useVelocity((data) => calls.push(data));
    await move({ dx: 0, dy: 0, count: 5 });
    ok(
        calls.every(({ speed }) => speed >= 1),
        calls.map(({ speed }) => speed).join()
    );
    unsubscribe();
    calls.length = 0;
    await move({ dx: 40, count: 10 });
    await frames(10);
    eq(calls.length, 0);
});

// Unsubscribe dell'ultimo callback a movimento in corso: la spring interna viene distrutta e rifiuta le Promise dei
// suoi `goTo` (`animationStop`), che useVelocity non usava. Nel browser `catchAnimationReject` le nasconde, ma restano
// rejection non gestite (stessa classe di INCOERENZE §12).
await test('useVelocity: unsubscribe a movimento in corso, nessuna rejection non gestita', async () => {
    /** @type {any[]} */
    const reasons = [];
    /** @param {PromiseRejectionEvent} event */
    const onRejection = (event) => reasons.push(event.reason);
    globalThis.addEventListener('unhandledrejection', onRejection);
    const unsubscribe = MobMotionCore.useVelocity(() => {});
    await move({ from: [100, 400], dx: 80, count: 5 });
    unsubscribe();
    await frames(10);
    globalThis.removeEventListener('unhandledrejection', onRejection);
    eq(reasons.join(), '', 'rejection non gestite');
    await waitMs(300);
});

// La mappa dei callback è condivisa tra sessioni: un valore della spring vecchia già in coda (nextTick) non deve
// arrivare al callback di una sessione aperta subito dopo.
await test('useVelocity: unsubscribe e nuova subscribe nello stesso tick, nessun valore della sessione precedente', async () => {
    const first = MobMotionCore.useVelocity(() => {});
    await move({ from: [100, 400], dx: 80, count: 5 });
    /** @type {any[]} */
    const calls = [];
    first();
    const second = MobMotionCore.useVelocity((data) => calls.push(data));
    // Nessun movimento: la spring della sessione nuova resta ferma a 1.
    await frames(10);
    second();
    eq(
        calls.filter(({ speed }) => speed !== 1).length,
        0,
        `velocità ricevute: ${calls.map(({ speed }) => speed).join()}`
    );
    await waitMs(300);
});

done();
