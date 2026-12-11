/**
 * Plugin `MobBodyScroll.to(target, { duration, ease, overflow })`: scroll animato della finestra fino a un numero o a
 * un nodo. Gira NEL BROWSER (viewport 1280×800). Senza page scroll attivo (integrazione: page-scroll.test.js).
 *
 * Spec: nessuna doc del sito; intento dal modulo src/js/mob/mob-motion/plugin/body-scroll/body-scroll.js (+ type.d.ts)
 * e dall'uso nell'app (anchor, scroll-to, navigazione): tween con ease di default `easeOutQuad`, durata di default 500ms,
 * `overflow: true` blocca lo scroll del body durante l'animazione, rotella/mousedown/touchstart interrompono.
 *
 * La Promise di `to()` si risolve con la finestra già a destinazione: `to()` attende il frame in cui l'ultimo
 * valore del tween arriva al subscriber (INCOERENZA 25, corretta; integrazione con il page scroll in page-scroll.test.js).
 */
import { MobBodyScroll } from '@mobMotionPlugin';
import {
    test,
    eq,
    ok,
    close,
    captureConsole,
    done,
} from '../../../infra/browser-harness.js';
import { stage, frames, scrollToY } from '../../../infra/mob-motion-dom.js';

const root = stage(
    '<div style="position:relative;height:6000px"><div class="target" style="position:absolute;top:3000px;height:10px"></div></div>'
);
const target = /** @type {HTMLElement} */ (root.querySelector('.target'));

/**
 * Esegue `fn` silenziando `console.log` (il plugin vi scrive l'errore dell'animazione interrotta).
 *
 * @template T
 * @param {() => Promise<T>} fn
 */
const quiet = async (fn) => {
    const { log } = console;
    console.log = () => {};
    try {
        return await fn();
    } finally {
        console.log = log;
    }
};

/** Uno scatto di rotella come lo manda Chrome (il costruttore sintetico mette wheelDeltaY col segno sbagliato). */
const wheel = () =>
    window.dispatchEvent(
        new WheelEvent('wheel', {
            deltaY: 100,
            wheelDeltaY: -120,
            cancelable: true,
        })
    );

/**
 * Scroll registrato a ogni evento `scroll` durante `fn`, con il tempo dall'inizio.
 *
 * @param {() => Promise<any>} fn
 */
const record = async (fn) => {
    /** @type {{ t: number; y: number }[]} */
    const samples = [];
    const start = performance.now();
    const onScroll = () =>
        samples.push({ t: performance.now() - start, y: window.scrollY });
    window.addEventListener('scroll', onScroll);
    await fn();
    window.removeEventListener('scroll', onScroll);
    return { samples, elapsed: performance.now() - start };
};

await test('to(numero): arriva esattamente al valore, in circa duration (default 500ms)', async () => {
    await scrollToY(0);
    const { samples, elapsed } = await record(() => MobBodyScroll.to(2000));
    eq(window.scrollY, 2000);
    ok(elapsed >= 450, `durata ${Math.round(elapsed)}ms`);
    ok(samples.length > 5, `passi intermedi: ${samples.length}`);
    ok(
        samples.every((s, i) => i === 0 || s.y >= samples[i - 1].y),
        'monotono'
    );
});

await test('la Promise si risolve con la finestra già a destinazione (anche con duration 0)', async () => {
    await scrollToY(0);
    await MobBodyScroll.to(2000, { duration: 200 });
    eq(window.scrollY, 2000, 'duration 200');
    await MobBodyScroll.to(500, { duration: 0 });
    eq(window.scrollY, 500, 'duration 0');
});

await test('to(nodo): arriva alla posizione del nodo nella pagina', async () => {
    await scrollToY(0);
    await MobBodyScroll.to(target);
    eq(window.scrollY, 3000);
});

await test('duration: 0 (usato dagli anchor): arriva in pochi frame', async () => {
    await scrollToY(0);
    const { elapsed } = await record(() =>
        MobBodyScroll.to(1500, { duration: 0 })
    );
    eq(window.scrollY, 1500);
    ok(elapsed < 250, `durata ${Math.round(elapsed)}ms`);
});

await test('duration negativa: warning, durata di default del modulo (500ms)', async () => {
    await scrollToY(0);
    /** @type {{ elapsed: number } | undefined} */
    let result;
    const { warn } = await captureConsole(async () => {
        result = await record(() => MobBodyScroll.to(1500, { duration: -5 }));
    });
    eq(warn.length, 1);
    ok(/bodyScroll: duration/.test(warn[0]), warn[0]);
    eq(window.scrollY, 1500);
    const elapsed = result?.elapsed ?? 0;
    ok(elapsed >= 450 && elapsed < 900, `durata ${Math.round(elapsed)}ms`);
});

await test('verso l’alto e target 0/assente: torna in cima', async () => {
    await scrollToY(2500);
    await MobBodyScroll.to(1000, { duration: 100 });
    eq(window.scrollY, 1000);
    await MobBodyScroll.to(0, { duration: 100 });
    eq(window.scrollY, 0);
    await scrollToY(800);
    // @ts-ignore
    await MobBodyScroll.to(undefined, { duration: 100 });
    eq(window.scrollY, 0);
});

await test('overflow: true → body overflow hidden durante l’animazione, ripristinato alla fine', async () => {
    await scrollToY(0);
    const running = MobBodyScroll.to(1000, { duration: 300, overflow: true });
    await frames(3);
    eq(document.body.style.overflow, 'hidden');
    await running;
    eq(document.body.style.overflow, '');
    // Senza overflow il body non viene toccato.
    const plain = MobBodyScroll.to(0, { duration: 100 });
    await frames(3);
    eq(document.body.style.overflow, '');
    await plain;
});

await test('target non valido: warning e scroll in cima', async () => {
    await scrollToY(1200);
    const { warn } = await captureConsole(() =>
        // @ts-ignore
        MobBodyScroll.to('.target', { duration: 100 })
    );
    eq(warn.length, 1);
    ok(/is not valid target/.test(warn[0]), warn[0]);
    eq(window.scrollY, 0);
});

/**
 * @param {string} name
 * @param {() => void} interrupt
 */
const interruptTest = (name, interrupt) =>
    test(`${name} durante l’animazione: si ferma lì, la Promise si risolve`, async () => {
        await scrollToY(0);
        await quiet(async () => {
            const running = MobBodyScroll.to(4000, {
                duration: 1000,
                overflow: true,
            });
            await frames(10);
            interrupt();
            await running;
        });
        // Interrotta: nessuna attesa del valore finale, quello del frame già in coda arriva dopo.
        await frames(2);
        const stoppedAt = window.scrollY;
        ok(stoppedAt > 0 && stoppedAt < 4000, `fermo a ${stoppedAt}`);
        eq(document.body.style.overflow, '', 'overflow ripristinato');
        await frames(10);
        eq(window.scrollY, stoppedAt, 'non riparte');
    });

await interruptTest('rotella', () => wheel());
await interruptTest('mousedown', () =>
    window.dispatchEvent(
        new MouseEvent('mousedown', { clientX: 10, clientY: 10 })
    )
);
await interruptTest('touchstart', () =>
    window.dispatchEvent(
        new TouchEvent('touchstart', {
            touches: [
                new Touch({
                    identifier: 1,
                    target: document.body,
                    clientX: 10,
                    clientY: 10,
                }),
            ],
        })
    )
);

await test('rotella senza animazione in corso: nessun effetto', async () => {
    await scrollToY(500);
    wheel();
    await frames(5);
    eq(window.scrollY, 500);
});

await test('seconda chiamata durante la prima: vince l’ultima destinazione', async () => {
    await scrollToY(0);
    const first = MobBodyScroll.to(3000, { duration: 600 });
    await frames(5);
    const second = MobBodyScroll.to(500, { duration: 300 });
    await quiet(() => Promise.all([first, second]));
    eq(window.scrollY, 500);
});

/**
 * Avanzamento (0–1) nel punto più vicino a `fraction` della durata.
 *
 * @param {{ t: number; y: number }[]} samples
 * @param {number} distance
 * @param {number} duration
 * @param {number} fraction
 */
const progressAt = (samples, distance, duration, fraction) => {
    const nearest = samples.reduce((best, s) =>
        Math.abs(s.t / duration - fraction) <
        Math.abs(best.t / duration - fraction)
            ? s
            : best
    );
    return { time: nearest.t / duration, progress: nearest.y / distance };
};

await test('ease esplicito: easeOutQuad parte veloce (al 30% del tempo oltre il 40% della strada)', async () => {
    await scrollToY(0);
    const { samples } = await record(() =>
        MobBodyScroll.to(3000, { duration: 1000, ease: 'easeOutQuad' })
    );
    const { time, progress } = progressAt(samples, 3000, 1000, 0.3);
    ok(progress > time + 0.1, `t ${time.toFixed(2)} → ${progress.toFixed(2)}`);
});

await test('ease di default: easeOutQuad come il preset del modulo (al 30% del tempo oltre il 40% della strada)', async () => {
    await scrollToY(0);
    const { samples } = await record(() =>
        MobBodyScroll.to(3000, { duration: 1000 })
    );
    const { time, progress } = progressAt(samples, 3000, 1000, 0.3);
    ok(
        progress > time + 0.1,
        `t ${time.toFixed(2)} → ${progress.toFixed(2)} (lineare?)`
    );
});

await test('dopo un ease esplicito, la chiamata successiva senza ease non lo eredita', async () => {
    await scrollToY(0);
    await MobBodyScroll.to(1000, { duration: 200, ease: 'easeInQuad' });
    await scrollToY(0);
    const noEase = await record(() =>
        MobBodyScroll.to(3000, { duration: 1000 })
    );
    await scrollToY(0);
    const inQuad = await record(() =>
        MobBodyScroll.to(3000, { duration: 1000, ease: 'easeInQuad' })
    );
    const a = progressAt(noEase.samples, 3000, 1000, 0.5).progress;
    const b = progressAt(inQuad.samples, 3000, 1000, 0.5).progress;
    ok(a > b + 0.1, `senza ease ${a.toFixed(2)}, easeInQuad ${b.toFixed(2)}`);
    close(window.scrollY, 3000, 0);
});

await scrollToY(0);
done();
