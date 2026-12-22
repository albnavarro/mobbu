/**
 * Un errore in una funzione del loop non ferma il loop (INCOERENZA 100, test/docs/INCOERENZE.md).
 *
 * Prima il resto del giro andava perso e `isFrameRunning` restava `true`: nessun frame veniva più chiesto, per tutta la
 * pagina. Ora il giro interrotto riprende al `useNextLoop` successivo dal punto in cui si era fermato, con lo stesso
 * frame e lo stesso `time`. L'errore non è intercettato: resta un errore non gestito.
 *
 * Spec: src/js/mob/mob-core/events/raf-utils/doc/ARCHITETTURA.md §4.4.
 */
import { advance, warmup, pendingFrames } from '../../../infra/fake-browser.js';
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

const HZ = 60;

/** Errori non gestiti, da un rAF o da un `setTimeout`. @type {string[]} */
const errors = [];

/** Come nel browser: un errore in un rAF è segnalato alla pagina, non a chi fa avanzare i frame. */
const requestFrame = globalThis.requestAnimationFrame;
globalThis.requestAnimationFrame = (cb) =>
    requestFrame((time) => {
        try {
            cb(time);
        } catch (error) {
            errors.push(/** @type {Error} */ (error).message);
        }
    });

const previousListeners = process.listeners('uncaughtException');

/** Un frame, poi i timer: nel browser tra due rAF ne girano diversi, la ripresa dopo un errore ne usa uno. */
const frame = async () => {
    await advance(1000 / HZ, HZ);
    for (let i = 0; i < 10; i++)
        await new Promise((resolve) => setTimeout(resolve, 0));
};

/** @param {number} n */
const frames = async (n) => {
    for (let i = 0; i < n; i++) await frame();
};

/** @param {string} message */
const fail = (message) => () => {
    throw new Error(message);
};

const assertLoopAlive = async () => {
    let calls = 0;
    MobCore.useFrame(() => calls++);
    await frames(2);
    assert.equal(calls, 1, 'il loop riparte');
    assert.equal(pendingFrames(), 0, 'il loop si ferma a code vuote');
    assert.equal(MobCore.useCache.getCacheCounter(), 0);
};

before(async () => {
    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', (error) => errors.push(error.message));
    await warmup(HZ);
    // Supera la finestra iniziale in cui il loop gira comunque.
    MobCore.useFrame(() => {});
    await advance(2100, HZ);
});

beforeEach(() => {
    errors.length = 0;
});

after(() => {
    process.removeAllListeners('uncaughtException');
    for (const listener of previousListeners)
        process.on('uncaughtException', listener);
});

for (const deferred of [true, false]) {
    const label = `deferredNextTick ${deferred}`;

    test(`${label}: un errore in ogni coda, le altre funzioni girano nello stesso frame e nello stesso ordine`, async (t) => {
        MobCore.store.set('deferredNextTick', deferred);
        t.after(() => MobCore.store.set('deferredNextTick', true));

        /** @type {string[]} */
        const order = [];
        /** @type {Set<number>} */
        const times = new Set();
        const push =
            (/** @type {string} */ name) =>
            (/** @type {{ time: number }} */ { time }) => {
                order.push(name);
                times.add(time);
            };
        const bad = MobCore.useCache.add(fail('cache'));
        const good = MobCore.useCache.add(() => order.push('cache'));

        MobCore.useFrame(push('frame 1'));
        MobCore.useFrame(fail('frame'));
        MobCore.useFrame((data) => {
            push('frame 2')(data);
            MobCore.useNextTick(fail('tick'));
            MobCore.useNextTick(push('tick'));
            MobCore.useNextFrame(() => order.push('nextFrame'));
        });
        MobCore.useFrameIndex(fail('index'), 0);
        MobCore.useFrameIndex((data) => {
            push('index')(data);
            // Da qui va al frame dopo, anche se il frame corrente è stato ripreso.
            MobCore.useFrame(() => order.push('frame N + 1'));
        }, 0);
        for (const { id } of [bad, good])
            MobCore.useCache.update({ id, callbackObject: {}, frame: 0 });

        await frame();
        const expected = ['frame 1', 'frame 2', 'index', 'cache', 'tick'];
        assert.deepEqual(order, expected);
        assert.equal(times.size, 1, 'stesso time per tutto il giro');
        assert.deepEqual(errors, ['frame', 'index', 'cache', 'tick']);

        await frame();
        assert.deepEqual(order, [...expected, 'frame N + 1', 'nextFrame']);

        await frame();
        await assertLoopAlive();
        bad.unsubscribe();
        good.unsubscribe();
    });
}

for (const [name, add] of /** @type {const} */ ([
    ['useFrame', () => MobCore.useFrame(fail('boom'))],
    ['useFrameIndex', () => MobCore.useFrameIndex(fail('boom'), 1)],
    [
        'useNextTick',
        () => MobCore.useFrame(() => MobCore.useNextTick(fail('boom'))),
    ],
    [
        'useNextFrame',
        () => MobCore.useFrame(() => MobCore.useNextFrame(fail('boom'))),
    ],
])) {
    test(`${name}: unica funzione in coda che lancia, chiamata una volta, il loop riparte`, async () => {
        add();
        await frames(4);
        assert.deepEqual(errors, ['boom']);
        await assertLoopAlive();
    });
}

test('useCache: la funzione che lancia non viene richiamata e la sua entry esce dal contatore', async () => {
    let calls = 0;
    const { id, unsubscribe } = MobCore.useCache.add(() => {
        calls++;
        throw new Error('boom');
    });
    MobCore.useCache.update({ id, callbackObject: {}, frame: 0 });
    MobCore.useCache.update({ id, callbackObject: {}, frame: 2 });
    MobCore.useFrame(() => {});
    await frames(5);
    assert.equal(calls, 2, 'una volta per entry');
    assert.deepEqual(errors, ['boom', 'boom']);
    await assertLoopAlive();
    unsubscribe();
});

test('funzioni che lanciano a ogni frame: le altre animazioni non perdono frame', async () => {
    let isRunning = true;
    let count = 0;
    const loop = (/** @type {() => void} */ fn) =>
        MobCore.useFrame(() => {
            if (isRunning) MobCore.useNextTick(() => loop(fn));
            fn();
        });
    for (let i = 0; i < 3; i++) loop(fail('boom'));
    loop(() => count++);

    await frames(20);
    assert.equal(count, 20, 'una esecuzione per frame reale');
    assert.equal(errors.length, 60);

    isRunning = false;
    await frames(2);
    await assertLoopAlive();
});
