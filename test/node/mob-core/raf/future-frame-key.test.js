/**
 * `useFrameIndex` e `useCache`: ogni voce ha una chiave che il contatore dei frame deve ancora raggiungere (INCOERENZE
 * 104 e 105, test/docs/INCOERENZE.md). Con una chiave nel passato, decimale o `NaN` la funzione non girava mai e il
 * loop restava acceso per sempre.
 *
 * Spec: src/js/mob/mob-core/events/raf-utils/doc/ARCHITETTURA.md §5.1, §6.1, I4, I5.
 */
import { advance, warmup, pendingFrames } from '../../../infra/fake-browser.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

const HZ = 60;
const { useCache } = MobCore;

/** @param {number} n */
const frames = async (n) => {
    for (let i = 0; i < n; i++) await advance(1000 / HZ, HZ);
};

/** Subscriber che annota il valore e il frame in cui arriva. */
const createSubscriber = () => {
    /** @type {[string, number][]} */
    const calls = [];
    const { id, unsubscribe } = useCache.add((obj) =>
        calls.push([obj.value, current])
    );
    return { id, unsubscribe, calls };
};

/** Frame corrente del test, scritto da `countFrames`. */
let current = 0;

/** @param {number} n */
const countFrames = async (n) => {
    for (current = 1; current <= n; current++) await frames(1);
};

/** Tiene acceso il loop per `n` frame. @param {number} n */
const keepLoopOn = (n) => {
    if (n > 0)
        MobCore.useFrame(() => MobCore.useNextTick(() => keepLoopOn(n - 1)));
};

const assertStopped = () => {
    assert.equal(useCache.getCacheCounter(), 0, 'cache vuota');
    assert.equal(pendingFrames(), 0, 'loop fermo');
};

/** @param {import('node:test').TestContext} t */
const captureWarnings = (t) => {
    /** @type {string[]} */
    const messages = [];
    t.mock.method(console, 'warn', (/** @type {string} */ message) =>
        messages.push(message)
    );
    return messages;
};

before(async () => {
    await warmup(HZ);
    // Supera la finestra iniziale in cui il loop gira comunque.
    MobCore.useFrame(() => {});
    await advance(2100, HZ);
});

test('useCache: update in pausa, la distanza parte dalla ripresa e non conta i frame già passati in pausa', async () => {
    const { id, unsubscribe, calls } = createSubscriber();
    keepLoopOn(30);
    await frames(2);
    useCache.freeze(id);
    await frames(10);
    useCache.update({ id, callbackObject: { value: 'a' }, frame: 3 });
    await frames(5);
    assert.deepEqual(calls, [], 'in pausa non consegna');
    useCache.unFreeze({ id });
    await countFrames(30);
    assert.deepEqual(calls, [['a', 4]]);
    assertStopped();
    unsubscribe();
});

test('useCache: update in pausa con il loop fermato e ripartito nel frattempo: consegnato, il loop si ferma', async () => {
    const { id, unsubscribe, calls } = createSubscriber();
    keepLoopOn(10);
    await frames(5);
    useCache.freeze(id);
    await frames(20);
    assert.equal(pendingFrames(), 0, 'il loop si è fermato durante la pausa');

    MobCore.useFrame(() => {});
    useCache.update({ id, callbackObject: { value: 'a' }, frame: 3 });
    await frames(1);
    useCache.unFreeze({ id });
    await countFrames(20);
    assert.deepEqual(calls, [['a', 4]]);
    assertStopped();
    unsubscribe();
});

for (const order of ['prima', 'dopo']) {
    test(`useCache: unFreeze dal callback di un subscriber registrato ${order}: tutto consegnato, distanze uguali`, async () => {
        const createResumer = () =>
            useCache.add(() => useCache.unFreeze({ id: frozen.id }));
        const early = order === 'prima' ? createResumer() : undefined;
        const frozen = createSubscriber();
        const resumer = early ?? createResumer();

        for (const [value, frame] of /** @type {[string, number][]} */ ([
            ['a', 0],
            ['b', 1],
            ['c', 3],
        ]))
            useCache.update({
                id: frozen.id,
                callbackObject: { value },
                frame,
            });
        useCache.freeze(frozen.id);

        // Il resumer gira al frame 6: il primo frame disponibile per la cache è il 7.
        useCache.update({ id: resumer.id, callbackObject: {}, frame: 5 });
        MobCore.useFrame(() => {});
        await countFrames(20);
        assert.deepEqual(frozen.calls, [
            ['a', 7],
            ['b', 8],
            ['c', 10],
        ]);
        assertStopped();
        frozen.unsubscribe();
        resumer.unsubscribe();
    });
}

for (const [value, expected] of [
    [1.4, 2],
    [1.5, 3],
    [-0.4, 1],
    [-3.7, 1],
]) {
    test(`useFrameIndex e useCache.update con ${value}: arrotondato, nessun warning, il loop si ferma`, async (t) => {
        const warnings = captureWarnings(t);
        const { id, unsubscribe, calls } = createSubscriber();
        /** @type {number[]} */
        const fired = [];
        MobCore.useFrameIndex(() => fired.push(current), value);
        useCache.update({ id, callbackObject: { value: 'a' }, frame: value });
        await countFrames(10);
        assert.deepEqual(fired, [expected]);
        assert.deepEqual(calls, [['a', expected]]);
        assert.deepEqual(warnings, []);
        assertStopped();
        unsubscribe();
    });
}

for (const value of [Number.NaN, Infinity]) {
    test(`useFrameIndex e useCache.update con ${value}: primo frame disponibile, un warning ciascuno`, async (t) => {
        const warnings = captureWarnings(t);
        const { id, unsubscribe, calls } = createSubscriber();
        /** @type {number[]} */
        const fired = [];
        MobCore.useFrameIndex(() => fired.push(current), value);
        useCache.update({ id, callbackObject: { value: 'a' }, frame: value });
        await countFrames(10);
        assert.deepEqual(fired, [1]);
        assert.deepEqual(calls, [['a', 1]]);
        assert.equal(warnings.length, 2);
        assert.ok(warnings.every((message) => message.includes(`${value}`)));
        assertStopped();
        unsubscribe();
    });
}

test('useFrameIndex con NaN dentro un useFrameIndex: frame dopo, non quello già eseguito', async (t) => {
    captureWarnings(t);
    /** @type {number[]} */
    const fired = [];
    MobCore.useFrameIndex(() => {
        MobCore.useFrameIndex(() => fired.push(current), Number.NaN);
    }, 1);
    await countFrames(10);
    assert.deepEqual(fired, [3]);
    assertStopped();
});
