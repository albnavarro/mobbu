/**
 * Async timeline con il clock finto, condiviso da `async-timeline-<hz>hz.test.js` (una frequenza per processo).
 *
 * Due time tween lineari: `a` (x, 200ms) e `b` (y, 300ms). Le durate in ms devono essere le stesse a 60 e 120Hz.
 * `addAsync` si risolve con `MobCore.useFrameIndex` (clock finto), non con `setTimeout` (tempo reale).
 *
 * La fase iniziale di `play()` non ha una Promise propria (INCOERENZA 12): nessuna rejection interna non gestita, e uno
 * `stop()` o un nuovo `play()` durante la fase iniziale rifiutano la Promise del `play()` in corso.
 *
 * Spec: docs/data/mob-motion/async-timeline.json, docs/snippets/mob-motion/async-timeline*.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getNow, pendingFrames } from '../../../infra/fake-browser.js';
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

    /**
     * INCOERENZA 120 (test/docs/INCOERENZE.md), corretta. Prima della partenza la timeline percorre i passi in modo
     * immediato: la callback di `suspend()` era chiamata anche lì, e una callback vera solo la prima volta non
     * sospendeva mai.
     */
    for (const [method, expected] of /** @type {const} */ ([
        ['play', 1],
        ['playReverse', 1],
        ['playFrom', 0], // il passo è prima della label
        ['playFromReverse', 1],
    ])) {
        test(`@${hz}Hz ${method}: callback di suspend chiamata solo quando il passo è raggiunto`, async () => {
            for (const freeMode of [false, true]) {
                const { a, b } = create();
                let calls = 0;
                const timeline = createTimeline({ freeMode })
                    .goTo(a, { x: 100 })
                    .suspend(() => {
                        calls++;
                        return false;
                    })
                    .label({ name: 'middle' })
                    .goTo(b, { y: 50 });
                const promise = track(timeline[method]('middle'));
                await run(1500);
                timeline.destroy();
                assert.equal(promise.state, 'resolved');
                assert.equal(calls, expected, `freeMode ${freeMode}`);
            }
        });
    }

    test(`@${hz}Hz suspend con callback vera solo la prima volta: sospende il primo giro, non il secondo`, async () => {
        const { a, b } = create();
        let calls = 0;
        const timeline = createTimeline({ repeat: 2 })
            .goTo(a, { x: 100 })
            .suspend(() => ++calls === 1)
            .goTo(b, { y: 50 });
        const promise = track(timeline.play());
        await run(1000);
        assert.equal(timeline.isSuspended(), true);
        assert.deepEqual(a.get(), { x: 100 });
        assert.deepEqual(b.get(), { y: 0 });
        timeline.resume();
        await run(2000);
        assert.equal(promise.state, 'resolved');
        assert.equal(calls, 2);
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

    /**
     * INCOERENZA 124 (test/docs/INCOERENZE.md), corretta. La label era cercata dopo il percorso immediato dei passi: la
     * Promise era rifiutata, ma la timeline restava attiva e i tween ai valori finali.
     */
    for (const method of /** @type {const} */ ([
        'playFrom',
        'playFromReverse',
    ])) {
        test(`@${hz}Hz ${method} con label inesistente: warning, Promise rifiutata, timeline ferma, tween non mossi`, async (t) => {
            const warnings = captureConsole(t);
            for (const freeMode of [false, true]) {
                warnings.length = 0;
                const { a, moves } = create();
                const timeline = createTimeline({ freeMode })
                    .goTo(a, { x: 100 })
                    .label({ name: 'L' });
                const promise = track(timeline[method]('missing'));
                await run(500);
                const result = {
                    warnings: warnings.length,
                    state: promise.state,
                    reason: promise.reason,
                    isActive: timeline.isActive(),
                    direction: timeline.getDirection(),
                    x: a.get().x,
                    moves: moves('a'),
                };
                timeline.destroy();
                assert.deepEqual(
                    result,
                    {
                        warnings: 1,
                        state: 'rejected',
                        reason: MobCore.ANIMATION_STOP_REJECT,
                        isActive: false,
                        direction: 'none',
                        x: 0,
                        moves: [],
                    },
                    `freeMode ${freeMode}`
                );
            }
        });

        test(`@${hz}Hz ${method} con label inesistente durante una corsa: la corsa si ferma, nessuna callback dopo`, async (t) => {
            captureConsole(t);
            const { a, b } = create();
            /** @type {string[]} */
            const events = [];
            const timeline = createTimeline()
                .goTo(a, { x: 100 })
                .add(() => events.push('add'))
                .goTo(b, { y: 50 });
            timeline.onComplete(() => events.push('complete'));
            const played = track(timeline.play());
            await run(200);
            const missing = track(timeline[method]('missing'));
            await run(1500);
            const result = {
                played: played.state,
                missing: missing.state,
                isActive: timeline.isActive(),
                events,
                y: b.get().y,
            };
            timeline.destroy();
            assert.deepEqual(result, {
                played: 'rejected',
                missing: 'rejected',
                isActive: false,
                events: [],
                y: 0,
            });
        });
    }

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
     * In pausa nessun passo parte: lo avvia `resume()` (INCOERENZE 29 e 114, test/docs/INCOERENZE.md, corrette). Il passo
     * precedente può chiudersi in pausa: qui è un `addAsync` risolto durante la pausa.
     *
     * Prima il passo partiva e il tween era fermato al primo frame (`initRaf`, che resta come controllo di sicurezza):
     * spring e lerp facevano un movimento in pausa.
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
     * `addAsync` di ~200ms, pausa appena è partito, 1000ms in pausa, resume, 5000ms.
     *
     * @param {() => any} factory
     */
    const stepStartedInPause = async (factory) => {
        const tween = factory();
        const start = getNow();
        /** @type {[number, number][]} */
        const log = [];
        tween.subscribe(({ x }) => log.push([getNow() - start, x]));
        let hasStarted = false;
        let resolvedAt = NaN;
        const timeline = createTimeline()
            .addAsync(({ resolve }) => {
                hasStarted = true;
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
        // La partenza di play() dura alcuni frame, 100ms non bastano sempre.
        for (let i = 0; i < 100 && !hasStarted; i++) await run(frameMs);
        const pausedAt = getNow() - start;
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
        return {
            pausedAt,
            resolvedAt,
            resumedAt,
            pause,
            end,
            firstMoveAfterResume,
        };
    };

    for (const [name, factory] of Object.entries(tweenFactories)) {
        test(`@${hz}Hz ${name}: passo raggiunto con la timeline in pausa: parte solo dopo resume`, async () => {
            const {
                pausedAt,
                resolvedAt,
                resumedAt,
                pause,
                end,
                firstMoveAfterResume,
            } = await stepStartedInPause(factory);

            // addAsync risolto in pausa: il goTo è raggiunto con la timeline già in pausa.
            assert.ok(
                resolvedAt > pausedAt && resolvedAt < resumedAt,
                `addAsync risolto a ${resolvedAt}`
            );
            assert.equal(pause.isPaused, true);
            assert.equal(pause.state, 'pending');
            assert.deepEqual(
                pause.values.filter((x) => x !== 0),
                []
            );
            assert.equal(pause.x, 0);

            assert.equal(end.state, 'resolved');
            assert.equal(end.x, 100);
            assert.ok(firstMoveAfterResume, 'nessun movimento dopo resume');
        });
    }

    /**
     * Pausa nei frame tra il passo precedente e il primo frame del tween: se il tween è già partito lo ferma `pause()`
     * (INCOERENZA 111: prima spring e lerp andavano avanti in pausa), altrimenti il passo non parte.
     */
    for (const [name, factory] of Object.entries(tweenFactories)) {
        test(`@${hz}Hz ${name}: timeline in pausa prima del primo frame del tween: fermo in pausa, resume lo fa partire`, async () => {
            for (let frames = 0; frames <= 5; frames++) {
                const tween = factory();
                let started = false;
                // Il passo `add` porta oltre la fase iniziale di play().
                const timeline = createTimeline({ autoSet: false })
                    .add(() => (started = true))
                    .goTo(tween, { x: 100 });
                const played = track(timeline.play());
                for (let i = 0; i < 100 && !started; i++) await run(frameMs);
                assert.equal(started, true);
                await run(frames * frameMs);

                const { x } = tween.get();
                timeline.pause();
                await run(1500);
                assert.equal(timeline.isPaused(), true);
                assert.equal(tween.get().x, x, `dopo ${frames} frame`);

                timeline.resume();
                await run(6000);
                assert.equal(played.state, 'resolved');
                assert.equal(tween.get().x, 100);
                timeline.destroy();
                tween.destroy();
            }
        });
    }

    /**
     * INCOERENZA 113 (test/docs/INCOERENZE.md), corretta. Dalla chiamata di `play*()` al primo passo la timeline aspetta
     * gli fps, percorre i passi in modo immediato e riporta i tween alla partenza: la pausa andava persa, oppure il primo
     * passo partiva lo stesso. Ora il primo passo aspetta `resume()`.
     */
    const startMethods = /** @type {const} */ ([
        ['play', 0, 200],
        ['playReverse', 200, 0],
        ['playFrom', 100, 200],
        ['playFromReverse', 100, 0],
    ]);

    /**
     * Pausa dopo `frames` frame dalla chiamata (`undefined`: nella stessa istruzione), 500ms in pausa, `resume`.
     *
     * @param {any} tween
     * @param {(typeof startMethods)[number][0]} method
     * @param {number | undefined} frames
     * @param {Record<string, any>} options
     */
    const pauseOnStart = async (tween, method, frames, options) => {
        const log = { adds: 0, completed: 0, values: 0 };
        const timeline = createTimeline(options)
            .add(() => log.adds++)
            .goTo(tween, { x: 100 })
            .label({ name: 'middle' })
            .goTo(tween, { x: 200 });
        timeline.onComplete(() => log.completed++);
        const played = track(
            method === 'playFrom' || method === 'playFromReverse'
                ? timeline[method]('middle')
                : timeline[method]()
        );
        if (frames !== undefined) {
            await flush();
            await run(frames * frameMs);
        }
        timeline.pause();
        await run(200);
        const unsubscribe = tween.subscribe(() => log.values++);
        await run(300);
        unsubscribe();
        const paused = {
            ...log,
            isPaused: timeline.isPaused(),
            state: played.state,
            x: tween.get().x,
        };
        timeline.resume();
        const isPausedAfterResume = timeline.isPaused();
        for (let i = 0; i < 80 && played.state === 'pending'; i++)
            await run(100);
        const end = {
            isPaused: isPausedAfterResume,
            state: played.state,
            completed: log.completed,
            x: tween.get().x,
        };
        timeline.destroy();
        return { paused, end };
    };

    for (const [method, from, to] of startMethods) {
        for (const freeMode of [false, true]) {
            test(`@${hz}Hz ${method}, freeMode ${freeMode}: pause() alla partenza, il primo passo aspetta resume()`, async () => {
                for (const autoSet of [false, true]) {
                    for (const frames of [undefined, 0, 1]) {
                        const tween = tweenFactories['time tween']();
                        const result = await pauseOnStart(
                            tween,
                            method,
                            frames,
                            { freeMode, autoSet }
                        );
                        tween.destroy();
                        assert.deepEqual(
                            result,
                            {
                                paused: {
                                    adds: 0,
                                    completed: 0,
                                    values: 0,
                                    isPaused: true,
                                    state: 'pending',
                                    x: from,
                                },
                                end: {
                                    isPaused: false,
                                    state: 'resolved',
                                    completed: 1,
                                    x: to,
                                },
                            },
                            `autoSet ${autoSet}, pausa dopo ${frames} frame`
                        );
                    }
                }
            });
        }
    }

    // Con `autoSet` il `goTo` dopo il `set` era rifiutato dal tween in pausa: la timeline finiva senza animare.
    for (const name of /** @type {const} */ (['spring', 'lerp'])) {
        test(`@${hz}Hz ${name}: pause() alla partenza, nessun movimento in pausa, resume anima tutto`, async () => {
            for (const freeMode of [false, true]) {
                const tween = tweenFactories[name]();
                const { paused, end } = await pauseOnStart(tween, 'play', 1, {
                    freeMode,
                    autoSet: true,
                });
                tween.destroy();
                assert.deepEqual(
                    [paused.isPaused, paused.x, paused.values, paused.state],
                    [true, 0, 0, 'pending']
                );
                assert.deepEqual(
                    [end.x, end.completed, end.state],
                    [200, 1, 'resolved']
                );
            }
        });
    }

    test(`@${hz}Hz pause() e resume() prima del primo passo: stessa animazione, nessun ritardo`, async () => {
        const durations = [];
        for (const isPaused of [false, true]) {
            const tween = tweenFactories['time tween']();
            const timeline = createTimeline().goTo(tween, { x: 100 });
            const start = getNow();
            let end = NaN;
            timeline.onComplete(() => (end = getNow() - start));
            track(timeline.play());
            if (isPaused) {
                timeline.pause();
                timeline.resume();
            }
            await run(1000);
            durations.push(end);
            timeline.destroy();
            tween.destroy();
        }
        const [normal, paused] = durations;
        assert.ok(normal > 0);
        assert.equal(paused, normal);
    });

    test(`@${hz}Hz pause() alla partenza, poi stop() o un nuovo play(): la pausa non resta`, async () => {
        for (const isReplay of [false, true]) {
            const tween = tweenFactories['time tween']();
            const timeline = createTimeline().goTo(tween, { x: 100 });
            const first = track(timeline.play());
            timeline.pause();
            await run(300);
            assert.equal(timeline.isPaused(), true);
            if (!isReplay) timeline.stop();
            const second = isReplay ? track(timeline.play()) : undefined;
            await flush();
            assert.equal(first.state, 'rejected');
            assert.equal(timeline.isPaused(), false);
            timeline.resume();
            await run(1000);
            assert.equal(second?.state, isReplay ? 'resolved' : undefined);
            assert.equal(tween.get().x, isReplay ? 100 : 0);
            timeline.destroy();
            tween.destroy();
        }
    });

    /**
     * `play()` chiamato da un callback della corsa in atto: gli ultimi passi della corsa vecchia girano mentre la nuova
     * aspetta gli fps, e non devono chiudere la sua fase di partenza.
     */
    for (const freeMode of [false, true]) {
        test(`@${hz}Hz play() dentro onLoopEnd, freeMode ${freeMode}, poi pause(): la corsa nuova aspetta resume()`, async () => {
            for (const frames of [0, 1]) {
                const tween = tweenFactories['time tween']();
                const timeline = createTimeline({
                    repeat: 2,
                    freeMode,
                    autoSet: false,
                }).goTo(tween, { x: 100 });
                /** @type {ReturnType<typeof track> | undefined} */
                let replayed;
                timeline.onLoopEnd(() => {
                    replayed ??= track(timeline.play());
                });
                track(timeline.play());
                for (let i = 0; i < 100 && !replayed; i++) await run(frameMs);
                await run(frames * frameMs);
                timeline.pause();
                await run(300);
                const { x } = tween.get();
                await run(300);
                const isStill = tween.get().x === x;
                const isPaused = timeline.isPaused();
                timeline.resume();
                await run(2000);
                const state = replayed?.state;
                timeline.destroy();
                tween.destroy();
                assert.deepEqual(
                    { isPaused, isStill, state },
                    { isPaused: true, isStill: true, state: 'resolved' },
                    `pausa dopo ${frames} frame`
                );
            }
        });
    }

    /**
     * INCOERENZA 123 (test/docs/INCOERENZE.md), corretta. Una callback di `onLoopEnd` può fermare la corsa in atto, con
     * `stop()` o con `playReverse()` che lo fa subito: la corsa chiusa passava lo stesso al giro successivo. La corsa
     * nuova aveva un `onLoopEnd` in più alla partenza e un giro in meno, e con `yoyo` il primo giro andava in avanti.
     */
    for (const yoyo of [false, true]) {
        test(`@${hz}Hz playReverse() dentro onLoopEnd, yoyo ${yoyo}: stessa corsa di un playReverse() a timeline ferma`, async () => {
            for (const freeMode of [false, true]) {
                /** @type {string[][]} */
                const runs = [];
                for (const isInside of [false, true]) {
                    const tween = tweenFactories['time tween']();
                    /** @type {string[]} */
                    const events = [];
                    const timeline = createTimeline({
                        repeat: 3,
                        yoyo,
                        freeMode,
                    })
                        .add(() => events.push('start'))
                        .goTo(tween, { x: 100 })
                        .add(() => events.push('end'));
                    /** @type {ReturnType<typeof track> | undefined} */
                    let reversed;
                    const playReverse = () => {
                        events.length = 0;
                        reversed = track(timeline.playReverse());
                    };
                    timeline.onLoopEnd(({ loop, direction }) => {
                        if (reversed) events.push(`loop ${loop} ${direction}`);
                        else playReverse();
                    });
                    if (isInside) track(timeline.play());
                    else playReverse();
                    await run(3000);
                    runs.push([...events, `${reversed?.state}`]);
                    timeline.destroy();
                    tween.destroy();
                }
                const [fromStopped, fromInside] = runs;
                assert.equal(fromStopped.at(-1), 'resolved');
                assert.deepEqual(
                    fromInside,
                    fromStopped,
                    `freeMode ${freeMode}`
                );
            }
        });
    }

    test(`@${hz}Hz stop() dentro onLoopEnd con yoyo: un passo aggiunto dopo resta l'ultimo`, async () => {
        const a = tweenFactories['time tween']();
        /** @type {string[]} */
        const events = [];
        const timeline = createTimeline({ repeat: 2, yoyo: true })
            .add(() => events.push('first'))
            .goTo(a, { x: 100 });
        const unsubscribe = timeline.onLoopEnd(() => timeline.stop());
        track(timeline.play());
        await run(500);
        unsubscribe();

        // Prima la lista restava invertita: il passo nuovo finiva all'inizio.
        events.length = 0;
        timeline.add(() => events.push('last'));
        track(timeline.play());
        await run(500);
        timeline.destroy();
        a.destroy();
        assert.deepEqual(events.slice(0, 2), ['first', 'last']);
    });

    /**
     * INCOERENZA 118 (test/docs/INCOERENZE.md), corretta. Mentre la timeline aspetta gli fps la corsa nuova non esiste
     * ancora: `stop()` era ignorato, e un altro `play()` poteva lasciare aperta la Promise del primo. Con gli fps già
     * misurati l'attesa dura pochi microtask: si prova ogni istante, da 0 a 6 microtask e a 1 frame.
     */
    const startInstants = [0, 1, 2, 3, 4, 5, 6, 'frame'];

    /**
     * @param {(typeof startMethods)[number][0]} method
     * @param {number | string} instant
     * @param {boolean} freeMode
     * @param {{ isStopped: boolean; isReplayed: boolean }} actions
     */
    const interruptStart = async (
        method,
        instant,
        freeMode,
        { isStopped, isReplayed }
    ) => {
        const tween = tweenFactories['time tween']();
        let completed = 0;
        let adds = 0;
        const timeline = createTimeline({ freeMode })
            .add(() => adds++)
            .goTo(tween, { x: 100 })
            .label({ name: 'middle' })
            .goTo(tween, { x: 200 });
        timeline.onComplete(() => completed++);
        const start = () =>
            track(
                method === 'playFrom' || method === 'playFromReverse'
                    ? timeline[method]('middle')
                    : timeline[method]()
            );
        const first = start();
        if (instant === 'frame') {
            await flush();
            await run(frameMs);
        }
        for (let i = 0; i < Number(instant); i++) await Promise.resolve();
        if (isStopped) timeline.stop();
        const second = isReplayed ? start() : undefined;
        await run(isReplayed ? 700 : 300);
        const result = {
            first: first.state,
            second: second?.state,
            completed,
            adds,
            isActive: timeline.isActive(),
        };
        const { x } = tween.get();
        timeline.destroy();
        tween.destroy();
        return { result, x };
    };

    for (const [method, , to] of startMethods) {
        // `add` è il primo passo: `playFrom` parte dopo, in avanti.
        const addsByRun = method === 'playFrom' ? 0 : 1;

        test(`@${hz}Hz ${method}: stop() in un istante qualsiasi della partenza, la timeline non parte`, async () => {
            for (const freeMode of [false, true]) {
                for (const instant of startInstants) {
                    const { result } = await interruptStart(
                        method,
                        instant,
                        freeMode,
                        { isStopped: true, isReplayed: false }
                    );
                    assert.deepEqual(
                        result,
                        {
                            first: 'rejected',
                            second: undefined,
                            completed: 0,
                            adds: 0,
                            isActive: false,
                        },
                        `freeMode ${freeMode}, istante ${instant}`
                    );
                }
            }
        });

        test(`@${hz}Hz ${method}: stop() e di nuovo ${method} durante la partenza, gira solo la corsa nuova`, async () => {
            for (const freeMode of [false, true]) {
                for (const instant of startInstants) {
                    const { result, x } = await interruptStart(
                        method,
                        instant,
                        freeMode,
                        { isStopped: true, isReplayed: true }
                    );
                    assert.deepEqual(
                        { ...result, x },
                        {
                            first: 'rejected',
                            second: 'resolved',
                            completed: 1,
                            adds: addsByRun,
                            isActive: false,
                            x: to,
                        },
                        `freeMode ${freeMode}, istante ${instant}`
                    );
                }
            }
        });

        /**
         * INCOERENZA 122 (test/docs/INCOERENZE.md), corretta. Prima del primo passo visibile i tween vanno ai valori di
         * partenza con un `set`: uno `stop()` nei microtask tra la fine del `set` e il primo passo arrivava tardi, e
         * con `playReverse` partiva un `onLoopEnd` a timeline ferma.
         */
        test(`@${hz}Hz ${method}: stop() a ogni microtask dei primi frame, nessuna callback dopo`, async () => {
            for (let frames = 1; frames <= 8; frames++) {
                for (let microtasks = 0; microtasks <= 4; microtasks++) {
                    const tween = tweenFactories['time tween']();
                    /** @type {string[]} */
                    const events = [];
                    const timeline = createTimeline()
                        .add(() => events.push('add'))
                        .goTo(tween, { x: 100 })
                        .label({ name: 'middle' })
                        .goTo(tween, { x: 200 });
                    timeline.onLoopEnd(() => events.push('loopEnd'));
                    timeline.onComplete(() => events.push('complete'));
                    const played = track(
                        method === 'playFrom' || method === 'playFromReverse'
                            ? timeline[method]('middle')
                            : timeline[method]()
                    );
                    MobCore.useFrameIndex(() => {
                        MobCore.useNextTick(async () => {
                            for (let i = 0; i < microtasks; i++)
                                await Promise.resolve();
                            events.length = 0;
                            timeline.stop();
                        });
                    }, frames);
                    await run(300);
                    timeline.destroy();
                    tween.destroy();
                    assert.deepEqual(
                        { state: played.state, events },
                        { state: 'rejected', events: [] },
                        `${frames} frame e ${microtasks} microtask`
                    );
                }
            }
        });

        test(`@${hz}Hz ${method} due volte durante la partenza: una sola corsa, nessuna Promise resta aperta`, async () => {
            for (const freeMode of [false, true]) {
                for (const instant of startInstants) {
                    const { result, x } = await interruptStart(
                        method,
                        instant,
                        freeMode,
                        { isStopped: false, isReplayed: true }
                    );
                    const label = `freeMode ${freeMode}, istante ${instant}`;
                    // In attesa degli fps vince la prima chiamata, dopo la seconda.
                    assert.deepEqual(
                        [result.first, result.second].toSorted(),
                        ['rejected', 'resolved'],
                        label
                    );
                    assert.deepEqual(
                        [result.completed, result.adds, x],
                        [1, addsByRun, to],
                        label
                    );
                }
            }
        });
    }

    /**
     * INCOERENZA 114 (test/docs/INCOERENZE.md), corretta: in pausa la timeline proseguiva fino ai passi successivi. Con una
     * spring o un lerp già fermati dalla pausa il passo era saltato.
     */
    test(`@${hz}Hz addAsync risolto in pausa: callback, nuovo giro e onComplete aspettano resume`, async () => {
        /** @type {string[]} */
        const log = [];
        /** @type {(() => void) | undefined} */
        let resolveStep;
        const timeline = createTimeline({ repeat: 2 })
            .add(() => log.push('add'))
            .addAsync(({ resolve }) => (resolveStep = resolve));
        timeline.onLoopEnd(() => log.push('loop'));
        timeline.onComplete(() => log.push('complete'));
        const played = track(timeline.play());

        /** Risolve `addAsync` in pausa, poi `resume`: restituisce il log prima e dopo. */
        const resolveInPause = async () => {
            for (let i = 0; i < 100 && !resolveStep; i++) await run(frameMs);
            timeline.pause();
            resolveStep?.();
            resolveStep = undefined;
            await flush();
            await run(300);
            const paused = [...log, played.state, timeline.isPaused()];
            timeline.resume();
            // Un secondo resume non deve avviare il passo due volte.
            timeline.resume();
            await flush();
            await run(300);
            return [paused, [...log, played.state, timeline.isPaused()]];
        };

        const first = await resolveInPause();
        const second = await resolveInPause();
        timeline.destroy();
        assert.deepEqual(first, [
            ['add', 'pending', true],
            ['add', 'loop', 'add', 'pending', false],
        ]);
        assert.deepEqual(second, [
            ['add', 'loop', 'add', 'pending', true],
            ['add', 'loop', 'add', 'complete', 'resolved', false],
        ]);
    });

    test(`@${hz}Hz passo in attesa di resume, poi stop() o un nuovo play(): non parte più`, async () => {
        for (const isReplay of [false, true]) {
            let adds = 0;
            /** @type {(() => void) | undefined} */
            let resolveStep;
            const timeline = createTimeline()
                .addAsync(({ resolve }) => (resolveStep = resolve))
                .add(() => adds++);
            const played = track(timeline.play());
            for (let i = 0; i < 100 && !resolveStep; i++) await run(frameMs);
            timeline.pause();
            resolveStep?.();
            await run(100);
            if (isReplay) track(timeline.play());
            else timeline.stop();
            await run(200);
            timeline.resume();
            await run(200);
            // Il nuovo play() è fermo sul suo addAsync.
            assert.equal(adds, 0);
            assert.equal(played.state, 'rejected');
            resolveStep?.();
            await run(200);
            assert.equal(adds, isReplay ? 1 : 0);
            timeline.destroy();
        }
    });

    test(`@${hz}Hz stagger, pausa tra l'arrivo del tween e la fine del passo: il passo successivo aspetta resume`, async () => {
        const tween = MobTween.createTimeTween({
            data: { x: 0 },
            duration: 200,
            stagger: { each: hz / 10, waitComplete: true },
        });
        /** @type {number[]} */
        const last = [0, 0, 0, 0];
        for (const i of last.keys()) tween.subscribe(({ x }) => (last[i] = x));
        let adds = 0;
        const timeline = createTimeline({ autoSet: false })
            .goTo(tween, { x: 100 })
            .add(() => adds++);
        const played = track(timeline.play());
        for (let i = 0; i < 400 && last[0] !== 100; i++) await run(frameMs);
        timeline.pause();
        assert.notEqual(last.at(-1), 100);
        await run(1000);
        const paused = { adds, state: played.state };
        timeline.resume();
        await run(1000);
        const { state } = played;
        timeline.destroy();
        tween.destroy();
        assert.deepEqual(paused, { adds: 0, state: 'pending' });
        assert.deepEqual({ adds, state }, { adds: 1, state: 'resolved' });
    });

    for (const [name, factory] of Object.entries(tweenFactories)) {
        test(`@${hz}Hz ${name}: reverseNext() in pausa durante il ritardo di un passo: nessun movimento fino a resume`, async () => {
            const tween = factory();
            const timeline = createTimeline({ autoSet: false })
                .goTo(tween, { x: 50 })
                .goTo(tween, { x: 100 }, { delay: 5000 });
            track(timeline.play());
            for (let i = 0; i < 800 && tween.get().x !== 50; i++)
                await run(frameMs);
            await run(100);
            timeline.pause();
            timeline.reverseNext();
            let values = 0;
            tween.subscribe(() => values++);
            await run(500);
            const paused = { values, x: tween.get().x };
            timeline.resume();
            await run(500);
            const isMoving = values > 0;
            timeline.destroy();
            tween.destroy();
            assert.deepEqual(paused, { values: 0, x: 50 });
            assert.equal(isMoving, true);
        });
    }

    for (const name of /** @type {const} */ (['spring', 'lerp'])) {
        test(`@${hz}Hz ${name} fermato dalla pausa: il passo successivo, raggiunto in pausa, lo anima dopo resume`, async () => {
            const tween = tweenFactories[name]();
            const short = MobTween.createTimeTween({
                data: { y: 0 },
                duration: 100,
            });
            /** @type {(() => void) | undefined} */
            let resolveStep;
            // Gruppo chiuso dal più corto: il tween è ancora in corsa quando parte addAsync.
            const timeline = createTimeline({ autoSet: false })
                .createGroup({ waitComplete: false })
                .goTo(tween, { x: 100 })
                .goTo(short, { y: 1 })
                .closeGroup()
                .addAsync(({ resolve }) => (resolveStep = resolve))
                .goTo(tween, { x: 500 });
            const played = track(timeline.play());
            for (let i = 0; i < 200 && !resolveStep; i++) await run(frameMs);
            timeline.pause();
            await run(100);
            resolveStep?.();
            await run(200);
            const isPaused = timeline.isPaused();
            timeline.resume();
            await run(6000);
            const { x } = tween.get();
            timeline.destroy();
            tween.destroy();
            short.destroy();
            assert.deepEqual(
                { isPaused, x, state: played.state },
                { isPaused: true, x: 500, state: 'resolved' }
            );
        });
    }

    /**
     * INCOERENZA 115 (test/docs/INCOERENZE.md), corretta: la risoluzione restava in coda finché qualcosa non avviava un
     * frame. Se era un nuovo `play()` ad avviarlo, si risolveva subito la Promise nuova.
     */
    for (const freeMode of [false, true]) {
        for (const method of /** @type {const} */ (['play', 'playReverse'])) {
            const label = `@${hz}Hz ${method}, freeMode ${freeMode}, ultimo passo addAsync risolto a loop fermo`;

            /**
             * Timeline ferma sull'ultimo passo, con il loop spento. `next` attende che il passo riparta.
             */
            const createIdle = async () => {
                /** @type {(() => void) | undefined} */
                let resolveStep;
                const timeline = createTimeline({ freeMode }).addAsync(
                    ({ resolve }) => (resolveStep = resolve)
                );
                const next = async () => {
                    for (let i = 0; i < 200 && !resolveStep; i++)
                        await run(frameMs);
                    await run(1000);
                    const release = resolveStep;
                    resolveStep = undefined;
                    return release;
                };
                const played = track(timeline[method]());
                return { timeline, played, next, release: await next() };
            };

            test(`${label}: la Promise si risolve con l'onComplete, in pausa dopo resume`, async () => {
                for (const isPaused of [false, true]) {
                    const { timeline, played, release } = await createIdle();
                    let completed = 0;
                    timeline.onComplete(() => completed++);
                    assert.equal(pendingFrames(), 0);
                    if (isPaused) timeline.pause();
                    release?.();
                    await flush();
                    await run(200);
                    const paused = [played.state, completed];
                    timeline.resume();
                    await flush();
                    await run(200);
                    const end = [played.state, completed];
                    timeline.destroy();
                    assert.deepEqual(
                        paused,
                        isPaused ? ['pending', 0] : ['resolved', 1]
                    );
                    assert.deepEqual(end, ['resolved', 1]);
                }
            });

            test(`${label}: un nuovo ${method} non si risolve prima della sua fine`, async () => {
                const { timeline, played, next, release } = await createIdle();
                release?.();
                await run(1000);
                const replayed = track(timeline[method]());
                const releaseReplay = await next();
                const states = [played.state, replayed.state];
                releaseReplay?.();
                await flush();
                await run(200);
                const { state } = replayed;
                timeline.destroy();
                assert.deepEqual(
                    [...states, state],
                    ['resolved', 'pending', 'resolved']
                );
            });
        }
    }

    /**
     * Tween con delay in un gruppo, pausa durante il delay: il delay non scorre in pausa (`#waitDelay`, `timeInPause`)
     * e il tween non parte. Si prova la pausa a più istanti attorno alla scadenza del delay (300ms), anche nei frame tra
     * la partenza del tween e il suo primo frame (lì lo ferma `pause()`).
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

    /**
     * INCOERENZA 119 (test/docs/INCOERENZE.md), corretta. `destroy()` svuota la lista dei passi mentre il passo che lo ha
     * chiamato è ancora in corso: `#run` rileggeva la riga dalla lista e lanciava un TypeError non gestito.
     */
    for (const [step, addStep] of Object.entries({
        add: (/** @type {any} */ timeline) =>
            timeline.add(() => timeline.destroy()),
        addAsync: (/** @type {any} */ timeline) =>
            timeline.addAsync((/** @type {any} */ { resolve }) => {
                timeline.destroy();
                resolve();
            }),
        suspend: (/** @type {any} */ timeline) =>
            timeline.suspend(() => {
                timeline.destroy();
                return true;
            }),
    })) {
        test(`@${hz}Hz destroy() dentro ${step}: nessun errore, Promise rifiutata, il passo dopo non parte`, async () => {
            const { a, b, moves } = create();
            const timeline = createTimeline().goTo(a, { x: 100 });
            addStep(timeline).goTo(b, { y: 50 });
            /** @type {ReturnType<typeof track> | undefined} */
            let promise;
            const errors = await collectUnhandled(async () => {
                promise = track(timeline.play());
                await run(1000);
            });
            assert.deepEqual(errors, []);
            assert.equal(promise?.state, 'rejected');
            assert.equal(timeline.isActive(), false);
            assert.equal(moves('a').at(-1)?.to, 100);
            assert.deepEqual(moves('b'), []);
        });
    }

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
     * Fase iniziale di `play()`: percorso immediato dei passi e `set` dei valori iniziali, alcuni frame. Si prova a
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

    /**
     * INCOERENZA 121 (test/docs/INCOERENZE.md), corretta. Senza `inheritProps` non c'è nulla da calcolare e nessun passo
     * tocca il tween: prima `goTo` e `goFrom` lo riportavano ai dati iniziali, `set` e `goFromTo` no.
     */
    for (const [method, addStep] of Object.entries({
        set: (/** @type {any} */ timeline, /** @type {any} */ tween) =>
            timeline.set(tween, { x: 50 }),
        goTo: (/** @type {any} */ timeline, /** @type {any} */ tween) =>
            timeline.goTo(tween, { x: 50 }),
        goFrom: (/** @type {any} */ timeline, /** @type {any} */ tween) =>
            timeline.goFrom(tween, { x: 50 }),
        goFromTo: (/** @type {any} */ timeline, /** @type {any} */ tween) =>
            timeline.goFromTo(tween, { x: 0 }, { x: 50 }),
    })) {
        test(`@${hz}Hz inheritProps false: aggiungere un ${method} non tocca il tween, né fermo né in corsa`, async () => {
            const a = createLinear({ x: 0 }, 1000);
            a.setImmediate({ x: 70 });
            const timeline = createTimeline({ inheritProps: false });
            addStep(timeline, a);
            assert.equal(a.get().x, 70);

            const running = track(a.goTo({ x: 100 }));
            await run(300);
            addStep(timeline, a);
            await run(2000);
            assert.equal(running.state, 'resolved');
            assert.equal(a.get().x, 100);
            timeline.destroy();
        });
    }
};
