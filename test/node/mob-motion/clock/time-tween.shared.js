/**
 * Time tween con il clock finto, condiviso da `time-tween-<hz>hz.test.js` (una frequenza per processo).
 *
 * Gli stessi valori attesi valgono a 60 e a 120Hz: è il controllo di invarianza rispetto agli fps.
 *
 * Spec: docs/data/mob-motion/tween-spring-lerp.json, docs/snippets/mob-motion/{tween,set,go-to,go-from,go-from-to,stop,
 * pause,subscribe,on-complete,destroy}.js.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getNow } from '../../../infra/fake-browser.js';
import { captureConsole } from '../../mob-core/store/helpers.js';
import { guardLoopStop, setupClock, track, flush } from './helpers.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/**
 * @param {Record<string, any>} [options]
 */
const createTween = (options = {}) =>
    MobTween.createTimeTween({ data: { x: 0 }, duration: 1000, ...options });

/**
 * Registra `[ms dall'inizio, valore]` per ogni callback di subscribe.
 *
 * @param {ReturnType<typeof createTween>} tween
 * @param {string} [prop]
 */
const record = (tween, prop = 'x') => {
    const start = getNow();
    /** @type {[number, number][]} */
    const values = [];
    tween.subscribe((value) => values.push([getNow() - start, value[prop]]));
    return values;
};

/** @param {number} hz */
export const timeTween = (hz) => {
    const frameMs = 1000 / hz;
    const run = (/** @type {number} */ ms) => advance(ms, hz);

    before(() => setupClock(hz));

    guardLoopStop(hz);

    test(`@${hz}Hz goTo: valore finale esatto, Promise risolta, durata = duration`, async () => {
        const tween = createTween();
        const values = record(tween);
        const start = getNow();
        let doneAt = 0;
        const promise = track(
            tween.goTo({ x: 100 }).then(() => (doneAt = getNow() - start))
        );

        await run(900);
        assert.equal(promise.state, 'pending');
        await run(300);

        assert.equal(promise.state, 'resolved');
        assert.equal(values.at(-1)?.[1], 100);
        assert.deepEqual(tween.get(), { x: 100 });
        assert.ok(Math.abs(doneAt - 1000) <= 3 * frameMs, `durata ${doneAt}`);
        // Un valore per frame (+ quello finale ripetuto al completamento), qualche frame di avvio.
        const expectedFrames = (1000 * hz) / 1000;
        assert.ok(
            Math.abs(values.length - expectedFrames) <= 4,
            `${values.length} valori, attesi ~${expectedFrames}`
        );
        for (let i = 1; i < values.length; i++)
            assert.ok(values[i][1] >= values[i - 1][1]);
        tween.destroy();
    });

    // duration >= 0: 0 è un tween istantaneo; un valore negativo (costruttore o goTo) dà un warning e usa il default
    // (1000). Prima il negativo era accettato e il tween finiva al primo frame.
    for (const [label, ctorDuration, goToDuration] of /** @type {const} */ ([
        ['duration negativa nel costruttore', -500, undefined],
        ['duration negativa in goTo', 1000, -500],
    ])) {
        test(`@${hz}Hz ${label}: warning, usa il default (1000ms)`, async (t) => {
            const warnings = captureConsole(t);
            const tween = createTween({ duration: ctorDuration });
            const start = getNow();
            let doneAt = 0;
            const promise = track(
                tween
                    .goTo(
                        { x: 100 },
                        goToDuration === undefined
                            ? {}
                            : { duration: goToDuration }
                    )
                    .then(() => (doneAt = getNow() - start))
            );
            await run(500);
            assert.equal(promise.state, 'pending');
            await run(700);
            assert.equal(promise.state, 'resolved');
            assert.ok(
                Math.abs(doneAt - 1000) <= 3 * frameMs,
                `durata ${doneAt}`
            );
            assert.equal(warnings.length, 1, warnings.join('\n'));
            assert.match(warnings[0], /greater than or equal to 0/);
            tween.destroy();
        });
    }

    // INCOERENZA 39 (corretta): prima si risolveva con x: 0 (ease con 0 / 0 = NaN).
    test(`@${hz}Hz duration 0: nessun warning, valore finale in pochi frame`, async (t) => {
        const warnings = captureConsole(t);
        const tween = createTween({ duration: 0 });
        const promise = track(tween.goTo({ x: 100 }));
        await run(4 * frameMs);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(tween.get(), { x: 100 });
        assert.equal(warnings.length, 0);
        tween.destroy();
    });

    test(`@${hz}Hz goTo: valori intermedi = ease(t / duration), uguali a ogni frequenza`, async () => {
        for (const [ease, fn] of /** @type {const} */ ([
            ['easeLinear', (/** @type {number} */ t) => t],
            ['easeInQuad', (/** @type {number} */ t) => t * t],
            ['easeOutCubic', (/** @type {number} */ t) => 1 - (1 - t) ** 3],
        ])) {
            const tween = createTween({ ease });
            const values = record(tween);
            const promise = track(tween.goTo({ x: 100 }));
            await run(1200);
            assert.equal(promise.state, 'resolved');

            // Primo valore emesso = istante 0 del tween: tempi relativi a quello.
            const t0 = values[0][0];
            for (const target of [250, 500, 750]) {
                const sample = values.find(([t]) => t - t0 >= target);
                assert.ok(sample);
                const expected = 100 * fn((sample[0] - t0) / 1000);
                // Tolleranza: un frame di pendenza massima della curva.
                assert.ok(
                    Math.abs(sample[1] - expected) <=
                        300 * (frameMs / 1000) + 0.5,
                    `${ease} a ${target}ms: ${sample[1]}, atteso ~${expected.toFixed(2)}`
                );
            }
            tween.destroy();
        }
    });

    test(`@${hz}Hz subscribe e onComplete: onComplete una volta con il valore finale`, async () => {
        const tween = createTween({ duration: 300 });
        /** @type {number[]} */
        const completes = [];
        tween.onComplete(({ x }) => completes.push(x));
        const values = record(tween);
        track(tween.goTo({ x: 10 }));
        await run(500);
        assert.deepEqual(completes, [10]);
        assert.equal(values.at(-1)?.[1], 10);
        tween.destroy();
    });

    test(`@${hz}Hz unsubscribe: al massimo il valore del frame già in coda`, async () => {
        const tween = createTween({ duration: 300 });
        let calls = 0;
        const unsubscribe = tween.subscribe(() => calls++);
        track(tween.goTo({ x: 10 }));
        await run(100);
        const before = calls;
        assert.ok(before > 0);
        unsubscribe();
        await run(400);
        // Il frame già accodato usa ancora i subscriber di prima: al massimo un valore in più.
        assert.ok(
            calls <= before + 1,
            `${calls - before} valori dopo unsubscribe`
        );
        tween.destroy();
    });

    // Una Promise per corsa (decisione 2026-12-09): un goTo in corsa riparte pulito dal valore corrente, con durata
    // piena, e restituisce la Promise della corsa, che si risolve all'arrivo alla nuova destinazione.
    test(`@${hz}Hz nuovo goTo durante l’animazione: stessa Promise, si riparte dal valore corrente con durata piena`, async () => {
        const tween = createTween();
        const values = record(tween);
        const firstPromise = tween.goTo({ x: 100 });
        const first = track(firstPromise);
        await run(500);
        const atInterrupt = tween.get().x;
        assert.ok(atInterrupt > 30 && atInterrupt < 70, `${atInterrupt}`);

        const restartAt = getNow();
        const secondPromise = tween.goTo({ x: 0 });
        const second = track(secondPromise);
        assert.equal(secondPromise, firstPromise);
        let doneAt = NaN;
        secondPromise.then(
            () => (doneAt = getNow() - restartAt),
            () => {}
        );
        await flush();
        assert.equal(first.state, 'pending');

        const count = values.length;
        await run(1500);
        assert.equal(first.state, 'resolved');
        assert.equal(second.state, 'resolved');
        assert.equal(tween.get().x, 0);
        // Durata piena (1000ms) dal riavvio.
        assert.ok(
            Math.abs(doneAt - 1000) <= 3 * frameMs,
            `riavvio completato dopo ${doneAt}ms`
        );
        // Nessun salto: il primo valore dopo l'interruzione è vicino a quello corrente.
        assert.ok(
            Math.abs(values[count][1] - atInterrupt) <= 2,
            `${values[count][1]}`
        );
        tween.destroy();
    });

    test(`@${hz}Hz stop: Promise rifiutata, valore fermo, nessun frame successivo`, async () => {
        const tween = createTween();
        const values = record(tween);
        const promise = track(tween.goTo({ x: 100 }));
        await run(300);
        tween.stop();
        await flush();
        assert.equal(promise.state, 'rejected');
        assert.equal(promise.reason, MobCore.ANIMATION_STOP_REJECT);
        assert.equal(tween.isActive(), false);

        const stoppedAt = tween.get().x;
        const count = values.length;
        await run(1000);
        assert.equal(tween.get().x, stoppedAt);
        assert.ok(values.length <= count + 1);
        // Dopo stop, from e to coincidono con il valore corrente.
        assert.deepEqual(tween.getFrom(), { x: stoppedAt });
        assert.deepEqual(tween.getTo(), { x: stoppedAt });
        tween.destroy();
    });

    test(`@${hz}Hz pause/resume: valore fermo in pausa, il tempo di pausa non conta`, async () => {
        const tween = createTween();
        const start = getNow();
        let doneAt = 0;
        const promise = track(
            tween.goTo({ x: 100 }).then(() => (doneAt = getNow() - start))
        );
        await run(400);
        tween.pause();
        await run(2 * frameMs);
        const paused = tween.get().x;
        await run(1000);
        assert.equal(tween.get().x, paused);
        assert.equal(promise.state, 'pending');

        tween.resume();
        await run(1000);
        assert.equal(promise.state, 'resolved');
        assert.equal(tween.get().x, 100);
        // 1000ms di animazione + pausa (2 frame + 1000ms), qualche frame di avvio/ripresa (misurato fino a 5 a 60Hz).
        const expected = 2000 + 2 * frameMs;
        assert.ok(
            Math.abs(doneAt - expected) <= 5 * frameMs + 1,
            `durata ${doneAt}`
        );
        tween.destroy();
    });

    // INCOERENZA 111: il tempo trascorso della corsa precedente entrava in quella nuova, conclusa subito in pausa.
    test(`@${hz}Hz pause prima del primo frame, dalla seconda corsa: fermo in pausa, resume con la durata piena`, async () => {
        const tween = createTween();
        track(tween.goTo({ x: 100 }));
        await run(1500);
        assert.equal(tween.get().x, 100);

        const promise = track(tween.goTo({ x: 200 }));
        await flush();
        tween.pause();
        await run(1000);
        assert.equal(tween.get().x, 100);
        assert.equal(promise.state, 'pending');

        tween.resume();
        await run(500);
        const halfway = tween.get().x;
        assert.ok(halfway > 130 && halfway < 170, `${halfway}`);
        await run(1000);
        assert.equal(promise.state, 'resolved');
        assert.equal(tween.get().x, 200);
        tween.destroy();
    });

    test(`@${hz}Hz set: applica subito il valore (in un frame) e risolve`, async () => {
        const tween = createTween();
        const values = record(tween);
        const promise = track(tween.set({ x: 50 }));
        await run(5 * frameMs);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(tween.get(), { x: 50 });
        assert.ok(values.every(([, x]) => x === 50));
        tween.destroy();
    });

    test(`@${hz}Hz setImmediate: sincrono, nessun callback`, async () => {
        const tween = createTween();
        const values = record(tween);
        tween.setImmediate({ x: 70 });
        assert.deepEqual(tween.get(), { x: 70 });
        assert.deepEqual(tween.getFrom(), { x: 70 });
        assert.deepEqual(tween.getTo(), { x: 70 });
        await run(100);
        assert.equal(values.length, 0);
        tween.destroy();
    });

    test(`@${hz}Hz goFrom: dal valore dato a quello corrente`, async () => {
        const tween = createTween({ data: { x: 10 }, duration: 200 });
        const values = record(tween);
        const promise = track(tween.goFrom({ x: 50 }));
        await run(400);
        assert.equal(promise.state, 'resolved');
        assert.equal(values[0][1], 50);
        assert.equal(values.at(-1)?.[1], 10);
        tween.destroy();
    });

    test(`@${hz}Hz goFromTo: tra due valori dati`, async () => {
        const tween = createTween({ data: { x: 10 }, duration: 200 });
        const values = record(tween);
        const promise = track(tween.goFromTo({ x: 0 }, { x: 20 }));
        await run(400);
        assert.equal(promise.state, 'resolved');
        assert.equal(values[0][1], 0);
        assert.equal(values.at(-1)?.[1], 20);
        tween.destroy();
    });

    test(`@${hz}Hz goFromTo con chiavi diverse: warning, Promise risolta, nessuna animazione`, async (t) => {
        const warnings = captureConsole(t);
        const tween = createTween({ data: { x: 0, y: 0 } });
        const values = record(tween);
        const promise = track(tween.goFromTo({ x: 0 }, { y: 20 }));
        await run(100);
        assert.equal(promise.state, 'resolved');
        assert.equal(values.length, 0);
        assert.equal(warnings.length, 1);
        tween.destroy();
    });

    test(`@${hz}Hz relative: la destinazione si somma al valore corrente`, async () => {
        const tween = createTween({ data: { x: 10 }, duration: 200 });
        track(tween.goTo({ x: 5 }, { relative: true }));
        await run(400);
        assert.equal(tween.get().x, 15);
        // relative del costruttore
        const relative = createTween({
            data: { x: 10 },
            duration: 200,
            relative: true,
        });
        track(relative.goTo({ x: -4 }));
        await run(400);
        assert.equal(relative.get().x, 6);
        tween.destroy();
        relative.destroy();
    });

    test(`@${hz}Hz reverse: anima dalla destinazione al valore corrente`, async () => {
        const tween = createTween({ data: { x: 10 }, duration: 200 });
        const values = record(tween);
        track(tween.goTo({ x: 100 }, { reverse: true }));
        await run(400);
        assert.equal(values[0][1], 100);
        assert.equal(tween.get().x, 10);
        tween.destroy();
    });

    test(`@${hz}Hz valori come funzioni: rivalutati a ogni goTo`, async () => {
        let target = 40;
        const tween = createTween({ duration: 200 });
        const destination = { x: () => target };
        track(tween.goTo(destination));
        await run(400);
        assert.equal(tween.get().x, 40);
        target = 80;
        track(tween.goTo(destination));
        await run(400);
        assert.equal(tween.get().x, 80);
        tween.destroy();
    });

    // Diverso dal sequencer: la funzione è letta una volta alla chiamata, cambiare la variabile in corsa non sposta la
    // destinazione.
    test(`@${hz}Hz valori come funzioni: non rivalutati durante la corsa`, async () => {
        let target = 40;
        const tween = createTween({ duration: 200 });
        track(tween.goTo({ x: () => target }));
        await run(100);
        target = 80;
        await run(300);
        assert.equal(tween.get().x, 40);
        tween.destroy();
    });

    test(`@${hz}Hz valori come funzioni: set, goFrom, goFromTo leggono la funzione alla chiamata`, async () => {
        let from = 10;
        let to = 30;
        const tween = createTween({ duration: 200 });

        track(tween.set({ x: () => from }));
        await run(100);
        assert.equal(tween.get().x, 10);

        const values = record(tween);
        track(tween.goFrom({ x: () => to }));
        await run(400);
        assert.ok(values[0][1] > 10, `${values[0][1]}`);
        assert.equal(tween.get().x, 10);

        from = 50;
        to = 70;
        track(tween.goFromTo({ x: () => from }, { x: () => to }));
        await run(400);
        assert.equal(tween.get().x, 70);
        tween.destroy();
    });

    test(`@${hz}Hz getToNativeType / getFromNativeType: restituiscono la funzione, get() il numero`, async () => {
        const fromFn = () => 5;
        const toFn = () => 25;
        const tween = createTween({ data: { x: 0, y: 0 }, duration: 200 });
        track(tween.goFromTo({ x: fromFn, y: 1 }, { x: toFn, y: 2 }));
        assert.equal(tween.getToNativeType().x, toFn);
        assert.equal(tween.getFromNativeType().x, fromFn);
        assert.equal(tween.getToNativeType().y, 2);
        assert.equal(tween.getFromNativeType().y, 1);
        assert.deepEqual(tween.getTo(), { x: 25, y: 2 });
        assert.deepEqual(tween.getFrom(), { x: 5, y: 1 });
        await run(400);
        assert.deepEqual(tween.get(), { x: 25, y: 2 });
        tween.destroy();
    });

    test(`@${hz}Hz immediate: applica la destinazione senza animazione`, async () => {
        const tween = createTween({ duration: 200 });
        const values = record(tween);
        tween.goTo({ x: 30 }, { immediate: true });
        assert.deepEqual(tween.get(), { x: 30 });
        await run(100);
        assert.equal(values.length, 0);
        tween.destroy();
    });

    test(`@${hz}Hz duration ed ease per singola chiamata, updateEase`, async () => {
        const tween = createTween({ duration: 200 });
        const start = getNow();
        let doneAt = 0;
        track(
            tween
                .goTo({ x: 100 }, { duration: 600 })
                .then(() => (doneAt = getNow() - start))
        );
        await run(800);
        assert.ok(Math.abs(doneAt - 600) <= 3 * frameMs, `durata ${doneAt}`);

        tween.updateEase('easeInQuad');
        const values = record(tween);
        track(tween.goTo({ x: 0 }, { duration: 1000 }));
        await run(1200);
        const t0 = values[0][0];
        const half = values.find(([t]) => t - t0 >= 500);
        assert.ok(half);
        const progress = (half[0] - t0) / 1000;
        assert.ok(
            Math.abs(half[1] - 100 * (1 - progress ** 2)) <= 2,
            `${half[1]}`
        );
        tween.destroy();
    });

    test(`@${hz}Hz duration di default: 1000ms`, async () => {
        const tween = MobTween.createTimeTween({ data: { x: 0 } });
        const start = getNow();
        let doneAt = 0;
        track(tween.goTo({ x: 1 }).then(() => (doneAt = getNow() - start)));
        await run(1200);
        assert.ok(Math.abs(doneAt - 1000) <= 3 * frameMs, `durata ${doneAt}`);
        tween.destroy();
    });

    test(`@${hz}Hz resetData e getInitialData`, async () => {
        const tween = createTween({ data: { x: 5, y: 1 }, duration: 100 });
        track(tween.goTo({ x: 50, y: 2 }));
        await run(300);
        assert.deepEqual(tween.get(), { x: 50, y: 2 });
        assert.deepEqual(tween.getInitialData(), { x: 5, y: 1 });
        tween.resetData();
        assert.deepEqual(tween.get(), { x: 5, y: 1 });
        tween.destroy();
    });

    test(`@${hz}Hz destroy durante l’animazione: Promise rifiutata, nessun callback`, async () => {
        const tween = createTween();
        const values = record(tween);
        const promise = track(tween.goTo({ x: 100 }));
        await run(200);
        tween.destroy();
        await flush();
        assert.equal(promise.state, 'rejected');
        const count = values.length;
        await run(1200);
        assert.ok(values.length <= count + 1);
    });

    test(`@${hz}Hz il loop si ferma a fine animazione`, async () => {
        const { pendingFrames } =
            await import('../../../infra/fake-browser.js');
        const tween = createTween({ duration: 200 });
        track(tween.goTo({ x: 1 }));
        await run(400);
        assert.equal(pendingFrames(), 0);
        tween.destroy();
    });

    // Regressione INCOERENZA 9 (test/docs/INCOERENZE.md): la seconda Promise restava pendente per sempre.
    // Ora è la stessa Promise della prima chiamata; valgono destinazione e opzioni dell'ultima.
    test(`@${hz}Hz due goTo nello stesso tick: stessa Promise, risolta all'arrivo dell'ultima destinazione`, async () => {
        const tween = createTween({ duration: 1000 });
        const start = getNow();
        const firstPromise = tween.goTo({ x: 100 });
        const secondPromise = tween.goTo({ x: 50 }, { duration: 300 });
        assert.equal(secondPromise, firstPromise);
        const state = track(firstPromise);
        let doneAt = NaN;
        firstPromise.then(
            () => (doneAt = getNow() - start),
            () => {}
        );
        await run(1500);
        assert.equal(state.state, 'resolved');
        assert.equal(tween.get().x, 50);
        assert.ok(
            Math.abs(doneAt - 300) <= 3 * frameMs,
            `completato dopo ${doneAt}ms`
        );
        tween.destroy();
    });

    test(`@${hz}Hz molti goTo in corsa (mouse trail): una sola Promise, nessun rifiuto, risolta alla fine`, async () => {
        const tween = createTween({ duration: 200 });
        const firstPromise = tween.goTo({ x: 0 });
        const state = track(firstPromise);
        for (let i = 1; i <= 30; i++) {
            await run(frameMs);
            assert.equal(tween.goTo({ x: i * 10 }), firstPromise);
            assert.equal(state.state, 'pending');
        }
        await run(1000);
        assert.equal(state.state, 'resolved');
        assert.equal(tween.get().x, 300);
        tween.destroy();
    });

    test(`@${hz}Hz goFrom e set in corsa: stessa Promise; set conclude la corsa e la risolve`, async () => {
        const tween = createTween();
        const firstPromise = tween.goTo({ x: 100 });
        const state = track(firstPromise);
        await run(300);
        assert.equal(tween.goFrom({ x: 40 }), firstPromise);
        await run(200);
        assert.equal(state.state, 'pending');
        // set è una corsa da 1ms: arriva subito e chiude la corsa, risolvendo la Promise.
        assert.equal(tween.set({ x: 10 }), firstPromise);
        await run(100);
        assert.equal(state.state, 'resolved');
        assert.equal(tween.get().x, 10);
        // Una chiamata dopo la fine apre una corsa nuova.
        const next = tween.goTo({ x: 20 });
        assert.notEqual(next, firstPromise);
        track(next);
        tween.stop();
        await flush();
        tween.destroy();
    });

    // Regressioni (INCOERENZA 9, verifica finale): l'avvio in attesa degli fps partiva anche dopo la chiusura della corsa.
    test(`@${hz}Hz goTo e stop nello stesso tick: Promise rifiutata, il tween non parte`, async () => {
        const tween = createTween();
        const values = record(tween);
        const state = track(tween.goTo({ x: 100 }));
        tween.stop();
        await run(1500);
        assert.equal(state.state, 'rejected');
        assert.equal(values.length, 0);
        assert.equal(tween.get().x, 0);
        tween.destroy();
    });

    test(`@${hz}Hz goTo e goTo immediate nello stesso tick: Promise risolta, valore fermo a destinazione`, async () => {
        const tween = createTween();
        const state = track(tween.goTo({ x: 100 }));
        tween.goTo({ x: 70 }, { immediate: true });
        await run(1500);
        assert.equal(state.state, 'resolved');
        assert.equal(tween.get().x, 70);
        tween.destroy();
    });

    // Il time tween non rifiuta le chiamate in pausa (spring e lerp sì): toglie la pausa e riparte, stessa Promise.
    test(`@${hz}Hz goTo in pausa: toglie la pausa e riparte, stessa Promise`, async () => {
        const tween = createTween();
        const firstPromise = tween.goTo({ x: 100 });
        const state = track(firstPromise);
        await run(300);
        tween.pause();
        await run(100);
        assert.equal(tween.goTo({ x: 0 }), firstPromise);
        await run(1500);
        assert.equal(state.state, 'resolved');
        assert.equal(tween.get().x, 0);
        tween.destroy();
    });

    test(`@${hz}Hz goTo immediate in corsa: arrivo immediato, la Promise della corsa si risolve`, async () => {
        const tween = createTween();
        const state = track(tween.goTo({ x: 100 }));
        await run(300);
        tween.goTo({ x: 70 }, { immediate: true });
        await flush();
        assert.equal(state.state, 'resolved');
        assert.equal(tween.get().x, 70);
        await run(500);
        assert.equal(tween.get().x, 70);
        tween.destroy();
    });
};
