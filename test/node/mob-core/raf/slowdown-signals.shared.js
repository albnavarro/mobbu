/**
 * Segnali di calo, `MobCore.shouldMakeSomething()` (fps reali sotto i 4/5 del riferimento) e `mustMakeSomething()` (sotto
 * i 3/5): si alzano con un calo vero, non con un'interruzione, o un blocco isolato (INCOERENZA 103,
 * test/docs/INCOERENZE.md).
 *
 * Una frequenza per file, perché la misura degli fps vale per processo: `slowdown-signals-{60,120}hz.test.js`.
 *
 * Spec: src/js/mob/mob-core/events/raf-utils/doc/ARCHITETTURA.md §8.3.
 */
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import {
    advance,
    getNow,
    pendingFrames,
    warmup,
} from '../../../infra/fake-browser.js';

/** Durata (ms) per cui un segnale resta alzato. */
const SIGNAL_TIME = 4000;

/**
 * I segnali si abbassano con un `setTimeout` di 4 secondi: scade con il clock finto, i timer brevi restano reali.
 *
 * @type {{ at: number; cb: () => void }[]}
 */
let timers = [];
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = /** @type {any} */ (
    (/** @type {() => void} */ cb, ms = 0) =>
        ms < SIGNAL_TIME
            ? realSetTimeout(cb, ms)
            : timers.push({ at: getNow() + ms, cb })
);

/** Listener di `visibilitychange` registrati da MobCore all'import (il fake non espone `dispatchEvent`). */
const visibilityListeners = new Set();
const addEventListener = globalThis.addEventListener;
globalThis.addEventListener = (
    /** @type {string} */ type,
    /** @type {any} */ listener,
    /** @type {any} */ options
) => {
    if (type === 'visibilitychange') visibilityListeners.add(listener);
    return addEventListener(type, listener, options);
};

export const { MobCore } =
    await import('../../../../src/js/mob/mob-core/index.js');

/** @param {'hidden' | 'visible'} state */
const setVisibility = (state) => {
    globalThis.document.visibilityState = state;
    for (const listener of visibilityListeners) listener();
};

/** Segnali visti dall'ultimo `beforeEach`. */
const seen = { should: false, must: false };

/** Un frame lungo `ms`, poi i timer scaduti. */
const frame = async (/** @type {number} */ ms) => {
    await advance(ms * 0.999, 1000 / ms);
    const due = timers.filter(({ at }) => at <= getNow());
    timers = timers.filter(({ at }) => at > getNow());
    for (const { cb } of due) cb();
    seen.should ||= MobCore.shouldMakeSomething();
    seen.must ||= MobCore.mustMakeSomething();
};

/**
 * @param {number} ms
 * @param {number[]} durations - Durate dei frame, ripetute in ciclo.
 */
export const frames = async (ms, durations) => {
    const end = getNow() + ms;
    for (let index = 0; getNow() < end; index++)
        await frame(durations[index % durations.length]);
};

/**
 * Misura gli fps (la prima volta) e tiene acceso il loop per 4 secondi, oltre la finestra iniziale senza segnali.
 *
 * @param {number} hz
 * @returns {Promise<() => Promise<void>>} Ferma il loop.
 */
export const startLoop = async (hz) => {
    let isRunning = true;
    const loop = () => {
        if (isRunning)
            MobCore.useNextTick(() => {
                MobCore.useFrame(loop);
            });
    };

    await warmup(hz);
    MobCore.useFrame(loop);
    await frames(4000, [1000 / hz]);

    return async () => {
        isRunning = false;
        await frames(100, [1000 / hz]);
    };
};

/** @param {number} hz */
export const slowdownSignals = (hz) => {
    const nominal = 1000 / hz;
    /** @type {() => Promise<void>} */
    let stop;

    before(async () => {
        stop = await startLoop(hz);
    });

    // Segnali alzati dal test precedente: scadono dopo 4 secondi, poi la finestra torna fluida.
    beforeEach(async () => {
        await frames(SIGNAL_TIME + 3000, [nominal]);
        seen.should = false;
        seen.must = false;
    });

    after(async () => {
        await stop();
        assert.equal(pendingFrames(), 0);
    });

    for (const [label, durations] of /** @type {[string, number[]][]} */ ([
        ['un frame da 90ms', [90]],
        ['un blocco da 150ms', [150]],
        ['cambio di workspace, 30s senza evento', [30_000]],
        [
            'rAF rallentato a 1 al secondo senza evento',
            Array.from({ length: 15 }, () => 1000),
        ],
    ]))
        test(`@${hz}Hz ${label}: nessun segnale`, async () => {
            for (const duration of durations) await frame(duration);
            await frames(1000, [nominal]);
            assert.deepEqual(seen, { should: false, must: false });
        });

    for (const order of /** @type {const} */ (['prima del', 'dopo il']))
        test(`@${hz}Hz ritorno alla tab, visibilitychange ${order} frame: nessun segnale`, async () => {
            setVisibility('hidden');
            if (order === 'prima del') setVisibility('visible');
            await frame(5000);
            if (order === 'dopo il') setVisibility('visible');
            await frames(1000, [nominal]);
            assert.deepEqual(seen, { should: false, must: false });
        });

    test(`@${hz}Hz timestamp arrotondati al ms: nessun segnale`, async () => {
        const short = Math.floor(nominal);
        await frames(5000, [short, short + 1, short]);
        assert.deepEqual(seen, { should: false, must: false });
    });

    test(`@${hz}Hz calo irregolare lungo: segnali alzati entro 300ms e finché dura`, async () => {
        const slow = [1, 2, 3, 2, 1].map((count) => count * nominal);
        await frames(300, slow);
        assert.deepEqual(seen, { should: true, must: true });
        // Il riferimento non scende: dopo i 4 secondi il segnale si rialza.
        await frames(SIGNAL_TIME * 2 + 1000, slow);
        assert.equal(MobCore.shouldMakeSomething(), true);
        assert.equal(MobCore.mustMakeSomething(), true);
    });

    // A 120Hz sono 60fps esatti: dai frame non si distingue da un monitor a 60Hz, il calo ha la precedenza.
    test(`@${hz}Hz calo regolare lungo, un frame perso su due: segnali alzati finché dura`, async () => {
        await frames(300, [nominal * 2]);
        // Il segnale scade ogni 4 secondi e si rialza al frame dopo: mai due frame di fila senza.
        let framesOff = 0;
        const end = getNow() + 20_000;
        while (getNow() < end) {
            await frame(nominal * 2);
            const isOn =
                MobCore.shouldMakeSomething() && MobCore.mustMakeSomething();
            framesOff = isOn ? 0 : framesOff + 1;
            assert.ok(framesOff < 2, 'segnali spenti con il calo in corso');
        }
    });

    test(`@${hz}Hz frame da 40ms con blocchi da 150: il calo si vede, i blocchi no`, async () => {
        await frames(1500, [40, 40, 40, 40, 40, 150]);
        assert.deepEqual(seen, { should: true, must: true });
    });

    test(`@${hz}Hz frame regolari sotto i 60fps: il riferimento non scende sotto 60`, async () => {
        await frames(SIGNAL_TIME * 2 + 1000, [1000 / 30]);
        assert.equal(MobCore.shouldMakeSomething(), true);
        assert.equal(MobCore.mustMakeSomething(), true);
    });
};
