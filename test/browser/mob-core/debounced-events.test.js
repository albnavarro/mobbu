/**
 * MobCore, eventi con debounce di 200ms: `useScrollEnd` (fine scroll), `useScrollStart` (inizio scroll: il debounce
 * rimette "non sta scrollando"), `useResize`. Gira NEL BROWSER con scroll reale (viewport 1280×800); il resize è un
 * evento `resize` sintetico sulla finestra (arriva allo stesso listener).
 *
 * INCOERENZA 20 (corretta, test/docs/INCOERENZE.md): il debounce dell'ultima sessione restava in coda dopo
 * l'unsubscribe dell'ultimo callback e scattava sui callback di una sessione nuova aperta entro 200ms.
 *
 * Spec: docs/data/mob-core/events.json (useScrollEnd, useScrollStart, useResize); codice:
 * src/js/mob/mob-core/events/scroll-utils/handle-scroll-utils.js, resize-utils/handle-resize.js, debounce.js.
 */
import { MobCore } from '@mobCore';
import { test, eq, ok, done } from '../../infra/browser-harness.js';
import { stage, frames, waitFor, waitMs } from '../../infra/mob-motion-dom.js';

stage('<div style="height:6000px"></div>');

/**
 * Scroll della finestra a `y`; risolve all'evento `scroll` con il suo `performance.now()`.
 *
 * @param {number} y
 * @returns {Promise<number>}
 */
const scrollAndTime = (y) =>
    new Promise((resolve) => {
        window.addEventListener('scroll', () => resolve(performance.now()), {
            once: true,
        });
        window.scrollTo(0, y);
    });

/** Evento `resize` sintetico; restituisce il suo `performance.now()`. */
const resizeAndTime = () => {
    const at = performance.now();
    window.dispatchEvent(new Event('resize'));
    return at;
};

/**
 * Prima sessione: un callback, un evento, unsubscribe (l'ultimo: la sessione si chiude con il debounce in coda). Poi
 * 100ms: il timer della prima sessione scade a metà della seconda.
 *
 * @param {(cb: () => void) => () => void} subscribe
 * @param {() => Promise<number> | number} trigger
 */
const closedSessionWithPendingDebounce = async (subscribe, trigger) => {
    const unsubscribe = subscribe(() => {});
    const at = await trigger();
    unsubscribe();
    await waitMs(100);
    return at;
};

await test('useScrollEnd: arriva almeno 200ms dopo l’ultimo scroll', async () => {
    let endedAt = 0;
    const unsubscribe = MobCore.useScrollEnd(() => {
        endedAt = performance.now();
    });
    const scrolledAt = await scrollAndTime(500);
    await waitFor(() => endedAt, { label: 'scrollEnd' });
    unsubscribe();
    ok(endedAt - scrolledAt >= 190, `dopo ${endedAt - scrolledAt}ms`);
    window.scrollTo(0, 0);
    await waitMs(300);
});

await test('useScrollEnd: unsubscribe di tutti e nuova subscribe entro 200ms, nessuna fine scroll dal debounce precedente', async () => {
    const firstScrollAt = await closedSessionWithPendingDebounce(
        MobCore.useScrollEnd,
        () => scrollAndTime(1000)
    );
    let endedAt = 0;
    const unsubscribe = MobCore.useScrollEnd(() => {
        endedAt = performance.now();
    });
    const scrolledAt = await scrollAndTime(1500);
    await waitFor(() => endedAt, { label: 'scrollEnd' });
    unsubscribe();
    ok(
        endedAt - scrolledAt >= 190,
        `fine scroll ${Math.round(endedAt - scrolledAt)}ms dopo l’ultimo scroll, ${Math.round(endedAt - firstScrollAt)}ms dopo lo scroll della sessione precedente`
    );
    await waitMs(300);
});

await test('useScrollStart: unsubscribe di tutti e nuova subscribe entro 200ms, un solo inizio per uno scroll continuo', async () => {
    await closedSessionWithPendingDebounce(MobCore.useScrollStart, () =>
        scrollAndTime(2000)
    );
    let starts = 0;
    const unsubscribe = MobCore.useScrollStart(() => starts++);
    // Scroll continuo (un passo per frame) per 300ms: il debounce della sessione nuova non scade mai, quello vecchio
    // scade a metà.
    const start = performance.now();
    let y = 2000;
    while (performance.now() - start < 300) {
        y += 10;
        window.scrollTo(0, y);
        await frames(1);
    }
    unsubscribe();
    eq(starts, 1, 'inizi di scroll');
    await waitMs(300);
});

await test('useResize: unsubscribe di tutti e nuova subscribe entro 200ms, nessun resize dal debounce precedente', async () => {
    const firstResizeAt = await closedSessionWithPendingDebounce(
        MobCore.useResize,
        resizeAndTime
    );
    let resizedAt = 0;
    const unsubscribe = MobCore.useResize(() => {
        resizedAt = performance.now();
    });
    const triggeredAt = resizeAndTime();
    await waitFor(() => resizedAt, { label: 'resize' });
    unsubscribe();
    ok(
        resizedAt - triggeredAt >= 190,
        `resize ${Math.round(resizedAt - triggeredAt)}ms dopo l’evento, ${Math.round(resizedAt - firstResizeAt)}ms dopo quello della sessione precedente`
    );
});

window.scrollTo(0, 0);
done();
