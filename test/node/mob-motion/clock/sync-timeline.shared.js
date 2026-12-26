/**
 * Sync timeline con il clock finto, condiviso da `sync-timeline-<hz>hz.test.js` (una frequenza per processo).
 *
 * Un sequencer lineare 0 → 100 su `duration` 10 (valore = tempo / 10 con timeline da 1000ms) rende ogni valore
 * leggibile come tempo. I valori arrivano con `useFrame`: un frame dopo il calcolo.
 *
 * Spec: docs/data/mob-motion/sync-timeline.json, docs/snippets/mob-motion/sync-timeline*.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getNow } from '../../../infra/fake-browser.js';
import { guardLoopStop, setupClock, track, flush } from './helpers.js';
import { captureConsole } from '../../mob-core/store/helpers.js';

const { MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/** @param {number} hz */
export const syncTimeline = (hz) => {
    const frameMs = 1000 / hz;
    const run = (/** @type {number} */ ms) => advance(ms, hz);

    /**
     * @param {Record<string, any>} [options]
     */
    const create = (options = {}) => {
        const sequencer = MobTween.createSequencer({
            data: { x: 0 },
            duration: 10,
        })
            .goTo({ x: 100 }, { start: 0, end: 10 })
            .label('half', 5);
        const start = getNow();
        /** @type {[number, number][]} */
        const values = [];
        sequencer.subscribe(({ x }) => values.push([getNow() - start, x]));
        const timeline = MobTimeline.createSyncTimeline({
            duration: 1000,
            ...options,
        }).add(sequencer);
        /** @type {(string | number)[][]} */
        const events = [];
        timeline.onLoopEnd(({ loop, direction }) =>
            events.push(['loop', loop, direction])
        );
        timeline.onComplete(() => events.push(['complete']));
        const elapsed = () => getNow() - start;
        return {
            timeline,
            values,
            events,
            elapsed,
            last: () => values.at(-1)?.[1],
        };
    };

    /**
     * @param {Promise<any>} promise
     * @param {() => number} elapsed
     */
    const settledAt = (promise, elapsed) => {
        const state = { at: NaN };
        promise.then(
            () => (state.at = elapsed()),
            () => {}
        );
        return state;
    };

    before(() => setupClock(hz));

    guardLoopStop(hz);

    test(`@${hz}Hz play: valori lineari nel tempo, valore finale esatto, Promise a duration`, async () => {
        const { timeline, values, last, elapsed } = create();
        const play = timeline.play();
        const promise = track(play);
        const done = settledAt(play, elapsed);
        await run(500);
        // 3 frame di avvio, più uno di margine.
        assert.ok(
            Math.abs((last() ?? NaN) - elapsed() / 10) <= (4 * frameMs) / 10,
            `a ${elapsed()}ms: ${last()}`
        );
        assert.equal(timeline.isActive(), true);
        await run(1000);
        assert.equal(promise.state, 'resolved');
        assert.equal(last(), 100);
        assert.ok(
            // Si chiude al primo frame oltre duration (nessun anticipo sull'ultimo giro).
            done.at >= 1000 && done.at - 1000 <= 3 * frameMs + 1,
            `risolta a ${done.at}`
        );
        for (let i = 1; i < values.length; i++)
            assert.ok(values[i][1] >= values[i - 1][1]);
        assert.equal(timeline.isActive(), false);
        timeline.destroy();
    });

    // Default della sync timeline (1000ms), non quello del sequencer (10, unità astratta scalata sulla timeline).
    // Prima una timeline senza duration valida durava 10ms.
    for (const [label, duration, warningCount] of /** @type {const} */ ([
        ['senza duration', undefined, 0],
        ['duration non valida (0)', 0, 1],
    ])) {
        test(`@${hz}Hz ${label}: default 1000ms, il sequencer è scalato su quella durata`, async (t) => {
            const warnings = captureConsole(t);
            const { timeline, last, elapsed } = create({ duration });
            assert.equal(warnings.length, warningCount);
            const play = timeline.play();
            const done = settledAt(play, elapsed);
            // A metà corsa (con 10ms sarebbe già finita): tolleranza larga, lo sfasamento di avvio non è l'oggetto del test.
            await run(500);
            assert.ok(
                Math.abs((last() ?? NaN) - 50) <= 10,
                `a 500ms: ${last()}`
            );
            await run(1000);
            assert.equal(last(), 100);
            assert.ok(
                done.at >= 1000 && done.at - 1000 <= 3 * frameMs + 1,
                `risolta a ${done.at}`
            );
            timeline.destroy();
        });
    }

    test(`@${hz}Hz setDuration dopo add: la timeline dura la nuova durata, il sequencer la copre tutta`, async () => {
        const { timeline, last, elapsed } = create();
        timeline.setDuration(2000);
        const done = settledAt(timeline.play(), elapsed);
        // A metà corsa: con il sequencer scalato sulla durata vecchia sarebbe già a 100.
        await run(1000);
        assert.ok(Math.abs((last() ?? NaN) - 50) <= 10, `a 1000ms: ${last()}`);
        await run(1500);
        assert.equal(last(), 100);
        assert.ok(
            done.at >= 2000 && done.at - 2000 <= 3 * frameMs + 1,
            `risolta a ${done.at}`
        );
        timeline.destroy();
    });

    test(`@${hz}Hz onUpdate: un evento per frame, tempo da 0 a duration, direzione forward`, async () => {
        const { timeline } = create();
        /** @type {{ time: number; direction: string }[]} */
        const updates = [];
        timeline.onUpdate(({ time, direction }) =>
            updates.push({ time, direction })
        );
        track(timeline.play());
        await run(1500);
        assert.equal(updates[0].time, 0);
        assert.equal(updates.at(-1)?.time, 1000);
        assert.ok(
            Math.abs(updates.length - hz - 1) <= 2,
            `${updates.length} update`
        );
        assert.ok(updates.every(({ direction }) => direction === 'forward'));
        timeline.destroy();
    });

    test(`@${hz}Hz onComplete e onLoopEnd: complete prima dell'ultimo loopEnd`, async () => {
        const { timeline, events } = create();
        track(timeline.play());
        await run(1500);
        assert.deepEqual(events, [['complete'], ['loop', 1, 'forward']]);
        timeline.destroy();
    });

    test(`@${hz}Hz repeat 3: tre giri, ripartenza da 0, Promise a 3·duration`, async () => {
        const { timeline, values, events, last, elapsed } = create({
            repeat: 3,
        });
        const done = settledAt(timeline.play(), elapsed);
        await run(4000);
        assert.deepEqual(events, [
            ['loop', 1, 'forward'],
            ['loop', 2, 'forward'],
            ['complete'],
            ['loop', 3, 'forward'],
        ]);
        assert.equal(last(), 100);
        assert.ok(
            Math.abs(done.at - 3000) <= 4 * frameMs,
            `risolta a ${done.at}`
        );
        // Dopo il primo giro il valore riparte dal basso.
        const restart = values.find(
            ([t, x], i) => i > 0 && x < values[i - 1][1]
        );
        assert.ok(
            restart &&
                restart[1] < 5 &&
                Math.abs(restart[0] - 1000) <= 5 * frameMs + 1,
            `${restart}`
        );
        timeline.destroy();
    });

    test(`@${hz}Hz yoyo con repeat 2: andata e ritorno, fine a 0`, async () => {
        const { timeline, events, last, values } = create({
            repeat: 2,
            yoyo: true,
        });
        track(timeline.play());
        await run(1500);
        assert.equal(timeline.getDirection(), 'backward');
        await run(1500);
        assert.deepEqual(events, [
            ['loop', 1, 'forward'],
            ['complete'],
            ['loop', 2, 'backward'],
        ]);
        assert.equal(last(), 0);
        assert.ok(Math.max(...values.map(([, x]) => x)) === 100);
        timeline.destroy();
    });

    test(`@${hz}Hz playReverse: da 100 a 0`, async () => {
        const { timeline, values, last } = create();
        const promise = track(timeline.playReverse());
        await run(1500);
        assert.equal(promise.state, 'resolved');
        assert.ok(values[0][1] >= 98, `${values[0][1]}`);
        assert.equal(last(), 0);
        timeline.destroy();
    });

    test(`@${hz}Hz playFrom: da label o da tempo; playFromReverse da label`, async () => {
        const { timeline, values, last } = create();
        const fromLabel = track(timeline.playFrom('half'));
        await run(2 * frameMs);
        assert.ok(Math.abs(values[0][1] - 50) <= 2, `${values[0][1]}`);
        await run(1000);
        assert.equal(fromLabel.state, 'resolved');
        assert.ok((last() ?? 0) >= 99);

        const count = values.length;
        track(timeline.playFrom(250));
        await run(2 * frameMs);
        assert.ok(Math.abs(values[count][1] - 25) <= 2, `${values[count][1]}`);
        await run(1000);

        const reverseCount = values.length;
        const fromReverse = track(timeline.playFromReverse('half'));
        await run(2 * frameMs);
        assert.ok(
            Math.abs(values[reverseCount][1] - 50) <= 2,
            `${values[reverseCount][1]}`
        );
        await run(1000);
        assert.equal(fromReverse.state, 'resolved');
        assert.ok((last() ?? 100) <= 1);
        timeline.destroy();
    });

    // INCOERENZA 38 (corretta): il warning non scattava mai, la timeline partiva da 0 in silenzio.
    test(`@${hz}Hz playFrom con label inesistente: warning, parte da 0`, async (t) => {
        const warnings = captureConsole(t);
        const { timeline, values } = create();
        track(timeline.playFrom('missing'));
        await run(2 * frameMs);
        assert.ok(values[0][1] <= 2, `${values[0][1]}`);
        assert.equal(warnings.length, 1);
        timeline.destroy();
    });

    // Regressione INCOERENZA 11 (test/docs/INCOERENZE.md): con repeat 1 la fine anticipava di mezzo frame.
    test(`@${hz}Hz valore finale esatto anche quando l'ultimo frame non cade su duration`, async () => {
        const { timeline, last } = create();
        /** @type {number[]} */
        const finals = [];
        for (const from of [500, 333, 250, 123, 77]) {
            track(timeline.playFrom(from));
            await run(1500);
            finals.push(last() ?? NaN);
            track(timeline.playFromReverse(from));
            await run(1500);
            finals.push(last() ?? NaN);
        }
        timeline.destroy();
        assert.deepEqual(finals, [100, 0, 100, 0, 100, 0, 100, 0, 100, 0]);
    });

    test(`@${hz}Hz pause/resume: valore fermo, isPaused, durata allungata della pausa`, async () => {
        const { timeline, last, elapsed } = create();
        const done = settledAt(timeline.play(), elapsed);
        await run(300);
        timeline.pause();
        await run(2 * frameMs);
        const paused = last();
        assert.equal(timeline.isPaused(), true);
        await run(1000);
        assert.equal(last(), paused);
        timeline.resume();
        assert.equal(timeline.isPaused(), false);
        await run(1500);
        assert.equal(last(), 100);
        // 1000ms di animazione + pausa (2 frame + 1000ms). La contabilità della pausa dipende da dove cadono i
        // frame: misurato da -4 a +5 frame a 60Hz, da 0 a +3 a 120Hz.
        assert.ok(
            Math.abs(done.at - 2000 - 2 * frameMs) <= 5 * frameMs + 1,
            `risolta a ${done.at}`
        );
        timeline.destroy();
    });

    test(`@${hz}Hz reverse(): inverte la direzione e torna a 0`, async () => {
        const { timeline, last, elapsed } = create();
        const done = settledAt(timeline.play(), elapsed);
        await run(300);
        timeline.reverse();
        assert.equal(timeline.getDirection(), 'backward');
        await run(1000);
        assert.equal(last(), 0);
        // 300ms avanti, 300ms indietro.
        assert.ok(
            Math.abs(done.at - 600) <= 4 * frameMs,
            `risolta a ${done.at}`
        );
        timeline.destroy();
    });

    test(`@${hz}Hz stop: Promise rifiutata, valore fermo, timeline inattiva`, async () => {
        const { timeline, last } = create();
        const promise = track(timeline.play());
        await run(300);
        timeline.stop();
        await flush();
        assert.equal(promise.state, 'rejected');
        assert.equal(promise.reason, MobCore.ANIMATION_STOP_REJECT);
        assert.equal(timeline.isActive(), false);
        // Il valore del frame già in coda arriva comunque.
        await run(2 * frameMs);
        const stopped = last();
        await run(1000);
        assert.equal(last(), stopped);
        timeline.destroy();
    });

    test(`@${hz}Hz play({ useCurrent: true }) in corsa: continua senza ripartire, rifiuta la Promise precedente`, async () => {
        const { timeline, values, last } = create();
        const first = track(timeline.play());
        await run(300);
        const before = last() ?? NaN;
        const second = track(timeline.play({ useCurrent: true }));
        await run(3 * frameMs);
        const count = values.length;
        assert.ok(
            values.slice(count - 3).every(([, x]) => x >= before),
            `${before} → ${values.slice(-3)}`
        );
        await run(1500);
        assert.equal(first.state, 'rejected');
        assert.equal(second.state, 'resolved');
        assert.equal(last(), 100);
        timeline.destroy();
    });

    // Regressione INCOERENZA 9 (test/docs/INCOERENZE.md): la seconda Promise restava pendente per sempre.
    test(`@${hz}Hz due play nello stesso tick: la seconda Promise si risolve`, async () => {
        const { timeline, last } = create();
        const first = track(timeline.play());
        const second = track(timeline.play());
        await run(1500);
        timeline.destroy();
        assert.equal(first.state, 'rejected');
        assert.equal(last(), 100);
        assert.equal(second.state, 'resolved');
    });

    test(`@${hz}Hz play() e playFrom(500) nello stesso tick: parte l'animazione dell'ultima chiamata`, async () => {
        const { timeline, values, last } = create();
        const first = track(timeline.play());
        const second = track(timeline.playFrom(500));
        await run(1500);
        assert.ok(
            Math.abs(values[0][1] - 50) <= 2,
            `primo valore ${values[0][1]}`
        );
        assert.equal(first.state, 'rejected');
        assert.equal(second.state, 'resolved');
        assert.equal(last(), 100);
        timeline.destroy();
    });

    test(`@${hz}Hz play() e stop() nello stesso tick: la timeline non parte`, async () => {
        const { timeline, values } = create();
        const promise = track(timeline.play());
        timeline.stop();
        await run(1500);
        assert.equal(promise.state, 'rejected');
        assert.equal(values.length, 0);
        assert.equal(timeline.isActive(), false);
        timeline.destroy();
    });

    test(`@${hz}Hz destroy: nessun valore dopo`, async () => {
        const { timeline, values } = create();
        track(timeline.play());
        await run(300);
        timeline.destroy();
        await run(frameMs * 2);
        const count = values.length;
        await run(1000);
        assert.equal(values.length, count);
    });
};
