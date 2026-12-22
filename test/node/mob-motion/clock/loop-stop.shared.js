/**
 * Il loop rAF di MobCore si ferma quando le animazioni hanno finito, condiviso da `loop-stop-<hz>hz.test.js`.
 *
 * Un loop che non si ferma non dà errori e non sporca i valori: consuma CPU e batteria in silenzio. Il loop resta vivo
 * finché c'è almeno una di queste code (`nextTickFn` in handle-frame.js):
 *
 * - Callback di `useFrame` (ogni animazione si riaccoda finché disegna).
 * - `useFrameIndex` in attesa.
 * - Entry di `useCache` non ancora consegnate (`getCacheCounter() > 0`): lo stagger con `subscribeCache`.
 *
 * Il rischio è nella cache: una entry che non verrà mai consegnata (chiave di frame già passata, subscriber rimosso
 * senza scalare il contatore, freeze mai sbloccato) tiene il contatore sopra 0 e il loop gira all'infinito. Per questo
 * ogni scenario controlla sia l'effetto (`pendingFrames() === 0`) sia la causa (`getCacheCounter() === 0`), soprattutto
 * nei percorsi di interruzione: stop, pause, destroy, unsubscribe, goTo sopra un goTo.
 *
 * Pausa (comportamento voluto, non un leak):
 *
 * - Lo stagger in pausa NON ferma il loop: `freeze` lascia le entry nella cache (contatore > 0) e `fire` le salta. Il
 *   loop gira a vuoto finché non arriva resume/stop/destroy, che le sblocca o le pulisce.
 * - Senza entry in cache spring e lerp in pausa lasciano fermare il loop (`#isRunning = false`, resume lo riavvia). Il
 *   time tween invece continua a disegnare in pausa per accumulare `#pauseTime`: il suo loop resta vivo comunque.
 *
 * Spec: docs/data/mob-motion/stagger.json, docs/data/mob-motion/tween-spring-lerp.json.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, pendingFrames } from '../../../infra/fake-browser.js';
import { assertIdle, guardLoopStop, setupClock, track } from './helpers.js';

const { MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/** Numero di subscriber con stagger. */
const COUNT = 4;

/** Stagger tra due subscriber (frame a 60fps): 4 subscriber ≈ 500ms tra il primo e l'ultimo. */
const EACH = 10;

/**
 * Il loop è vivo perché la cache ha entry congelate.
 *
 * @param {string} label
 */
const assertAliveByCache = (label) => {
    assert.ok(
        MobCore.useCache.getCacheCounter() > 0,
        `${label}: la cache dovrebbe avere entry congelate`
    );
    assert.ok(pendingFrames() > 0, `${label}: il loop dovrebbe girare`);
};

/** @param {number} hz */
export const loopStop = (hz) => {
    const run = (/** @type {number} */ ms) => advance(ms, hz);

    /** Tempo abbondante per far finire qualunque scenario (spring gentle + stagger compresi). */
    const settle = () => run(5000);

    /**
     * @param {'tween' | 'spring' | 'lerp'} kind
     * @param {Record<string, any> | undefined} stagger
     */
    const create = (kind, stagger) => {
        if (kind === 'tween')
            return MobTween.createTimeTween({
                data: { x: 0 },
                duration: 500,
                stagger,
            });
        if (kind === 'spring')
            return MobTween.createSpring({
                data: { x: 0 },
                config: 'gentle',
                stagger,
            });
        return MobTween.createLerp({ data: { x: 0 }, stagger });
    };

    /**
     * Animazione con `COUNT` subscriber in cache e stagger `EACH`.
     *
     * @param {'tween' | 'spring' | 'lerp'} kind
     * @param {Record<string, any>} [stagger]
     */
    const createStaggered = (kind, stagger = { each: EACH }) => {
        const tween = create(kind, stagger);
        const unsubscribes = Array.from({ length: COUNT }, () =>
            tween.subscribeCache(() => {})
        );
        return { tween, unsubscribes };
    };

    before(async () => {
        await setupClock(hz);
        await settle();
        await assertIdle('dopo il setup');
    });

    guardLoopStop(hz);

    /**
     * Scenari comuni a time tween, spring e lerp. `run(150)`: a metà stagger, i primi subscriber hanno valori, gli
     * ultimi hanno ancora entry in cache.
     */
    for (const kind of /** @type {const} */ (['tween', 'spring', 'lerp'])) {
        test(`@${hz}Hz ${kind} + stagger: fine naturale, loop fermo senza destroy`, async () => {
            const { tween } = createStaggered(kind);
            const promise = track(tween.goTo({ x: 100 }));
            await settle();
            assert.equal(promise.state, 'resolved');
            await assertIdle(kind);
            tween.destroy();
            await assertIdle(`${kind} dopo destroy`);
        });

        test(`@${hz}Hz ${kind} + stagger (waitComplete, from end): fine naturale, loop fermo`, async () => {
            const { tween } = createStaggered(kind, {
                each: EACH,
                from: 'end',
                waitComplete: true,
            });
            track(tween.goTo({ x: 100 }));
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: stop() a metà, loop fermo`, async () => {
            const { tween } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            tween.stop();
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: stop({ clearCache: false }) a metà, le entry arrivano e il loop si ferma`, async () => {
            const { tween } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            tween.stop({ clearCache: false });
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: in pausa le entry congelate tengono vivo il loop; resume lo lascia fermare`, async () => {
            const { tween } = createStaggered(kind);
            const promise = track(tween.goTo({ x: 100 }));
            await run(150);
            tween.pause();
            await run(2000);
            assertAliveByCache(`${kind} in pausa`);
            tween.resume();
            await settle();
            assert.equal(promise.state, 'resolved');
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: pausa poi stop() senza resume, loop fermo`, async () => {
            const { tween } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            tween.pause();
            await run(500);
            tween.stop();
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: pausa poi stop({ clearCache: false }), le entry arrivano e il loop si ferma`, async () => {
            const { tween } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            tween.pause();
            await run(500);
            tween.stop({ clearCache: false });
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: pausa poi destroy, loop fermo`, async () => {
            const { tween } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            tween.pause();
            await run(500);
            tween.destroy();
            await settle();
            await assertIdle(kind);
        });

        test(`@${hz}Hz ${kind} + stagger: destroy a metà, loop fermo`, async () => {
            const { tween } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            tween.destroy();
            await settle();
            await assertIdle(kind);
        });

        test(`@${hz}Hz ${kind} + stagger: goTo sopra un goTo a metà, loop fermo`, async () => {
            const { tween } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            track(tween.goTo({ x: 30 }));
            await run(100);
            track(tween.goTo({ x: 80 }));
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: unsubscribe di un subscriber a metà, loop fermo`, async () => {
            const { tween, unsubscribes } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            unsubscribes[COUNT - 1]();
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: unsubscribe di tutti i subscriber a metà, loop fermo`, async () => {
            const { tween, unsubscribes } = createStaggered(kind);
            track(tween.goTo({ x: 100 }));
            await run(150);
            for (const unsubscribe of unsubscribes) unsubscribe();
            await settle();
            await assertIdle(kind);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind} + stagger: pausa e resume ripetuti, loop fermo`, async () => {
            const { tween } = createStaggered(kind);
            const promise = track(tween.goTo({ x: 100 }));
            for (let i = 0; i < 5; i++) {
                await run(70);
                tween.pause();
                await run(70);
                tween.resume();
            }
            await settle();
            assert.equal(promise.state, 'resolved');
            await assertIdle(kind);
            tween.destroy();
        });
    }

    /**
     * Catena: un subscriber in cache di un tween staggerato pilota un sequencer staggerato con `draw({ useFrame: true
     * })` (disegno sincrono, come fanno sync timeline e scroller). Il draw avviene dentro `handleCache.fire`: l'entry
     * del primo elemento (frame 0) finirebbe su una chiave già eseguita senza il segnalibro `firedFrame` di
     * handle-cache.js, il contatore non tornerebbe mai a 0 e il loop girerebbe all'infinito.
     *
     * Un `goTo`/`set` chiamato dallo stesso callback non passa da qui: il tween disegna sempre dentro un `useFrame`.
     */
    test(`@${hz}Hz catena: subscriber in cache che disegna un sequencer staggerato, loop fermo`, async () => {
        const { tween } = createStaggered('tween');
        const sequencer = MobTween.createSequencer({
            data: { x: 0 },
            duration: 10,
            stagger: { each: EACH },
        }).goTo({ x: 100 }, { start: 0, end: 10 });
        for (let i = 0; i < COUNT; i++) sequencer.subscribeCache(() => {});
        sequencer.initializeStagger();
        tween.subscribeCache(({ x }) =>
            sequencer.draw({ partial: x / 10, useFrame: true })
        );
        track(tween.goTo({ x: 100 }));
        await settle();
        await assertIdle('catena');
        tween.destroy();
        sequencer.destroy();
    });

    /**
     * Lerp che non arriva mai (fix 9cab1111f, `lerpGetValuesOnDraw`). Il passo per frame è circa `distanza * velocity * 60 /
     * fps`: quando scende sotto 0.00005 l'arrotondamento a 4 decimali restituisce lo stesso valore e il lerp non si
     * avvicina più. Il blocco avviene a distanza ≈ `0.00005 * fps / (60 * velocity)`: se è oltre `precision` il lerp
     * non si assesta, la Promise non si risolve e il loop gira all'infinito. Più alta la frequenza, più alta la soglia:
     * con i default (velocity 0.06, precision 0.01) nessuna frequenza ci arriva, per questo serve uno sweep.
     *
     * | velocity | precision | blocco a 60Hz | blocco a 120Hz |
     * | -------- | --------- | ------------- | -------------- |
     * | 0.06     | 0.001     | 0.00083 (ok)  | 0.0017 (oltre) |
     * | 0.005    | 0.01      | 0.01 (limite) | 0.02 (oltre)   |
     * | 0.02     | 0.0001    | 0.0025        | 0.005          |
     */
    for (const [velocity, precision] of /** @type {const} */ ([
        [0.06, 0.01],
        [0.06, 0.001],
        [0.005, 0.01],
        [0.02, 0.0001],
        [1, 0.01],
    ])) {
        test(`@${hz}Hz lerp velocity ${velocity} precision ${precision}: arriva esatto in entrambe le direzioni, loop fermo`, async () => {
            const lerp = MobTween.createLerp({
                data: { x: 0 },
                velocity,
                precision,
            });
            /** @type {number | undefined} */
            let last;
            lerp.subscribe(({ x }) => (last = x));

            for (const target of [2, 0]) {
                const promise = track(lerp.goTo({ x: target }));
                // Velocity 0.005 da 2 a 0: ~18s finti a qualunque frequenza.
                for (let i = 0; i < 120 && promise.state === 'pending'; i++)
                    await run(500);
                assert.equal(
                    promise.state,
                    'resolved',
                    `verso ${target}: mai arrivato (fermo a ${lerp.get().x})`
                );
                await run(100);
                assert.equal(last, target);
                await assertIdle(`lerp verso ${target}`);
            }
            lerp.destroy();
        });
    }

    /**
     * Pausa senza entry in cache: spring e lerp lasciano fermare il loop, il time tween no (disegna in pausa per
     * accumulare il tempo di pausa).
     */
    for (const kind of /** @type {const} */ (['spring', 'lerp'])) {
        test(`@${hz}Hz ${kind} senza stagger: in pausa il loop si ferma, resume lo riavvia e finisce`, async () => {
            const tween = create(kind, undefined);
            tween.subscribe(() => {});
            const promise = track(tween.goTo({ x: 100 }));
            await run(150);
            tween.pause();
            await run(500);
            await assertIdle(`${kind} in pausa`);
            tween.resume();
            await settle();
            assert.equal(promise.state, 'resolved');
            await assertIdle(kind);
            tween.destroy();
        });
    }

    test(`@${hz}Hz tween senza stagger: in pausa il loop resta vivo (accumula il tempo di pausa), stop lo ferma`, async () => {
        const tween = create('tween', undefined);
        tween.subscribe(() => {});
        track(tween.goTo({ x: 100 }));
        await run(150);
        tween.pause();
        await run(500);
        assert.equal(MobCore.useCache.getCacheCounter(), 0);
        assert.ok(pendingFrames() > 0, 'tween in pausa: il loop gira');
        tween.stop();
        await settle();
        await assertIdle('tween');
        tween.destroy();
    });

    /**
     * Sync timeline con un sequencer staggerato: `COUNT` subscriber in cache, stagger `EACH`.
     *
     * @param {Record<string, any>} [options]
     */
    const createSync = (options = {}) => {
        const sequencer = MobTween.createSequencer({
            data: { x: 0 },
            duration: 10,
            stagger: { each: EACH },
        }).goTo({ x: 100 }, { start: 0, end: 10 });
        const unsubscribes = Array.from({ length: COUNT }, () =>
            sequencer.subscribeCache(() => {})
        );
        const timeline = MobTimeline.createSyncTimeline({
            duration: 1000,
            ...options,
        }).add(sequencer);
        return { timeline, sequencer, unsubscribes };
    };

    test(`@${hz}Hz sync timeline + sequencer staggerato: fine naturale, loop fermo senza destroy`, async () => {
        const { timeline } = createSync();
        const promise = track(timeline.play());
        await settle();
        assert.equal(promise.state, 'resolved');
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: repeat 2 e yoyo, loop fermo`, async () => {
        const { timeline } = createSync({ repeat: 2, yoyo: true });
        track(timeline.play());
        await run(3000);
        await settle();
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: stop() a metà, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(400);
        timeline.stop();
        await settle();
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: stop({ clearCache: false }) a metà, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(400);
        timeline.stop({ clearCache: false });
        await settle();
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: pausa poi resume, loop fermo`, async () => {
        const { timeline } = createSync();
        const promise = track(timeline.play());
        await run(400);
        timeline.pause();
        await run(1000);
        assert.ok(pendingFrames() > 0, 'sync timeline in pausa: il loop gira');
        timeline.resume();
        await settle();
        assert.equal(promise.state, 'resolved');
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: pause({ freezeCache: false }) poi stop, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(400);
        timeline.pause({ freezeCache: false });
        await run(1000);
        timeline.stop();
        await settle();
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: pausa poi stop senza resume, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(400);
        timeline.pause();
        await run(500);
        timeline.stop();
        await settle();
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: reverse a metà, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(400);
        timeline.reverse();
        await run(200);
        timeline.reverse();
        await settle();
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: play sopra un play e playReverse, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(300);
        track(timeline.play());
        await run(300);
        track(timeline.playReverse());
        await settle();
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: destroy a metà, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(400);
        timeline.destroy();
        await settle();
        await assertIdle('sync timeline');
    });

    test(`@${hz}Hz sync timeline + sequencer staggerato: pausa poi destroy, loop fermo`, async () => {
        const { timeline } = createSync();
        track(timeline.play());
        await run(400);
        timeline.pause();
        await run(500);
        timeline.destroy();
        await settle();
        await assertIdle('sync timeline');
    });

    test(`@${hz}Hz sync timeline + createStaggers e master sequencer: fine naturale, stop e pausa, loop fermo`, async () => {
        const items = Array.from({ length: COUNT }, (_, index) => ({ index }));
        const build = () => {
            const master = MobTween.createMasterSequencer();
            const staggers = MobTween.createStaggers({
                items,
                stagger: { each: 5 },
                duration: 10,
            });
            for (const { start, end } of staggers) {
                const sequencer = MobTween.createSequencer({
                    data: { x: 0 },
                    duration: 10,
                }).goTo({ x: 100 }, { start, end });
                sequencer.subscribe(() => {});
                master.add(sequencer);
            }
            return MobTimeline.createSyncTimeline({ duration: 1000 }).add(
                master
            );
        };

        const natural = build();
        track(natural.play());
        await settle();
        await assertIdle('master: fine naturale');
        natural.destroy();

        const stopped = build();
        track(stopped.play());
        await run(400);
        stopped.stop();
        await settle();
        await assertIdle('master: stop');
        stopped.destroy();

        const paused = build();
        track(paused.play());
        await run(400);
        paused.pause();
        await run(500);
        paused.resume();
        await settle();
        await assertIdle('master: pausa/resume');
        paused.destroy();
    });

    /**
     * Async timeline con due tween staggerati in sequenza.
     */
    const createAsync = () => {
        const a = createStaggered('tween');
        const b = createStaggered('spring');
        const timeline = MobTimeline.createAsyncTimeline({ repeat: 1 })
            .goTo(a.tween, { x: 100 })
            .goTo(b.tween, { x: 50 })
            .goTo(a.tween, { x: 0 });
        const destroy = () => {
            timeline.destroy();
            a.tween.destroy();
            b.tween.destroy();
        };
        return { timeline, destroy };
    };

    test(`@${hz}Hz async timeline + tween staggerati: fine naturale, loop fermo senza destroy`, async () => {
        const { timeline, destroy } = createAsync();
        const promise = track(timeline.play());
        await settle();
        await settle();
        assert.equal(promise.state, 'resolved');
        await assertIdle('async timeline');
        destroy();
    });

    test(`@${hz}Hz async timeline + tween staggerati: stop() a metà, loop fermo`, async () => {
        const { timeline, destroy } = createAsync();
        track(timeline.play());
        await run(700);
        timeline.stop();
        await settle();
        await assertIdle('async timeline');
        destroy();
    });

    test(`@${hz}Hz async timeline + tween staggerati: pausa poi resume, loop fermo`, async () => {
        const { timeline, destroy } = createAsync();
        const promise = track(timeline.play());
        await run(700);
        timeline.pause();
        await run(1000);
        timeline.resume();
        await settle();
        await settle();
        assert.equal(promise.state, 'resolved');
        await assertIdle('async timeline');
        destroy();
    });

    test(`@${hz}Hz stop() dentro il proprio subscribeCache: un'altra timeline con stagger consegna tutti i valori finali`, async () => {
        // INCOERENZA 101: ogni stop dal proprio callback toglieva 1 di troppo al contatore della cache; con il contatore
        // negativo il loop si fermava prima delle ultime consegne, anche di animazioni non collegate.
        for (let i = 0; i < 3; i++) {
            const tween = create('tween', { each: EACH });
            let calls = 0;
            tween.subscribeCache(() => {
                calls++;
                if (calls === 5) tween.stop();
            });
            track(tween.goTo({ x: 100 }));
            await run(1000);
            assert.equal(calls, 5);
            await assertIdle('stop dal proprio callback');
            tween.destroy();
        }

        const sequencer = MobTween.createSequencer({
            data: { x: 0 },
            duration: 10,
            stagger: { each: EACH },
        });
        sequencer.goTo({ x: 100 }, { start: 0, end: 10 });
        const last = Array.from({ length: COUNT }, () => 0);
        for (const index of last.keys())
            sequencer.subscribeCache(({ x }) => (last[index] = x));
        const timeline = MobTimeline.createSyncTimeline({
            duration: 500,
            repeat: 1,
        });
        timeline.add(sequencer);
        track(timeline.play());
        await settle();
        assert.deepEqual(last, [100, 100, 100, 100]);
        await assertIdle('sync timeline');
        timeline.destroy();
    });

    test(`@${hz}Hz async timeline + tween staggerati: pausa poi stop, loop fermo`, async () => {
        const { timeline, destroy } = createAsync();
        track(timeline.play());
        await run(700);
        timeline.pause();
        await run(500);
        timeline.stop();
        await settle();
        await assertIdle('async timeline');
        destroy();
    });

    test(`@${hz}Hz async timeline + tween staggerati: play sopra un play, loop fermo`, async () => {
        const { timeline, destroy } = createAsync();
        track(timeline.play());
        await run(400);
        track(timeline.play());
        await settle();
        await settle();
        await assertIdle('async timeline');
        destroy();
    });

    test(`@${hz}Hz async timeline + tween staggerati: destroy a metà, loop fermo`, async () => {
        const { timeline, destroy } = createAsync();
        track(timeline.play());
        await run(700);
        destroy();
        await settle();
        await assertIdle('async timeline');
    });
};
