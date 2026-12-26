/**
 * Stagger applicato a time tween e spring con il clock finto, condiviso da `stagger-clock-<hz>hz.test.js`.
 *
 * Lo stagger ritarda ogni subscriber di `each` frame a 60fps, scalati con gli fps (INCOERENZA 6): la distanza in ms
 * tra due elementi deve essere la stessa a 60 e 120Hz. Si confrontano le distanze, non gli istanti assoluti: il
 * primo valore arriva dopo la misura degli fps (`useFps`), che dipende dalla frequenza.
 *
 * Con lo stagger `onComplete` è per elemento: l'i-esima callback scatta un frame dopo l'ultimo valore dell'i-esimo
 * subscriber.
 *
 * Spec: docs/data/mob-motion/stagger.json, docs/data/mob-motion/tween-spring-lerp.json.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getNow, pendingFrames } from '../../../infra/fake-browser.js';
import { guardLoopStop, setupClock, track } from './helpers.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/** @param {number} hz */
export const staggerClock = (hz) => {
    const frameMs = 1000 / hz;
    const run = (/** @type {number} */ ms) => advance(ms, hz);
    /** `each` frame a 60fps in ms. */
    const eachMs = (/** @type {number} */ each) => (each * 1000) / 60;

    /**
     * @param {'tween' | 'spring'} kind
     * @param {Record<string, any>} stagger
     */
    const create = (kind, stagger) =>
        kind === 'tween'
            ? MobTween.createTimeTween({
                  data: { x: 0 },
                  duration: 500,
                  stagger,
              })
            : MobTween.createSpring({
                  data: { x: 0 },
                  config: 'gentle',
                  stagger,
              });

    /**
     * Registra `count` subscriber e ne traccia primo valore > 0, ultimo valore e istante dell'ultimo valore.
     *
     * @param {any} tween
     * @param {number} count
     * @param {'subscribe' | 'subscribeCache'} [method]
     */
    const subscribers = (tween, count, method = 'subscribeCache') => {
        const start = getNow();
        const items = Array.from({ length: count }, () => ({
            /** @type {number | undefined} */ firstAt: undefined,
            /** @type {number | undefined} */ last: undefined,
            /** @type {number | undefined} */ lastAt: undefined,
        }));
        for (const item of items)
            tween[method](({ x }) => {
                const now = getNow() - start;
                if (item.firstAt === undefined && x > 0) item.firstAt = now;
                item.last = x;
                item.lastAt = now;
            });
        return { items, start };
    };

    /**
     * @param {(number | undefined)[]} times
     * @param {number} gap
     * @param {string} label
     */
    const assertGaps = (times, gap, label) => {
        for (let i = 1; i < times.length; i++) {
            const a = times[i - 1];
            const b = times[i];
            assert.ok(a !== undefined && b !== undefined, `${label}: ${times}`);
            assert.ok(
                Math.abs(b - a - gap) <= frameMs + 1,
                `${label}: distanza ${(b - a).toFixed(1)}ms, attesa ${gap.toFixed(1)}ms (${times.map((t) => t?.toFixed(0))})`
            );
        }
    };

    before(async () => {
        await setupClock(hz);
        // Senza warmup `instantFps` resta 60: lo stagger deve scalare con la frequenza reale.
        MobCore.store.set('instantFps', hz);
    });
    guardLoopStop(hz);

    for (const kind of /** @type {const} */ (['tween', 'spring'])) {
        for (const method of /** @type {const} */ ([
            'subscribe',
            'subscribeCache',
        ])) {
            test(`@${hz}Hz ${kind} ${method}: ogni elemento ritardato di each, stessa distanza in ms`, async () => {
                const tween = create(kind, { each: 3 });
                const { items } = subscribers(tween, 4, method);
                const promise = track(tween.goTo({ x: 100 }));
                await run(4000);
                assert.equal(promise.state, 'resolved');
                assert.deepEqual(
                    items.map(({ last }) => last),
                    [100, 100, 100, 100]
                );
                assertGaps(
                    items.map(({ firstAt }) => firstAt),
                    eachMs(3),
                    'inizio'
                );
                assertGaps(
                    items.map(({ lastAt }) => lastAt),
                    eachMs(3),
                    'fine'
                );
                assert.equal(pendingFrames(), 0);
                tween.destroy();
            });
        }

        test(`@${hz}Hz ${kind}: la Promise si risolve al primo elemento, con waitComplete all'ultimo`, async () => {
            const resolvedAt = async (/** @type {boolean} */ waitComplete) => {
                const tween = create(kind, { each: 3, waitComplete });
                const { items, start } = subscribers(tween, 4);
                let doneAt = 0;
                track(
                    tween
                        .goTo({ x: 100 })
                        .then(() => (doneAt = getNow() - start))
                );
                await run(4000);
                tween.destroy();
                return {
                    doneAt,
                    lastAt: items.map(({ lastAt }) => lastAt ?? NaN),
                };
            };
            const fast = await resolvedAt(false);
            assert.ok(
                Math.abs(fast.doneAt - fast.lastAt[0]) <= frameMs + 1,
                `${fast.doneAt} vs ${fast.lastAt}`
            );
            const slow = await resolvedAt(true);
            assert.ok(
                Math.abs(slow.doneAt - slow.lastAt[3]) <= frameMs + 1,
                `${slow.doneAt} vs ${slow.lastAt}`
            );
        });

        test(`@${hz}Hz ${kind}: from end inverte l'ordine`, async () => {
            const tween = create(kind, { each: 3, from: 'end' });
            const { items } = subscribers(tween, 4);
            track(tween.goTo({ x: 100 }));
            await run(4000);
            assertGaps(
                items.map(({ firstAt }) => firstAt).reverse(),
                eachMs(3),
                'inizio'
            );
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: un onComplete per elemento, un frame dopo il suo ultimo valore`, async () => {
            const tween = create(kind, { each: 3 });
            const { items, start } = subscribers(tween, 4);
            /** @type {[number, number][]} */
            const completes = [];
            for (let i = 0; i < 4; i++)
                tween.onComplete(
                    ({ x }) => (completes[i] = [getNow() - start, x])
                );
            track(tween.goTo({ x: 100 }));
            await run(4000);
            for (const [i, item] of items.entries()) {
                const [at, x] = completes[i];
                assert.equal(x, 100);
                const delta = at - (item.lastAt ?? NaN);
                assert.ok(
                    delta > 0 && delta <= 2 * frameMs + 1,
                    `onComplete ${i}: ${delta}ms dopo l'ultimo valore`
                );
            }
            tween.destroy();
        });
    }

    test(`@${hz}Hz stop: con clearCache gli elementi non ancora partiti non ricevono valori`, async () => {
        const tween = create('tween', { each: 10 });
        const { items } = subscribers(tween, 4);
        const promise = track(tween.goTo({ x: 100 }));
        await run(150);
        tween.stop();
        await run(2000);
        assert.equal(promise.state, 'rejected');
        assert.ok((items[0].last ?? 0) > 0);
        assert.equal(items[2].lastAt, undefined);
        assert.equal(items[3].lastAt, undefined);
        assert.equal(pendingFrames(), 0);
        tween.destroy();
    });

    test(`@${hz}Hz stop({ clearCache: false }): ogni elemento arriva al valore di stop col suo ritardo`, async () => {
        const tween = create('tween', { each: 10 });
        const { items } = subscribers(tween, 4);
        track(tween.goTo({ x: 100 }));
        await run(150);
        tween.stop({ clearCache: false });
        const stopped = tween.get().x;
        await run(2000);
        assert.deepEqual(
            items.map(({ last }) => last),
            [stopped, stopped, stopped, stopped]
        );
        assertGaps(
            items.map(({ lastAt }) => lastAt),
            eachMs(10),
            'fine'
        );
        tween.destroy();
    });

    test(`@${hz}Hz pause/resume: valori finali esatti, distanza tra elementi invariata`, async () => {
        const tween = create('tween', { each: 10 });
        const { items } = subscribers(tween, 4);
        const promise = track(tween.goTo({ x: 100 }));
        await run(200);
        tween.pause();
        await run(1000);
        tween.resume();
        await run(3000);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(
            items.map(({ last }) => last),
            [100, 100, 100, 100]
        );
        assertGaps(
            items.map(({ lastAt }) => lastAt),
            eachMs(10),
            'fine'
        );
        tween.destroy();
    });

    /**
     * INCOERENZA 10: con un numero di `onComplete` diverso dai subscriber le callback non sono abbinate agli elementi:
     * scattano tutte alla fine, come senza stagger, un frame dopo la risoluzione della Promise (primo elemento, con
     * `waitComplete` l'ultimo).
     */
    for (const kind of /** @type {const} */ (['tween', 'spring'])) {
        for (const [count, waitComplete] of /** @type {const} */ ([
            [1, false],
            [1, true],
            [6, false],
            [6, true],
        ])) {
            test(`@${hz}Hz ${kind}: ${count} onComplete con 4 subscriber (waitComplete: ${waitComplete}) scattano tutti alla fine`, async () => {
                const tween = create(kind, { each: 3, waitComplete });
                const { items, start } = subscribers(tween, 4);
                /** @type {[number, number][]} */
                const completes = [];
                for (let i = 0; i < count; i++)
                    tween.onComplete(({ x }) =>
                        completes.push([getNow() - start, x])
                    );
                /** @type {unknown[]} */
                const errors = [];
                const onError = (/** @type {unknown} */ error) =>
                    errors.push(error);
                process.on('unhandledRejection', onError);
                let doneAt = 0;
                const promise = track(
                    tween
                        .goTo({ x: 100 })
                        .then(() => (doneAt = getNow() - start))
                );
                await run(4000);
                process.off('unhandledRejection', onError);
                tween.destroy();
                assert.deepEqual(errors, []);
                assert.equal(promise.state, 'resolved');
                assert.deepEqual(
                    items.map(({ last }) => last),
                    [100, 100, 100, 100]
                );
                assert.equal(completes.length, count);
                const reference = waitComplete
                    ? (items[3].lastAt ?? NaN)
                    : (items[0].lastAt ?? NaN);
                for (const [at, x] of completes) {
                    assert.equal(x, 100);
                    const delta = at - doneAt;
                    assert.ok(
                        delta > 0 && delta <= frameMs + 1,
                        `onComplete ${delta}ms dopo la Promise`
                    );
                    assert.ok(
                        at - reference > 0 && at - reference <= 2 * frameMs + 1,
                        `onComplete a ${at}ms, elemento di riferimento a ${reference}ms`
                    );
                }
                assert.equal(pendingFrames(), 0);
            });
        }
    }

    // INCOERENZA 116: la Promise restava aperta e isActive restava true.
    for (const kind of /** @type {const} */ (['tween', 'spring'])) {
        for (const waitComplete of [true, false]) {
            test(`@${hz}Hz ${kind}: stagger senza subscriber, waitComplete ${waitComplete}: la Promise si risolve all'arrivo, onComplete una volta`, async () => {
                const tween = create(kind, { each: 3, waitComplete });
                let completed = 0;
                tween.onComplete(() => completed++);
                const promise = track(tween.goTo({ x: 100 }));
                await run(4000);
                const { x } = tween.get();
                const isActive = tween.isActive();
                tween.destroy();
                assert.deepEqual(
                    { x, state: promise.state, isActive, completed },
                    { x: 100, state: 'resolved', isActive: false, completed: 1 }
                );
            });
        }
    }

    /**
     * INCOERENZA 117: "cb is not a function" a ogni frame. 4 elementi, 3 colonne: la seconda riga ha un solo elemento.
     * Con `row: 4` un posto vuoto cade tra i primi 4: non deve decidere lui la fine della corsa.
     */
    for (const method of /** @type {const} */ ([
        'subscribe',
        'subscribeCache',
    ])) {
        for (const [row, from, waitComplete] of /** @type {const} */ ([
            [2, 'start', true],
            [4, 'start', true],
            [4, 'end', false],
        ])) {
            test(`@${hz}Hz griglia per righe incompleta (${method}, row ${row}, from ${from}, waitComplete ${waitComplete}): nessun errore, la Promise segue un elemento reale`, async () => {
                const tween = create('tween', {
                    each: 3,
                    from,
                    waitComplete,
                    grid: { col: 3, row, direction: 'row' },
                });
                const { items, start } = subscribers(tween, 4, method);
                let doneAt = NaN;
                const promise = track(
                    tween
                        .goTo({ x: 100 })
                        .then(() => (doneAt = getNow() - start))
                );
                /** @type {Set<string>} */
                const errors = new Set();
                for (let i = 0; i < 2000 / frameMs; i++) {
                    try {
                        await run(frameMs);
                    } catch (error) {
                        errors.add(String(error));
                    }
                }
                tween.destroy();
                assert.deepEqual([...errors], []);
                assert.equal(promise.state, 'resolved');
                assert.deepEqual(
                    items.map(({ last }) => last),
                    [100, 100, 100, 100]
                );
                const ends = items.map(({ lastAt }) => lastAt ?? NaN);
                const reference = waitComplete
                    ? Math.max(...ends)
                    : Math.min(...ends);
                assert.ok(
                    Math.abs(doneAt - reference) <= frameMs + 1,
                    `Promise a ${doneAt}ms, elemento a ${reference}ms`
                );
            });
        }
    }
};
