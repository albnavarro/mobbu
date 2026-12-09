/**
 * Superficie browser minima e deterministica per mob-core/mob-motion in Node (zero dipendenze).
 *
 * Va importato PRIMA di mob-core/mob-motion: `handle-frame.js` all'import registra `visibilitychange` e lancia
 * `loadFps()`. Nei file di test: import statico di questo modulo come primo import, oppure librerie con `await
 * import()`.
 *
 * - `requestAnimationFrame` / `cancelAnimationFrame` finti: la coda avanza solo con `advance()`.
 * - `performance.now()` finto: il tempo avanza solo con `advance()`.
 * - `advance(ms, hz)`: esegue i frame a `hz` e tra un frame e l'altro svuota timer e microtask con
 *   `setTimeout(0)`. NON usare `setImmediate`: con `deferredNextTick` il ciclo riparte da un `setTimeout(0)`
 *   (`useNextLoop`) e `setImmediate` può arrivare prima → il loop si ferma dopo pochi frame.
 * - `warmup(hz)`: completa la misura degli fps (`MobCore.useFps`), che avviene una volta per processo. Da chiamare nel
 *   setup del file per rendere i test indipendenti dall'ordine.
 *
 * Vedi src/js/todo/test-concept/MOB-MOTION.md §2.
 */
const target = new EventTarget();
globalThis.addEventListener ??= target.addEventListener.bind(target);
globalThis.removeEventListener ??= target.removeEventListener.bind(target);
globalThis.document ??= /** @type {any} */ ({
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
});

let now = 0;
/** @type {{ id: number; cb: FrameRequestCallback }[]} */
let queue = [];
let lastId = 0;

Object.defineProperty(globalThis.performance, 'now', {
    value: () => now,
    configurable: true,
});

globalThis.requestAnimationFrame = (cb) => {
    queue.push({ id: ++lastId, cb });
    return lastId;
};

globalThis.cancelAnimationFrame = (id) => {
    queue = queue.filter((frame) => frame.id !== id);
};

export const getNow = () => now;

/** Numero di `requestAnimationFrame` in coda: 0 = loop fermo. */
export const pendingFrames = () => queue.length;

/**
 * @param {number} ms - Tempo finto da far scorrere.
 * @param {number} [hz] - Frequenza dei frame (60 Linux, 120 Mac ProMotion).
 */
export const advance = async (ms, hz = 60) => {
    const step = 1000 / hz;
    const end = now + ms;

    while (now < end) {
        now += step;
        const frames = queue;
        queue = [];
        for (const frame of frames) frame.cb(now);
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
};

/**
 * Completa la misura degli fps a `hz`. Una volta per processo: le chiamate successive risolvono subito.
 *
 * @param {number} [hz]
 * @param {number} [maxMs] - Limite di tempo finto oltre cui la misura è considerata bloccata.
 * @returns {Promise<{ averageFPS: number }>}
 */
export const warmup = async (hz = 60, maxMs = 10_000) => {
    const { MobCore } = await import('../../src/js/mob/mob-core/index.js');

    /** @type {{ averageFPS: number } | undefined} */
    let fps;
    MobCore.useFps().then((value) => (fps = value));

    const start = now;
    while (!fps) {
        if (now - start > maxMs)
            throw new Error(
                `warmup(${hz}): useFps non risolto in ${maxMs}ms finti`
            );
        await advance(1000 / hz, hz);
    }

    return fps;
};
