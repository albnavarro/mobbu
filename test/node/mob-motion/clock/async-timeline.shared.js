/**
 * Async timeline con il clock finto, condiviso da `async-timeline-<hz>hz.test.js` (una frequenza per processo).
 *
 * Due time tween lineari: `a` (x, 200ms) e `b` (y, 300ms). Le durate in ms devono essere le stesse a 60 e 120Hz.
 * `addAsync` si risolve con `MobCore.useFrameIndex` (clock finto), non con `setTimeout` (tempo reale).
 *
 * `play()` passa la propria Promise al `playReverse` interno (INCOERENZA 12): nessuna rejection interna non gestita, e
 * uno `stop()` o un nuovo `play()` durante la fase iniziale rifiutano la Promise del `play()` in corso.
 *
 * Spec: docs/data/mob-motion/async-timeline.json, docs/snippets/mob-motion/async-timeline*.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getNow } from '../../../infra/fake-browser.js';
import { captureConsole } from '../../mob-core/store/helpers.js';
import { guardLoopStop, setupClock, track, flush } from './helpers.js';

const { MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/**
 * @param {Record<string, any>} [options]
 */
const createTimeline = (options = {}) =>
    MobTimeline.createAsyncTimeline({ repeat: 1, ...options });

/**
 * Esegue `fn` raccogliendo le rejection non gestite.
 *
 * @param {() => Promise<void>} fn
 */
const collectUnhandled = async (fn) => {
    /** @type {unknown[]} */
    const errors = [];
    const onError = (/** @type {unknown} */ error) => errors.push(error);
    process.on('unhandledRejection', onError);
    try {
        await fn();
        await flush();
    } finally {
        process.off('unhandledRejection', onError);
    }
    return errors;
};

/** @param {number} hz */
export const asyncTimeline = (hz) => {
    const frameMs = 1000 / hz;
    const run = (/** @type {number} */ ms) => advance(ms, hz);

    const create = () => {
        const a = MobTween.createTimeTween({
            data: { x: 0 },
            duration: 200,
            ease: 'easeLinear',
        });
        const b = MobTween.createTimeTween({
            data: { y: 0 },
            duration: 300,
            ease: 'easeLinear',
        });
        const start = getNow();
        const elapsed = () => getNow() - start;
        /** @type {[string, number, number][]} */
        const log = [];
        a.subscribe(({ x }) => log.push(['a', elapsed(), x]));
        b.subscribe(({ y }) => log.push(['b', elapsed(), y]));
        /**
         * Istanti di inizio e fine dei tratti in cui il valore di `key` cambia, in ordine.
         *
         * @param {string} key
         */
        const moves = (key) => {
            /** @type {{ from: number; to: number; start: number; end: number }[]} */
            const result = [];
            const own = log.filter(([k]) => k === key);
            for (let i = 1; i < own.length; i++) {
                const [, t, value] = own[i];
                const previous = own[i - 1][2];
                if (value === previous) continue;
                const current = result.at(-1);
                if (current && own[i - 1][1] === current.end) {
                    current.end = t;
                    current.to = value;
                } else {
                    result.push({
                        from: previous,
                        to: value,
                        start: own[i - 1][1],
                        end: t,
                    });
                }
            }
            return result;
        };
        return { a, b, elapsed, log, moves };
    };

    before(async () => {
        await setupClock(hz);
    });

    guardLoopStop(hz);

    // INCOERENZA 90 (test/docs/INCOERENZE.md): `MobCore.checkType(Function, ...)` scartava le funzioni async.
    test(`@${hz}Hz funzioni async: add eseguita senza attenderla, addAsync attende resolve`, async (t) => {
        const warnings = captureConsole(t);
        const { a, b, elapsed, moves } = create();
        /** @type {[string, number][]} */
        const events = [];
        const timeline = createTimeline()
            .add(async () => {
                events.push(['add', elapsed()]);
                await new Promise(() => {}); // mai risolta
            })
            .goTo(a, { x: 100 })
            .addAsync(async ({ resolve }) => {
                events.push(['addAsync', elapsed()]);
                await new Promise((done) => {
                    MobCore.useFrameIndex(
                        () => done(undefined),
                        Math.round(hz / 10)
                    );
                });
                events.push(['resolve', elapsed()]);
                resolve();
            })
            .goTo(b, { y: 50 });
        const promise = track(timeline.play());
        await run(2000);

        assert.equal(promise.state, 'resolved');
        assert.deepEqual(
            events.map(([name]) => name),
            ['add', 'addAsync', 'resolve']
        );
        assert.deepEqual(a.get(), { x: 100 });
        assert.deepEqual(b.get(), { y: 50 });
        const [, [, asyncAt], [, resolvedAt]] = events;
        assert.ok(resolvedAt - asyncAt >= 100 - frameMs);
        assert.ok(moves('b')[0].start >= resolvedAt, 'attende resolve');
        assert.equal(warnings.length, 0);
        timeline.destroy();
        a.destroy();
        b.destroy();
    });

    test(`@${hz}Hz sequenza: goTo, add, addAsync in ordine, durate rispettate, Promise risolta`, async () => {
        const { a, b, elapsed, moves } = create();
        /** @type {[string, number][]} */
        const events = [];
        const timeline = createTimeline()
            .goTo(a, { x: 100 })
            .add(() => events.push(['add', elapsed()]))
            .goTo(b, { y: 50 })
            .addAsync(({ resolve }) => {
                events.push(['addAsync', elapsed()]);
                MobCore.useFrameIndex(() => resolve(), Math.round(hz / 10));
            })
            .goTo(a, { x: 0 });
        timeline.onComplete(() => events.push(['complete', elapsed()]));
        timeline.onLoopEnd(({ loop, direction }) =>
            events.push([`loop ${loop} ${direction}`, elapsed()])
        );
        const play = timeline.play();
        const promise = track(play);
        let doneAt = NaN;
        play.then(
            () => (doneAt = elapsed()),
            () => {}
        );
        await run(2000);

        assert.equal(promise.state, 'resolved');
        assert.deepEqual(a.get(), { x: 0 });
        assert.deepEqual(b.get(), { y: 50 });
        assert.deepEqual(
            moves('a').map(({ from, to }) => [from, to]),
            [
                [0, 100],
                [100, 0],
            ]
        );
        const [aUp, aDown] = moves('a');
        const [bUp] = moves('b');
        for (const [move, duration] of /** @type {const} */ ([
            [aUp, 200],
            [bUp, 300],
            [aDown, 200],
        ]))
            assert.ok(
                Math.abs(move.end - move.start - duration) <= 2 * frameMs + 1,
                `durata ${move.end - move.start}, attesa ${duration}`
            );
        // add tra a e b, addAsync tra b e il ritorno di a (che aspetta ~100ms). Le funzioni scattano un frame prima
        // che arrivi l'ultimo valore del passo precedente (consegnato con useFrame): tolleranza 1 frame + 1ms.
        const at = (/** @type {string} */ name) =>
            events.find(([n]) => n === name)?.[1] ?? NaN;
        assert.ok(
            at('add') >= aUp.end - frameMs - 1 &&
                at('add') <= bUp.start + frameMs,
            `add a ${at('add')}`
        );
        assert.ok(
            at('addAsync') >= bUp.end - frameMs - 1 &&
                at('addAsync') <= aDown.start,
            `addAsync a ${at('addAsync')}`
        );
        assert.ok(
            aDown.start - at('addAsync') >= 90,
            `attesa addAsync ${aDown.start - at('addAsync')}`
        );
        assert.deepEqual(
            events
                .map(([name]) => name)
                .filter((name) => name !== 'add' && name !== 'addAsync'),
            ['complete']
        );
        assert.ok(
            // Dopo le set finali dell'autoSet: 5 frame a 60 e 120Hz (un numero di frame, non di ms).
            doneAt >= aDown.end && doneAt - aDown.end <= 6 * frameMs + 1,
            `risolta a ${doneAt}, fine ${aDown.end}`
        );
        timeline.destroy();
    });

    test(`@${hz}Hz createGroup: in parallelo; waitComplete aspetta il più lungo, altrimenti il primo`, async () => {
        const nextStart = async (/** @type {boolean} */ waitComplete) => {
            const { a, b, moves } = create();
            const timeline = createTimeline()
                .createGroup({ waitComplete })
                .goTo(a, { x: 100 })
                .goTo(b, { y: 50 })
                .closeGroup()
                .goTo(a, { x: 0 });
            const promise = track(timeline.play());
            await run(2000);
            assert.equal(promise.state, 'resolved');
            const [aUp, aDown] = moves('a');
            const [bUp] = moves('b');
            assert.ok(
                Math.abs(aUp.start - bUp.start) <= frameMs + 1,
                'partenza insieme'
            );
            timeline.destroy();
            return aDown.start - aUp.start;
        };
        const waiting = await nextStart(true);
        const notWaiting = await nextStart(false);
        assert.ok(
            Math.abs(waiting - 300) <= 3 * frameMs,
            `waitComplete: ${waiting}`
        );
        assert.ok(
            Math.abs(notWaiting - 200) <= 3 * frameMs,
            `senza waitComplete: ${notWaiting}`
        );
    });

    test(`@${hz}Hz repeat 3 + yoyo: giri alterni, onLoopEnd con direzione, fine in avanti`, async () => {
        const { a, b, moves } = create();
        /** @type {string[]} */
        const loops = [];
        const timeline = createTimeline({ repeat: 3, yoyo: true })
            .goTo(a, { x: 100 })
            .goTo(b, { y: 50 });
        timeline.onLoopEnd(({ loop, direction }) =>
            loops.push(`${loop} ${direction}`)
        );
        const promise = track(timeline.play());
        await run(4000);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(loops, ['1 forward', '2 backward']);
        assert.deepEqual(a.get(), { x: 100 });
        assert.deepEqual(b.get(), { y: 50 });
        assert.deepEqual(
            moves('b').map(({ from, to }) => [from, to]),
            [
                [0, 50],
                [50, 0],
                [0, 50],
            ]
        );
        timeline.destroy();
    });

    // Il passo conserva la funzione: è rivalutata ogni volta che il passo parte (nuovo play, nuovo giro).
    // INCOERENZA 39 (corretta): con duration 0 il time tween passava per x: 0 (ease con 0 / 0 = NaN) per un paio di
    // frame prima che la timeline lo portasse alla destinazione (10 → 0 → 100).
    test(`@${hz}Hz passo con duration 0: salta alla destinazione senza valori intermedi, la sequenza prosegue`, async () => {
        const { b, moves } = create();
        const a = MobTween.createTimeTween({ data: { x: 10 }, duration: 200 });
        /** @type {number[]} */
        const seen = [];
        a.subscribe(({ x }) => seen.push(x));
        const timeline = createTimeline()
            .goTo(a, { x: 100 }, { duration: 0 })
            .goTo(b, { y: 50 });
        const promise = track(timeline.play());
        await run(800);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(a.get(), { x: 100 });
        assert.deepEqual(b.get(), { y: 50 });
        assert.deepEqual([...new Set(seen)], [10, 100]);
        // b parte dopo e dura i suoi 300ms.
        const [bMove] = moves('b');
        assert.equal(bMove.to, 50);
        assert.ok(
            Math.abs(bMove.end - bMove.start - 300) <= 3 * frameMs,
            `b dura ${bMove.end - bMove.start}`
        );
        timeline.destroy();
        a.destroy();
    });

    test(`@${hz}Hz valori come funzioni: rivalutati a ogni play()`, async () => {
        const { a } = create();
        let target = 100;
        const timeline = createTimeline().goTo(a, { x: () => target });
        track(timeline.play());
        await run(400);
        assert.deepEqual(a.get(), { x: 100 });
        target = 60;
        const promise = track(timeline.play());
        await run(400);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(a.get(), { x: 60 });
        timeline.destroy();
    });

    test(`@${hz}Hz valori come funzioni: rivalutati a ogni giro (repeat)`, async () => {
        const { a, moves } = create();
        let target = 100;
        const timeline = createTimeline({ repeat: 2 })
            .goTo(a, { x: () => target })
            .goTo(a, { x: 0 });
        timeline.onLoopEnd(() => (target = 40));
        const promise = track(timeline.play());
        await run(2000);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(
            moves('a').map(({ from, to }) => [from, to]),
            [
                [0, 100],
                [100, 0],
                [0, 40],
                [40, 0],
            ]
        );
        timeline.destroy();
    });

    test(`@${hz}Hz suspend: si ferma dopo il passo corrente, resume riprende`, async () => {
        const { a, b } = create();
        const timeline = createTimeline()
            .goTo(a, { x: 100 })
            .suspend(() => true)
            .goTo(b, { y: 50 });
        const promise = track(timeline.play());
        await run(800);
        assert.equal(timeline.isSuspended(), true);
        assert.deepEqual(a.get(), { x: 100 });
        assert.deepEqual(b.get(), { y: 0 });
        assert.equal(promise.state, 'pending');
        timeline.resume();
        await run(1000);
        assert.equal(timeline.isSuspended(), false);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(b.get(), { y: 50 });
        timeline.destroy();
    });

    test(`@${hz}Hz suspend con callback false: nessuna sospensione`, async () => {
        const { a, b } = create();
        const timeline = createTimeline()
            .goTo(a, { x: 100 })
            .suspend(() => false)
            .goTo(b, { y: 50 });
        const promise = track(timeline.play());
        await run(1500);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(b.get(), { y: 50 });
        timeline.destroy();
    });

    test(`@${hz}Hz playFrom(label): i passi prima sono applicati senza animazione`, async () => {
        const { a, b, moves } = create();
        const timeline = createTimeline()
            .goTo(a, { x: 100 })
            .label({ name: 'L' })
            .goTo(b, { y: 50 });
        const promise = track(timeline.playFrom('L'));
        await run(1500);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(a.get(), { x: 100 });
        assert.deepEqual(b.get(), { y: 50 });
        assert.equal(
            moves('a').filter(({ end, start }) => end - start > 2 * frameMs)
                .length,
            0
        );
        const [bUp] = moves('b');
        assert.ok(Math.abs(bUp.end - bUp.start - 300) <= 2 * frameMs + 1);
        timeline.destroy();
    });

    test(`@${hz}Hz playReverse: dai valori finali a quelli iniziali, passi in ordine inverso`, async () => {
        const { a, b, moves } = create();
        const timeline = createTimeline()
            .goTo(a, { x: 100 })
            .goTo(b, { y: 50 });
        const promise = track(timeline.playReverse());
        await run(1500);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(a.get(), { x: 0 });
        assert.deepEqual(b.get(), { y: 0 });
        const [bDown] = moves('b');
        const [aDown] = moves('a').filter(({ to }) => to === 0);
        assert.ok(bDown.end <= aDown.start + frameMs, 'b torna prima di a');
        timeline.destroy();
    });

    test(`@${hz}Hz pause/resume: tween fermo, isPaused, poi completa`, async () => {
        const { a, b } = create();
        const timeline = createTimeline()
            .goTo(a, { x: 100 })
            .goTo(b, { y: 50 });
        const promise = track(timeline.play());
        await run(250);
        timeline.pause();
        await run(2 * frameMs);
        const paused = a.get().x;
        assert.equal(timeline.isPaused(), true);
        await run(1000);
        assert.equal(a.get().x, paused);
        timeline.resume();
        await run(1500);
        assert.equal(timeline.isPaused(), false);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(a.get(), { x: 100 });
        assert.deepEqual(b.get(), { y: 50 });
        timeline.destroy();
    });

    test(`@${hz}Hz stop: Promise rifiutata, tween fermi, timeline inattiva`, async () => {
        const { a } = create();
        const timeline = createTimeline().goTo(a, { x: 100 });
        const promise = track(timeline.play());
        await run(250);
        timeline.stop();
        await flush();
        assert.equal(promise.state, 'rejected');
        assert.equal(promise.reason, MobCore.ANIMATION_STOP_REJECT);
        assert.equal(timeline.isActive(), false);
        const stopped = a.get().x;
        await run(1000);
        assert.equal(a.get().x, stopped);
        timeline.destroy();
    });

    test(`@${hz}Hz reverseNext: alla fine del passo corrente torna indietro fino all'inizio`, async () => {
        const { a, b, moves } = create();
        const timeline = createTimeline()
            .goTo(a, { x: 100 })
            .goTo(b, { y: 50 });
        const promise = track(timeline.play());
        // Durante il primo goTo (le set iniziali occupano i primi frame).
        await run(250);
        assert.ok(a.get().x > 0 && a.get().x < 100, `${a.get().x}`);
        timeline.reverseNext();
        await run(2000);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(a.get(), { x: 0 });
        assert.deepEqual(b.get(), { y: 0 });
        assert.deepEqual(
            moves('a').map(({ from, to }) => [from, to]),
            [
                [0, 100],
                [100, 0],
            ]
        );
        assert.equal(moves('b').length, 0);
        timeline.destroy();
    });

    // Controllo esterno di un tween della timeline (INCOERENZA 9, una Promise per corsa): il goTo esterno entra nel
    // passo in corso, che finisce quando il tween arriva; il passo successivo parte dopo. Prima il passo veniva
    // chiuso subito e il goTo esterno sovrascritto.
    for (const freeMode of [true, false]) {
        test(`@${hz}Hz freeMode ${freeMode}: goTo esterno durante un passo, la timeline aspetta e poi prosegue`, async () => {
            const a = MobTween.createTimeTween({
                data: { x: 0 },
                duration: 1000,
                ease: 'easeLinear',
            });
            const start = getNow();
            /** @type {[number, number][]} */
            const steps = [];
            const timeline = createTimeline({ freeMode })
                .goTo(a, { x: 100 })
                .add(() => steps.push([getNow() - start, a.get().x]))
                .goTo(a, { x: 200 });
            const played = track(timeline.play());
            await run(500);
            const external = track(a.goTo({ x: 0 }));
            await flush();
            assert.equal(external.state, 'pending');
            await run(3000);
            assert.equal(steps.length, 1);
            // Il passo dura fino all'arrivo del goTo esterno (durata piena dal riavvio).
            assert.ok(
                Math.abs(steps[0][0] - 1500) <= 5 * frameMs,
                `passo 2 a ${steps[0][0]}ms`
            );
            assert.equal(steps[0][1], 0);
            assert.equal(external.state, 'resolved');
            assert.equal(played.state, 'resolved');
            assert.equal(a.get().x, 200);
            timeline.destroy();
            a.destroy();
        });
    }

    /**
     * Gruppo senza waitComplete: finisce con il tween più veloce. Un tween con delay più lungo del gruppo parte lo stesso
     * a delay scaduto, con o senza freeMode (decisione 2026-12-09, dopo la regressione di `timlineMixTest.js` in
     * mob-project). Viene scartato solo se nel frattempo un passo successivo ha usato lo stesso tween, se la direzione è
     * cambiata o se la timeline è stata fermata.
     */
    const lateGroup = (/** @type {Record<string, any>} */ options = {}) => {
        const fast = MobTween.createTimeTween({
            data: { x: 0 },
            duration: 200,
            ease: 'easeLinear',
        });
        const late = MobTween.createTimeTween({
            data: { y: 0 },
            duration: 200,
            ease: 'easeLinear',
        });
        const timeline = createTimeline({
            autoSet: false,
            inheritProps: false,
            forceFromTo: false,
            ...options,
        })
            .createGroup()
            .goTo(fast, { x: 100 })
            .goTo(late, { y: 50 }, { delay: 500 })
            .closeGroup();
        const destroy = () => {
            timeline.destroy();
            fast.destroy();
            late.destroy();
        };
        return { fast, late, timeline, destroy };
    };

    for (const freeMode of [true, false]) {
        test(`@${hz}Hz freeMode ${freeMode}: tween con delay più lungo del gruppo parte a delay scaduto`, async () => {
            const { fast, late, timeline, destroy } = lateGroup({ freeMode });
            timeline.goTo(fast, { x: 200 }, { duration: 1000 });
            const played = track(timeline.play());
            await run(450);
            // Il gruppo è chiuso (200ms), il passo dopo è in corsa, il delay non è ancora scaduto.
            assert.equal(late.get().y, 0);
            assert.ok(fast.get().x > 100);
            await run(2000);
            assert.equal(played.state, 'resolved');
            assert.equal(fast.get().x, 200);
            assert.equal(late.get().y, 50);
            destroy();
        });
    }

    test(`@${hz}Hz tween in ritardo: scartato se un passo successivo usa lo stesso tween`, async () => {
        const { fast, late, timeline, destroy } = lateGroup();
        // Passo lungo dopo: la timeline è ancora in corsa quando il delay scade.
        timeline
            .goTo(late, { y: 10 }, { duration: 100 })
            .goTo(fast, { x: 200 }, { duration: 1000 });
        const played = track(timeline.play());
        await run(2000);
        assert.equal(played.state, 'resolved');
        assert.equal(late.get().y, 10);
        destroy();
    });

    test(`@${hz}Hz tween in ritardo: scartato se la direzione cambia (reverseNext)`, async () => {
        const { fast, late, timeline, destroy } = lateGroup();
        timeline.goTo(fast, { x: 200 }, { duration: 1000 });
        const played = track(timeline.play());
        await run(300);
        timeline.reverseNext();
        await run(3000);
        assert.equal(played.state, 'resolved');
        assert.equal(late.get().y, 0);
        destroy();
    });

    test(`@${hz}Hz tween in ritardo: scartato se la timeline viene fermata`, async () => {
        const { fast, late, timeline, destroy } = lateGroup();
        timeline.goTo(fast, { x: 200 }, { duration: 1000 });
        const played = track(timeline.play());
        await run(300);
        timeline.stop();
        await run(2000);
        assert.equal(played.state, 'rejected');
        assert.equal(late.get().y, 0);
        destroy();
    });

    /**
     * Controllo di sicurezza di `resolveTweenPromise` (`loop-callback.js`): alla partenza il tween riceve
     * `validateInitialization({ validation: isInPause, callback: tween.pause })`, valutata al primo frame (`initRaf`).
     *
     * Caso in cui è decisiva: il passo parte con la timeline già in pausa. `#run` non controlla la pausa, il tween non è
     * ancora tra quelli attivi quando `pause()` chiama `#pauseAllTween`, e `goTo` azzera la pausa del tween
     * (`#interrupt`). Qui il passo precedente è un `addAsync` che si risolve durante la pausa.
     *
     * `initRaf` esegue il primo frame e solo dopo la `callback`: il time tween è a tempo 0 (nessun movimento), spring e
     * lerp fanno un passo. Accettato (INCOERENZA 29, possibile miglioramento): il test fissa il comportamento attuale.
     */
    const tweenFactories = {
        'time tween': () =>
            MobTween.createTimeTween({
                data: { x: 0 },
                duration: 200,
                ease: 'easeLinear',
            }),
        spring: () => MobTween.createSpring({ data: { x: 0 } }),
        lerp: () => MobTween.createLerp({ data: { x: 0 } }),
    };

    /**
     * `addAsync` di ~200ms, pausa a 100ms, 1000ms in pausa, resume, 5000ms.
     *
     * @param {() => any} factory
     */
    const stepStartedInPause = async (factory) => {
        const tween = factory();
        const start = getNow();
        /** @type {[number, number][]} */
        const log = [];
        tween.subscribe(({ x }) => log.push([getNow() - start, x]));
        let resolvedAt = NaN;
        const timeline = createTimeline()
            .addAsync(({ resolve }) => {
                MobCore.useFrameIndex(
                    () => {
                        resolvedAt = getNow() - start;
                        resolve();
                    },
                    Math.round(hz / 5)
                );
            })
            .goTo(tween, { x: 100 });
        const played = track(timeline.play());
        await run(100);
        timeline.pause();
        await run(1000);
        const pause = {
            isPaused: timeline.isPaused(),
            state: played.state,
            x: tween.get().x,
            // Valori consegnati in pausa: primo frame del goTo compreso.
            values: log.map(([, x]) => x),
        };
        const resumedAt = getNow() - start;
        timeline.resume();
        // La spring di default si assesta in ~3.2s.
        await run(5000);
        const end = { state: played.state, x: tween.get().x };
        const firstMoveAfterResume = log.find(
            ([t, x]) => t > resumedAt && x !== pause.x
        );
        timeline.destroy();
        tween.destroy();
        return { resolvedAt, resumedAt, pause, end, firstMoveAfterResume };
    };

    for (const [name, factory] of Object.entries(tweenFactories)) {
        test(`@${hz}Hz ${name}: passo che parte con la timeline in pausa resta fermo, resume lo fa ripartire`, async () => {
            const { resolvedAt, resumedAt, pause, end, firstMoveAfterResume } =
                await stepStartedInPause(factory);

            // addAsync risolto in pausa: il goTo è partito con la timeline già in pausa.
            assert.ok(
                resolvedAt > 100 && resolvedAt < resumedAt,
                `addAsync risolto a ${resolvedAt}`
            );
            assert.equal(pause.isPaused, true);
            assert.equal(pause.state, 'pending');
            // Al massimo un valore diverso da 0 (il primo frame), poi fermo per tutta la pausa.
            const moved = [...new Set(pause.values.filter((x) => x !== 0))];
            assert.ok(moved.length <= 1, `valori in pausa: ${moved}`);
            assert.equal(pause.x, pause.values.at(-1));
            assert.ok(pause.x < 10, `valore in pausa: ${pause.x}`);
            // Il time tween parte a tempo 0: nessun movimento.
            if (name === 'time tween') assert.equal(pause.x, 0);

            assert.equal(end.state, 'resolved');
            assert.equal(end.x, 100);
            assert.ok(firstMoveAfterResume, 'nessun movimento dopo resume');
        });
    }

    /**
     * Tween con delay in un gruppo, pausa durante il delay: il delay non scorre in pausa (`#loopOnDelay`,
     * `deltaTimeOnpause`) e il tween non parte. Si prova la pausa a più istanti attorno alla scadenza del delay
     * (300ms), anche nei frame tra la partenza del tween e il suo primo frame (lì lo ferma `#pauseAllTween`).
     */
    for (const pauseAt of [150, 280, 300, 300 + frameMs, 300 + 2 * frameMs]) {
        test(`@${hz}Hz gruppo con delay, pausa a ${Math.round(pauseAt)}ms: il tween in ritardo non avanza in pausa`, async () => {
            const { a, b } = create();
            const timeline = createTimeline({
                autoSet: false,
                inheritProps: false,
                forceFromTo: false,
            })
                .createGroup({ waitComplete: true })
                .goTo(a, { x: 100 }, { duration: 1000 })
                .goTo(b, { y: 50 }, { delay: 300 })
                .closeGroup();
            const played = track(timeline.play());
            await run(pauseAt);
            timeline.pause();
            await run(2 * frameMs);
            const paused = { x: a.get().x, y: b.get().y };
            await run(1000);
            assert.equal(timeline.isPaused(), true);
            assert.deepEqual(
                { x: a.get().x, y: b.get().y },
                paused,
                `valori in pausa`
            );
            timeline.resume();
            await run(2000);
            assert.equal(played.state, 'resolved');
            assert.deepEqual(a.get(), { x: 100 });
            assert.deepEqual(b.get(), { y: 50 });
            timeline.destroy();
            a.destroy();
            b.destroy();
        });
    }

    test(`@${hz}Hz destroy: nessun valore dopo`, async () => {
        const { a, log } = create();
        const timeline = createTimeline().goTo(a, { x: 100 });
        track(timeline.play());
        await run(250);
        timeline.destroy();
        await run(2 * frameMs);
        const count = log.length;
        await run(1000);
        assert.equal(log.length, count);
    });

    test(`@${hz}Hz play(): nessuna rejection interna non gestita`, async () => {
        const { a } = create();
        const timeline = createTimeline().goTo(a, { x: 100 });
        /** @type {ReturnType<typeof track> | undefined} */
        let promise;
        const errors = await collectUnhandled(async () => {
            promise = track(timeline.play());
            await run(1000);
        });
        const { x } = a.get();
        timeline.destroy();
        assert.deepEqual(errors, []);
        assert.equal(promise?.state, 'resolved');
        assert.equal(x, 100);
    });

    /**
     * Fase iniziale di `play()`: giro immediato di `playReverse` e `set` dei valori iniziali, alcuni frame. Si prova a
     * più istanti, per cadere in punti diversi della fase.
     */
    for (const frames of [1, 2, 3, 4, 6]) {
        test(`@${hz}Hz play() dopo ${frames} frame: la Promise precedente viene rifiutata, la nuova si risolve`, async () => {
            const { a } = create();
            const timeline = createTimeline().goTo(a, { x: 100 });
            /** @type {ReturnType<typeof track>[]} */
            const promises = [];
            const errors = await collectUnhandled(async () => {
                promises.push(track(timeline.play()));
                await run(frames * frameMs);
                promises.push(track(timeline.play()));
                await run(1500);
            });
            const { x } = a.get();
            timeline.destroy();
            assert.deepEqual(errors, []);
            assert.equal(promises[0].state, 'rejected');
            assert.equal(promises[1].state, 'resolved');
            assert.equal(x, 100);
        });

        test(`@${hz}Hz stop() dopo ${frames} frame: la Promise viene rifiutata, la timeline non parte`, async () => {
            const { a, log } = create();
            const timeline = createTimeline().goTo(a, { x: 100 });
            /** @type {ReturnType<typeof track> | undefined} */
            let promise;
            const errors = await collectUnhandled(async () => {
                promise = track(timeline.play());
                await run(frames * frameMs);
                timeline.stop();
                await run(1000);
            });
            timeline.destroy();
            assert.deepEqual(errors, []);
            assert.equal(promise?.state, 'rejected');
            assert.ok(
                log.every(([, , value]) => value === 0),
                `valori dopo stop: ${JSON.stringify(log.filter(([, , v]) => v !== 0))}`
            );
        });
    }

    /**
     * INCOERENZE 42 e 44: `relative` non è ammesso nella timeline. Ogni chiamata della timeline al tween è assoluta:
     * `relative` del costruttore è ignorato dentro la timeline (fuori resta valido), `relative` nel singolo passo è
     * scartato con un warning quando il passo viene aggiunto.
     *
     * Spring sovrasmorzata (nessun rimbalzo): il valore massimo raggiunto distingue un passo assoluto da uno spostamento.
     */
    for (const [kind, createTween] of /** @type {const} */ ([
        [
            'time tween',
            (
                /** @type {Record<string, number>} */ data,
                /** @type {boolean} */ relative
            ) =>
                MobTween.createTimeTween({
                    data,
                    duration: 200,
                    ease: 'easeLinear',
                    relative,
                }),
        ],
        [
            'spring',
            (
                /** @type {Record<string, number>} */ data,
                /** @type {boolean} */ relative
            ) =>
                MobTween.createSpring({
                    data,
                    relative,
                    configProps: { tension: 120, friction: 30 },
                }),
        ],
        [
            'lerp',
            (
                /** @type {Record<string, number>} */ data,
                /** @type {boolean} */ relative
            ) => MobTween.createLerp({ data, relative }),
        ],
    ])) {
        const createRelative = (/** @type {number} */ x) =>
            createTween({ x }, true);

        /**
         * Valori di `x` ricevuti dal tween, in ordine.
         *
         * @param {import('../../../../src/js/mob/mob-motion/animation/async-timeline/type.js').AsyncTimelineTween} tween
         */
        const record = (tween) => {
            /** @type {number[]} */
            const values = [];
            tween.subscribe(({ x }) => values.push(x));
            return values;
        };

        /**
         * Esiste un valore strettamente tra `min` e `max` dopo l'indice `from` ( un tratto animato, non un salto ).
         *
         * @param {number[]} values
         * @param {number} from
         * @param {number} min
         * @param {number} max
         */
        const passesThrough = (values, from, min, max) =>
            values.slice(from).some((value) => value > min && value < max);

        test(`@${hz}Hz ${kind} relative nel costruttore: dentro la timeline i passi sono assoluti, play due volte`, async () => {
            const tween = createRelative(10);
            const timeline = createTimeline().goTo(tween, { x: 100 });
            const first = track(timeline.play());
            await run(6000);
            assert.equal(first.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 100);
            const second = track(timeline.play());
            await run(6000);
            assert.equal(second.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 100);
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore: repeat 3 con autoSet`, async () => {
            const tween = createRelative(10);
            const timeline = createTimeline({ repeat: 3 }).goTo(tween, {
                x: 100,
            });
            const promise = track(timeline.play());
            await run(15_000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 100);
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore: playFrom(label)`, async () => {
            const tween = createRelative(10);
            const timeline = createTimeline()
                .goTo(tween, { x: 100 })
                .label({ name: 'L' })
                .goTo(tween, { x: 50 });
            const promise = track(timeline.playFrom('L'));
            await run(8000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 50);
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore, autoSet false: i giri non si sommano, fuori dalla timeline resta relative`, async () => {
            const tween = createRelative(10);
            const timeline = createTimeline({
                repeat: 3,
                autoSet: false,
            }).goTo(tween, { x: 100 });
            const promise = track(timeline.play());
            await run(15_000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 100);

            /**
             * Prima di `timeline.destroy()`, che distrugge anche i tween.
             */
            const external = track(tween.goTo({ x: 5 }));
            await run(6000);
            assert.equal(external.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 105);
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore, inheritProps: le chiavi ereditate non diventano spostamenti`, async () => {
            const tween = createTween({ x: 0, y: 0 }, true);
            const timeline = createTimeline()
                .goTo(tween, { x: 100 })
                .goTo(tween, { y: 50 });
            const promise = track(timeline.play());
            await run(8000);
            assert.equal(promise.state, 'resolved');
            const { x, y } = tween.get();
            assert.deepEqual([Math.round(x), Math.round(y)], [100, 50]);
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore, forceFromTo: nessun salto all'inizio del secondo passo`, async () => {
            const tween = createRelative(0);
            const values = record(tween);
            const timeline = createTimeline({ forceFromTo: true })
                .goTo(tween, { x: 100 })
                .goTo(tween, { x: 50 });
            const promise = track(timeline.play());
            await run(8000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 50);
            assert.ok(
                Math.max(...values) <= 100.5,
                `massimo ${Math.max(...values)}`
            );
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore, yoyo: il ritorno torna ai dati iniziali animando`, async () => {
            const tween = createRelative(10);
            const values = record(tween);
            const timeline = createTimeline({ repeat: 2, yoyo: true }).goTo(
                tween,
                { x: 100 }
            );
            const promise = track(timeline.play());
            await run(15_000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 10);
            const peak = values.findIndex((value) => value > 99.5);
            assert.ok(peak !== -1, 'andata non completata');
            assert.ok(
                Math.max(...values) <= 100.5,
                `massimo ${Math.max(...values)}`
            );
            assert.ok(
                passesThrough(values, peak, 20, 80),
                'ritorno senza valori intermedi'
            );
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore, playReverse: dalla fine ai dati iniziali animando`, async () => {
            const tween = createRelative(10);
            const values = record(tween);
            const timeline = createTimeline().goTo(tween, { x: 100 });
            const promise = track(timeline.playReverse());
            await run(8000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 10);
            assert.ok(
                Math.max(...values) <= 100.5,
                `massimo ${Math.max(...values)}`
            );
            assert.ok(
                passesThrough(values, 0, 20, 80),
                'ritorno senza valori intermedi'
            );
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore, valore funzione: nessuno scatto dal blocco autoSet finale`, async () => {
            const tween = createRelative(10);
            const values = record(tween);
            const timeline = createTimeline().goTo(tween, { x: () => 100 });
            const promise = track(timeline.play());
            await run(6000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 100);
            assert.ok(
                Math.max(...values) <= 100.5,
                `massimo ${Math.max(...values)}`
            );
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel costruttore: un warning quando il tween entra nella timeline, nessuno per i tween non relativi`, (t) => {
            /** @type {string[]} */
            const warnings = [];
            t.mock.method(console, 'warn', (/** @type {string} */ message) =>
                warnings.push(message)
            );
            const relative = createRelative(10);
            const plain = createTween({ x: 10 }, false);
            const timeline = createTimeline()
                .goTo(plain, { x: 50 })
                .goTo(relative, { x: 100 })
                .set(relative, { x: 0 })
                .goFromTo(relative, { x: 0 }, { x: 20 })
                .goTo(plain, { x: 0 });
            assert.equal(warnings.length, 1);
            assert.match(warnings[0], /relative/);
            timeline.destroy();
        });

        test(`@${hz}Hz ${kind} relative nel singolo passo: warning quando il passo viene aggiunto, ignorato anche in freeMode`, async (t) => {
            /** @type {string[]} */
            const warnings = [];
            t.mock.method(console, 'warn', (/** @type {string} */ message) =>
                warnings.push(message)
            );
            const tween = createTween({ x: 10 }, false);
            const timeline = createTimeline({
                repeat: 3,
                autoSet: false,
                freeMode: true,
            }).goTo(tween, { x: 100 }, { relative: true });
            assert.equal(warnings.length, 1);
            assert.match(warnings[0], /relative/);
            const promise = track(timeline.play());
            await run(15_000);
            assert.equal(promise.state, 'resolved');
            assert.equal(Math.round(tween.get().x), 100);
            assert.equal(warnings.length, 1);
            timeline.destroy();
        });
    }

    /**
     * Opzioni del costruttore: un test per opzione che la distingue dal suo opposto, poi le interazioni dichiarate in
     * docs/data/mob-motion/async-timeline.json. Un solo time tween lineare (le opzioni sono della timeline, non del tipo
     * di tween). Lo schema ricorrente: il tween viene spostato dall'esterno (in un `add` o prima di `play()`) e si
     * guarda da dove riparte il passo successivo.
     */
    const createLinear = (
        /** @type {Record<string, number>} */ data,
        duration = 200
    ) => MobTween.createTimeTween({ data, duration, ease: 'easeLinear' });

    /**
     * Valori ricevuti dal tween per `key`, in ordine.
     *
     * @param {any} tween
     * @param {string} [key]
     */
    const recordKey = (tween, key = 'x') => {
        /** @type {number[]} */
        const values = [];
        tween.subscribe((/** @type {Record<string, number>} */ value) =>
            values.push(value[key])
        );
        return values;
    };

    /**
     * Indice del primo valore >= `threshold`.
     *
     * @param {number[]} values
     * @param {number} threshold
     */
    const firstAtLeast = (values, threshold) =>
        values.findIndex((value) => value >= threshold);

    /**
     * Esiste un valore strettamente tra `min` e `max` dall'indice `from` in poi.
     *
     * @param {number[]} values
     * @param {number} from
     * @param {number} min
     * @param {number} max
     */
    const valueBetween = (values, from, min, max) =>
        values.slice(from).some((value) => value > min && value < max);

    test(`@${hz}Hz repeat: senza repeat un solo giro`, async () => {
        const a = createLinear({ x: 0 });
        let loopEnd = 0;
        const timeline = MobTimeline.createAsyncTimeline({}).goTo(a, {
            x: 100,
        });
        timeline.onLoopEnd(() => loopEnd++);
        const promise = track(timeline.play());
        await run(3000);
        assert.equal(promise.state, 'resolved');
        assert.equal(loopEnd, 0);
        assert.equal(a.get().x, 100);
        timeline.destroy();
    });

    test(`@${hz}Hz repeat -1: giri senza fine, stop rifiuta la Promise e ferma i giri`, async () => {
        const a = createLinear({ x: 0 });
        let loopEnd = 0;
        const timeline = createTimeline({ repeat: -1 }).goTo(a, { x: 100 });
        timeline.onLoopEnd(() => loopEnd++);
        const promise = track(timeline.play());
        await run(5000);
        assert.equal(promise.state, 'pending');
        assert.ok(loopEnd >= 10, `${loopEnd} giri in 5s`);
        const loopsAtStop = loopEnd;
        timeline.stop();
        await run(2000);
        assert.equal(promise.state, 'rejected');
        assert.equal(loopEnd, loopsAtStop);
        assert.equal(timeline.isActive(), false);
        timeline.destroy();
    });

    for (const autoSet of [true, false]) {
        test(`@${hz}Hz autoSet ${autoSet}: il secondo giro ${autoSet ? 'riparte dai dati iniziali' : 'riparte dal valore finale del primo'}`, async () => {
            const a = createLinear({ x: 0 });
            const values = recordKey(a);
            const timeline = createTimeline({ repeat: 2, autoSet })
                .goTo(a, { x: 100 })
                .goTo(a, { x: 50 });
            const promise = track(timeline.play());
            await run(5000);
            assert.equal(promise.state, 'resolved');
            assert.equal(a.get().x, 50);
            /**
             * Dopo il primo arrivo a 100: secondo passo (100 → 50), poi il secondo giro.
             */
            const afterPeak = values.slice(firstAtLeast(values, 100));
            assert.equal(Math.min(...afterPeak), autoSet ? 0 : 50);
            timeline.destroy();
        });
    }

    /**
     * Doc: freeMode fa partire i tween dal valore corrente invece di riportarli ai dati iniziali; con `autoSet` (default)
     * il blocco iniziale li riporta comunque ai dati iniziali, quindi l'effetto si vede solo con `autoSet: false`.
     */
    for (const autoSet of [true, false]) {
        for (const freeMode of [true, false]) {
            const fromCurrent = freeMode && !autoSet;
            test(`@${hz}Hz freeMode ${freeMode}, autoSet ${autoSet}: il secondo play() parte ${fromCurrent ? 'dal valore corrente' : 'dai dati iniziali'}`, async () => {
                const a = createLinear({ x: 0 });
                const timeline = createTimeline({ autoSet, freeMode })
                    .goTo(a, { x: 100 })
                    .goTo(a, { x: 50 });
                const first = track(timeline.play());
                await run(3000);
                assert.equal(first.state, 'resolved');
                const values = recordKey(a);
                const second = track(timeline.play());
                await run(3000);
                assert.equal(second.state, 'resolved');
                assert.equal(a.get().x, 50);
                assert.equal(Math.min(...values), fromCurrent ? 50 : 0);
                timeline.destroy();
            });

            test(`@${hz}Hz freeMode ${freeMode}, autoSet ${autoSet}: tween spostato dall'esterno prima di play(), parte ${fromCurrent ? 'da lì' : 'dai dati iniziali'}`, async () => {
                const a = createLinear({ x: 0 });
                const timeline = createTimeline({ autoSet, freeMode }).goTo(a, {
                    x: 100,
                });
                a.setImmediate({ x: 70 });
                const values = recordKey(a);
                const promise = track(timeline.play());
                await run(3000);
                assert.equal(promise.state, 'resolved');
                assert.equal(a.get().x, 100);
                assert.equal(Math.min(...values), fromCurrent ? 70 : 0);
                timeline.destroy();
            });
        }
    }

    /**
     * InheritProps: il passo eredita le chiavi dei passi precedenti. `x` viene spostato a 30 tra i due passi; il secondo
     * passo tocca solo `y`. `autoSet: false` perché il blocco finale riporterebbe comunque `x` a 100.
     */
    for (const [label, options, inherits] of /** @type {const} */ ([
        ['inheritProps true', { inheritProps: true }, true],
        ['inheritProps false', { inheritProps: false }, false],
        [
            'forceFromTo con inheritProps false (forceFromTo attiva inheritProps)',
            { forceFromTo: true, inheritProps: false },
            true,
        ],
    ])) {
        test(`@${hz}Hz ${label}: le chiavi non passate ${inherits ? 'tornano al valore ereditato' : 'restano dove sono'}`, async () => {
            const a = createLinear({ x: 0, y: 0 });
            const timeline = createTimeline({ autoSet: false, ...options })
                .goTo(a, { x: 100 })
                .add(() => a.setImmediate({ x: 30 }))
                .goTo(a, { y: 50 });
            const promise = track(timeline.play());
            await run(3000);
            assert.equal(promise.state, 'resolved');
            assert.deepEqual(a.get(), { x: inherits ? 100 : 30, y: 50 });
            timeline.destroy();
        });
    }

    /**
     * ForceFromTo: un `goTo` diventa un `goFromTo` dal valore ereditato, quindi il passo non dipende da dove si trova
     * il tween (doc: con autoSet elimina gli effetti collaterali). Senza: il passo parte dal valore corrente.
     */
    for (const forceFromTo of [true, false]) {
        test(`@${hz}Hz forceFromTo ${forceFromTo}: dopo uno spostamento esterno il passo parte ${forceFromTo ? 'dal valore ereditato' : 'dal valore corrente'}`, async () => {
            const a = createLinear({ x: 0 });
            const values = recordKey(a);
            const timeline = createTimeline({ forceFromTo })
                .goTo(a, { x: 100 })
                .add(() => a.setImmediate({ x: 30 }))
                .goTo(a, { x: 50 });
            const promise = track(timeline.play());
            await run(3000);
            assert.equal(promise.state, 'resolved');
            assert.equal(a.get().x, 50);
            /**
             * Da 100 a 50 passa per (51, 99); da 30 a 50 no.
             */
            const peak = firstAtLeast(values, 100);
            assert.equal(valueBetween(values, peak + 1, 51, 99), forceFromTo);
            timeline.destroy();
        });

        /**
         * Doc: con un gruppo `waitComplete: false` i tween più lunghi vengono troncati. Il passo successivo dello stesso
         * tween parte dal valore ereditato (salto alla destinazione del gruppo) invece che da dove il tween è arrivato.
         */
        test(`@${hz}Hz forceFromTo ${forceFromTo}, gruppo waitComplete false: il tween più lungo ${forceFromTo ? 'salta alla destinazione' : 'riparte da dove è arrivato'}`, async () => {
            const a = createLinear({ x: 0 }, 200);
            const b = createLinear({ y: 0 }, 1000);
            const values = recordKey(b, 'y');
            const timeline = createTimeline({ forceFromTo })
                .createGroup({ waitComplete: false })
                .goTo(a, { x: 100 })
                .goTo(b, { y: 100 })
                .closeGroup()
                .goTo(b, { y: 0 });
            const promise = track(timeline.play());
            await run(4000);
            assert.equal(promise.state, 'resolved');
            assert.equal(b.get().y, 0);
            const max = Math.max(...values);
            assert.ok(
                forceFromTo ? max === 100 : max < 50,
                `massimo di y: ${max}`
            );
            timeline.destroy();
        });
    }

    /**
     * Yoyo con le altre opzioni: il giro all'indietro torna sempre ai dati iniziali, quello in avanti ai valori finali.
     */
    for (const options of [
        { autoSet: true },
        { autoSet: false },
        { autoSet: false, freeMode: true },
        { forceFromTo: true },
        { autoSet: false, forceFromTo: true },
    ]) {
        test(`@${hz}Hz yoyo con ${JSON.stringify(options)}: giri alterni tra dati iniziali e valori finali`, async () => {
            const a = createLinear({ x: 10 });
            /** @type {[string, number][]} */
            const loops = [];
            const timeline = createTimeline({
                repeat: 3,
                yoyo: true,
                ...options,
            })
                .goTo(a, { x: 100 })
                .goTo(a, { x: 50 });
            timeline.onLoopEnd(({ direction }) =>
                loops.push([direction, a.get().x])
            );
            const promise = track(timeline.play());
            await run(6000);
            assert.equal(promise.state, 'resolved');
            assert.deepEqual(loops, [
                ['forward', 50],
                ['backward', 10],
            ]);
            assert.equal(a.get().x, 50);
            timeline.destroy();
        });
    }

    test(`@${hz}Hz yoyo con un goFrom: warning, la timeline si ferma dopo il primo giro, Promise rifiutata`, async (t) => {
        /** @type {string[]} */
        const warnings = [];
        t.mock.method(console, 'warn', (/** @type {string} */ message) =>
            warnings.push(message)
        );
        const a = createLinear({ x: 10 });
        const timeline = createTimeline({ repeat: 2, yoyo: true }).goFrom(a, {
            x: 100,
        });
        const promise = track(timeline.play());
        await run(4000);
        assert.equal(promise.state, 'rejected');
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /^asyncTimeline: .*reverse.*goFrom/);
        assert.equal(timeline.isActive(), false);
        assert.equal(a.get().x, 10);
        timeline.destroy();
    });

    test(`@${hz}Hz playReverse con un goFrom: warning, Promise rifiutata`, async (t) => {
        /** @type {string[]} */
        const warnings = [];
        t.mock.method(console, 'warn', (/** @type {string} */ message) =>
            warnings.push(message)
        );
        const a = createLinear({ x: 10 });
        const timeline = createTimeline().goFrom(a, { x: 100 });
        const promise = track(timeline.playReverse());
        await run(4000);
        assert.equal(promise.state, 'rejected');
        assert.equal(warnings.length, 1);
        assert.match(warnings[0], /^asyncTimeline: .*reverse.*goFrom/);
        timeline.destroy();
    });

    /**
     * Con forceFromTo il goFrom diventa un goFromTo ( 100 → 10 ) e si può invertire. Il giro all'indietro è lo specchio
     * di quello in avanti: sale animando da 10 a 100, poi il blocco autoSet lo riporta ai dati iniziali ( 10 ).
     */
    test(`@${hz}Hz yoyo con un goFrom e forceFromTo: nessun warning, il giro all'indietro sale animando`, async (t) => {
        /** @type {string[]} */
        const warnings = [];
        t.mock.method(console, 'warn', (/** @type {string} */ message) =>
            warnings.push(message)
        );
        const a = createLinear({ x: 10 });
        const values = recordKey(a);
        /** @type {[string, number, number][]} */
        const loops = [];
        const timeline = createTimeline({
            repeat: 3,
            yoyo: true,
            forceFromTo: true,
        }).goFrom(a, { x: 100 });
        timeline.onLoopEnd(({ direction }) =>
            loops.push([direction, a.get().x, values.length])
        );
        const promise = track(timeline.play());
        await run(4000);
        assert.equal(promise.state, 'resolved');
        assert.equal(warnings.length, 0);
        assert.deepEqual(
            loops.map(([direction, x]) => [direction, x]),
            [
                ['forward', 10],
                ['backward', 10],
            ]
        );
        assert.equal(a.get().x, 10);
        const backward = values.slice(loops[0][2], loops[1][2]);
        const peak = backward.indexOf(100);
        assert.ok(peak > 0, "il giro all'indietro non arriva a 100");
        assert.ok(
            backward.slice(0, peak).some((value) => value > 20 && value < 90),
            'salita senza valori intermedi'
        );
        timeline.destroy();
    });

    /**
     * INCOERENZA 46 (comportamento voluto, documentato: prima si definisce, poi si anima). Aggiungere un passo calcola
     * i valori ereditati con `reduceTweenUntilIndex`, che porta il tween ai valori dei passi con `setImmediate` e alla
     * fine lo riporta ai dati iniziali.
     */
    test(`@${hz}Hz aggiungere un passo riporta il tween ai dati iniziali, anche senza play()`, () => {
        const a = createLinear({ x: 0 });
        a.setImmediate({ x: 70 });
        const timeline = createTimeline().goTo(a, { x: 100 });
        assert.equal(a.get().x, 0);
        timeline.destroy();
    });

    test(`@${hz}Hz aggiungere un passo ferma un tween in corsa: Promise rifiutata, dati iniziali`, async () => {
        const a = createLinear({ x: 0 }, 1000);
        const running = track(a.goTo({ x: 100 }));
        await run(300);
        const timeline = createTimeline().goTo(a, { x: 50 });
        await run(2000);
        assert.equal(running.state, 'rejected');
        assert.equal(a.get().x, 0);
        timeline.destroy();
    });
};
