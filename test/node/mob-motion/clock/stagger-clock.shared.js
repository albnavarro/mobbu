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
import { setupClock, track } from './helpers.js';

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
        MobCore.store.quickSetProp('instantFps', hz);
    });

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

    // In fondo: il crash di INCOERENZA 10 lascia lo stato di MobCore sporco per i test successivi.
    for (const kind of /** @type {const} */ (['tween', 'spring'])) {
        test(
            `@${hz}Hz ${kind}: un solo onComplete con più subscriber`,
            {
                todo: 'INCOERENZA 10 (src/js/todo/test-concept/INCOERENZE.md): TypeError in getDefaultStagger, Promise pendente',
            },
            async () => {
                const tween = create(kind, { each: 3 });
                const { items } = subscribers(tween, 4);
                /** @type {number[]} */
                const completes = [];
                tween.onComplete(({ x }) => completes.push(x));
                /** @type {unknown[]} */
                const errors = [];
                const onError = (/** @type {unknown} */ error) =>
                    errors.push(error);
                process.on('unhandledRejection', onError);
                const promise = track(tween.goTo({ x: 100 }));
                await run(4000);
                process.off('unhandledRejection', onError);
                tween.destroy();
                assert.deepEqual(errors, []);
                assert.equal(promise.state, 'resolved');
                assert.deepEqual(
                    items.map(({ last }) => last),
                    [100, 100, 100, 100]
                );
                assert.deepEqual(completes, [100]);
            }
        );
    }
};
