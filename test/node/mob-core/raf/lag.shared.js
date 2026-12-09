/**
 * Lag a loop avviato: un frame molto lungo (main thread bloccato, cambio di workspace del Mac, app in background senza
 * `visibilitychange`) o una tab tornata visibile.
 *
 * Comportamento voluto (decisione 2026-12-09, INCOERENZE §8 in src/js/todo/test-concept): il tempo perso è assorbito
 * in un frame e **non recuperato**; dopo, il tempo del loop scorre come quello reale, senza accelerazioni né salti.
 *
 * Una frequenza per file: `lag-{60,120}hz.test.js`.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, warmup, getNow } from '../../../infra/fake-browser.js';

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

const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');
const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');

/** @param {'hidden' | 'visible'} state */
const setVisibility = (state) => {
    globalThis.document.visibilityState = state;
    for (const listener of visibilityListeners) listener();
};

/** @param {number} hz */
export const lag = (hz) => {
    const frameMs = 1000 / hz;
    const run = (/** @type {number} */ ms) => advance(ms, hz);
    /** Un solo frame dopo `ms` senza frame intermedi. */
    const longFrame = (/** @type {number} */ ms) => advance(ms, 1000 / ms);

    /** Campioni [tempo reale, tempo del loop] da una catena di frame. */
    const sampleLoop = () => {
        /** @type {[number, number][]} */
        const samples = [];
        let running = true;
        const loop = () =>
            MobCore.useFrame(({ time }) => {
                samples.push([getNow(), time]);
                if (running) MobCore.useNextTick(() => loop());
            });
        loop();
        return {
            samples,
            stop: () => (running = false),
            /** Tempo del loop all'ultimo frame prima di `real`. */
            before: (/** @type {number} */ real) =>
                samples.filter(([r]) => r < real).at(-1) ?? [NaN, NaN],
            /** Primo frame da `real` in poi. */
            from: (/** @type {number} */ real) =>
                samples.find(([r]) => r >= real) ?? [NaN, NaN],
        };
    };

    /**
     * Dopo l'evento: il tempo del loop avanza di al più 2 frame nominali sul lag, poi come quello reale.
     *
     * @param {ReturnType<typeof sampleLoop>} loop
     * @param {number} mark Tempo reale prima del lag.
     * @param {number} resume Tempo reale del primo frame dopo il lag.
     */
    const assertAbsorbed = (loop, mark, resume) => {
        const [, beforeTime] = loop.before(mark);
        const [, afterTime] = loop.from(resume);
        const jump = afterTime - beforeTime;
        assert.ok(
            jump <= 2 * Math.round(frameMs) + 1,
            `salto sul lag ${jump}ms`
        );
        const [realA, timeA] = loop.from(resume);
        const [realB, timeB] = loop.from(resume + 5000);
        const speed = (timeB - timeA) / (realB - realA);
        assert.ok(
            Math.abs(speed - 1) <= 0.01,
            `velocità dopo il lag x${speed.toFixed(3)}`
        );
        let maxStep = 0;
        const after = loop.samples.filter(([r]) => r >= resume);
        for (let i = 1; i < after.length; i++)
            maxStep = Math.max(maxStep, after[i][1] - after[i - 1][1]);
        assert.ok(
            maxStep <= Math.ceil(frameMs) + 1,
            `passo massimo dopo il lag ${maxStep}ms`
        );
    };

    before(async () => {
        await warmup(hz);
        MobCore.useFrame(() => {});
        await run(2100);
    });

    for (const [label, gap] of /** @type {const} */ ([
        ['frame bloccato da 300ms', 300],
        ['cambio di workspace di 30s', 30_000],
    ])) {
        test(`@${hz}Hz ${label}: tempo assorbito in un frame, poi tempo reale`, async () => {
            const loop = sampleLoop();
            await run(1000);
            const mark = getNow();
            await longFrame(gap);
            const resume = getNow();
            await run(6000);
            loop.stop();
            await run(100);
            assertAbsorbed(loop, mark, resume);
        });
    }

    for (const order of /** @type {const} */ ([
        'visible prima del frame',
        'visible dopo il frame',
    ])) {
        test(`@${hz}Hz tab nascosta 5s (${order}): tempo assorbito, poi tempo reale`, async () => {
            const loop = sampleLoop();
            await run(1000);
            const mark = getNow();
            setVisibility('hidden');
            if (order === 'visible prima del frame') {
                setVisibility('visible');
                await longFrame(5000);
            } else {
                await longFrame(5000);
                setVisibility('visible');
            }
            const resume = getNow();
            await run(6000);
            loop.stop();
            await run(100);
            assertAbsorbed(loop, mark, resume);
        });
    }

    test(`@${hz}Hz tween interrotto da un lag di 30s: riprende da dove era, durata attiva invariata`, async () => {
        const tween = MobTween.createTimeTween({
            data: { x: 0 },
            duration: 1000,
            ease: 'easeLinear',
        });
        /** @type {[number, number][]} */
        const values = [];
        const start = getNow();
        tween.subscribe(({ x }) => values.push([getNow() - start, x]));
        let doneAt = NaN;
        tween.goTo({ x: 100 }).then(
            () => (doneAt = getNow() - start),
            () => {}
        );
        await run(400);
        const beforeLag = values.at(-1)?.[1] ?? NaN;
        await longFrame(30_000);
        await run(2 * frameMs);
        const afterLag = values.at(-1)?.[1] ?? NaN;
        await run(2000);
        tween.destroy();

        // Lineare 0 → 100 in 1000ms: 0.1 per ms. Tra le due letture: il frame del lag, i 2 frame successivi e quello
        // di consegna (useFrame). Senza assorbimento il valore salterebbe a 100.
        assert.ok(
            afterLag - beforeLag <= (5 * frameMs) / 10,
            `salto del valore ${beforeLag} → ${afterLag}`
        );
        assert.equal(values.at(-1)?.[1], 100);
        // 1000ms di animazione + 30s di lag non recuperati.
        assert.ok(
            Math.abs(doneAt - 31_000) <= 4 * frameMs,
            `completato dopo ${Math.round(doneAt)}ms`
        );
    });
};
