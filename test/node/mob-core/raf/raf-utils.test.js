/**
 * Raf-utils di MobCore con il clock finto: `useFrame`, `useNextTick`, `useNextFrame`, `useFrameIndex`, `useCache`,
 * stop del loop, `deferredNextTick`.
 *
 * Il loop (`handle-frame.js`) resta acceso per i primi 2000ms del suo tempo (`firstRunDuration`, tempo che conta solo i
 * frame eseguiti) e poi si ferma quando non ci sono callback, frame index o cache in coda. Lo stato è del processo: i
 * test sono in sequenza e ognuno lascia la coda vuota.
 *
 * Spec: docs/data/mob-core/events.json, JSDoc di src/js/mob/mob-core/modules.js (useFrame…useFrameIndex, useCache).
 */
import { advance, warmup, pendingFrames } from '../../../infra/fake-browser.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

const HZ = 60;
const frame = () => advance(1000 / HZ, HZ);

/** @param {number} n */
const frames = async (n) => {
    for (let i = 0; i < n; i++) await frame();
};

before(async () => {
    await warmup(HZ);
    // Supera la finestra iniziale in cui il loop gira comunque.
    MobCore.useFrame(() => {});
    await advance(2100, HZ);
});

test('dopo la finestra iniziale, con la coda vuota il loop si ferma', async () => {
    assert.equal(pendingFrames(), 0);
});

test('useFrame: il callback gira al frame successivo con { time, fps }', async () => {
    /** @type {{ time: number; fps: number }[]} */
    const calls = [];
    MobCore.useFrame((data) => calls.push(data));
    assert.equal(calls.length, 0);
    assert.equal(pendingFrames(), 1);

    await frame();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].fps, 60);
    assert.equal(typeof calls[0].time, 'number');

    await frame();
    assert.equal(calls.length, 1, 'una sola esecuzione');
    assert.equal(pendingFrames(), 0, 'loop fermo');
});

test('useFrame: più callback nell’ordine di registrazione, anche quelli aggiunti durante il frame', async () => {
    /** @type {string[]} */
    const order = [];
    MobCore.useFrame(() => {
        order.push('a');
        MobCore.useFrame(() => order.push('c (aggiunto durante il frame)'));
    });
    MobCore.useFrame(() => order.push('b'));
    await frame();
    assert.deepEqual(order, ['a', 'b', 'c (aggiunto durante il frame)']);
    await frame();
});

test('time avanza della durata dei frame tra un frame e l’altro', async () => {
    /** @type {number[]} */
    const times = [];
    const loop = () =>
        MobCore.useNextFrame(({ time }) => {
            times.push(time);
            if (times.length < 4) loop();
        });
    MobCore.useFrame(() => loop());
    await frames(6);
    assert.equal(times.length, 4);
    for (let i = 1; i < times.length; i++) {
        assert.ok(
            Math.abs(times[i] - times[i - 1] - 1000 / HZ) <= 1,
            `${times}`
        );
    }
});

test('useNextTick: dopo i callback del frame; con deferredNextTick (default) dopo i microtask', async () => {
    assert.equal(MobCore.store.getProp('deferredNextTick'), true);
    /** @type {string[]} */
    const order = [];
    MobCore.useFrame(() => {
        order.push('frame');
        queueMicrotask(() => order.push('microtask'));
        MobCore.useNextTick(() => order.push('nextTick'));
    });
    await frame();
    assert.deepEqual(order, ['frame', 'microtask', 'nextTick']);
    await frame();
});

test('useNextTick con deferredNextTick false: subito dopo il frame, prima dei microtask', async (t) => {
    t.after(() => MobCore.store.set('deferredNextTick', true));
    MobCore.store.set('deferredNextTick', false);
    /** @type {string[]} */
    const order = [];
    MobCore.useFrame(() => {
        order.push('frame');
        queueMicrotask(() => order.push('microtask'));
        MobCore.useNextTick(() => order.push('nextTick'));
    });
    await frame();
    assert.deepEqual(order, ['frame', 'nextTick', 'microtask']);
    await frame();
});

test('useNextTick riceve { time, fps } del frame appena eseguito', async () => {
    /** @type {any[]} */
    const data = [];
    MobCore.useFrame((frameData) => {
        data.push(frameData);
        MobCore.useNextTick((tickData) => data.push(tickData));
    });
    await frame();
    assert.deepEqual(data[1], data[0]);
    await frame();
});

test('useNextFrame: gira al frame successivo, non in quello corrente', async () => {
    /** @type {string[]} */
    const order = [];
    MobCore.useFrame(() => {
        order.push('frame 1');
        MobCore.useNextFrame(() => order.push('nextFrame'));
    });
    await frame();
    assert.deepEqual(order, ['frame 1']);
    await frame();
    assert.deepEqual(order, ['frame 1', 'nextFrame']);
    await frame();
    assert.equal(pendingFrames(), 0);
});

test('loop con useNextFrame: una chiamata per frame, si ferma quando smette di riaccodarsi', async () => {
    let count = 0;
    const loop = () =>
        MobCore.useNextFrame(() => {
            count++;
            if (count < 10) loop();
        });
    MobCore.useFrame(() => loop());
    await frames(5);
    assert.equal(count, 4);
    await frames(10);
    assert.equal(count, 10);
    assert.equal(pendingFrames(), 0);
});

test('useFrameIndex(cb, n): gira all’(n+1)-esimo frame da adesso', async () => {
    /** @type {[number, number][]} */
    const fired = [];
    let current = 0;
    for (const index of [0, 1, 3, 10]) {
        MobCore.useFrameIndex(() => fired.push([index, current]), index);
    }
    assert.equal(pendingFrames(), 1, 'useFrameIndex avvia il loop');
    for (current = 1; current <= 12; current++) await frame();
    assert.deepEqual(fired, [
        [0, 1],
        [1, 2],
        [3, 4],
        [10, 11],
    ]);
    assert.equal(pendingFrames(), 0);
});

test('useFrameIndex con indice negativo: trattato come 0', async () => {
    let fired = 0;
    MobCore.useFrameIndex(() => fired++, -5);
    await frame();
    assert.equal(fired, 1);
    await frame();
});

test('useFrameIndex registrato da un callback di useFrameIndex: almeno un frame dopo', async () => {
    /** @type {number[]} */
    const fired = [];
    let current = 0;
    MobCore.useFrameIndex(() => {
        fired.push(current);
        MobCore.useFrameIndex(() => fired.push(current), 0);
    }, 0);
    for (current = 1; current <= 3; current++) await frame();
    assert.deepEqual(fired, [1, 2]);
});

test('useCache: update consegna il valore al frame indicato', async () => {
    /** @type {[string, number][]} */
    const calls = [];
    let current = 0;
    const { id, unsubscribe } = MobCore.useCache.add((obj) =>
        calls.push([obj.value, current])
    );
    MobCore.useCache.update({ id, callbackObject: { value: 'a' }, frame: 2 });
    MobCore.useCache.update({ id, callbackObject: { value: 'b' }, frame: 0 });
    // Stesso frame già occupato: vince l’ultimo valore, il contatore non cambia (INCOERENZA 106).
    MobCore.useCache.update({ id, callbackObject: { value: 'x' }, frame: 2 });
    assert.equal(MobCore.useCache.getCacheCounter(), 2);

    MobCore.useFrame(() => {});
    for (current = 1; current <= 4; current++) await frame();
    assert.deepEqual(calls, [
        ['b', 1],
        ['x', 3],
    ]);
    assert.equal(MobCore.useCache.getCacheCounter(), 0);
    assert.equal(pendingFrames(), 0);
    unsubscribe();
});

test('useCache: fireObject chiama subito, freeze lo blocca', () => {
    /** @type {string[]} */
    const calls = [];
    const { id, unsubscribe } = MobCore.useCache.add((obj) =>
        calls.push(obj.value)
    );
    MobCore.useCache.fireObject({ id, obj: { value: 'now' } });
    assert.deepEqual(calls, ['now']);

    MobCore.useCache.freeze(id);
    MobCore.useCache.fireObject({ id, obj: { value: 'frozen' } });
    assert.deepEqual(calls, ['now']);
    MobCore.useCache.unFreeze({ id });
    MobCore.useCache.fireObject({ id, obj: { value: 'again' } });
    assert.deepEqual(calls, ['now', 'again']);
    unsubscribe();
});

test('useCache: freeze sospende le consegne e tiene vivo il loop; unFreeze le sposta in avanti', async () => {
    /** @type {[string, number][]} */
    const calls = [];
    let current = 0;
    const { id, unsubscribe } = MobCore.useCache.add((obj) =>
        calls.push([obj.value, current])
    );
    MobCore.useCache.update({ id, callbackObject: { value: 'c' }, frame: 2 });
    MobCore.useCache.freeze(id);

    MobCore.useFrame(() => {});
    for (current = 1; current <= 5; current++) await frame();
    assert.deepEqual(calls, []);
    assert.equal(
        pendingFrames(),
        1,
        'il loop gira finché la cache non è vuota'
    );

    MobCore.useCache.unFreeze({ id });
    for (current = 1; current <= 4; current++) await frame();
    // Mancavano 2 frame al momento del freeze: arriva dopo 3 frame dallo sblocco.
    assert.deepEqual(calls, [['c', 3]]);
    unsubscribe();
    await frame();
    assert.equal(pendingFrames(), 0);
});

test('useCache: clean e unsubscribe svuotano le consegne pendenti', async () => {
    let calls = 0;
    const { id, unsubscribe } = MobCore.useCache.add(() => calls++);
    MobCore.useCache.update({ id, callbackObject: {}, frame: 1 });
    MobCore.useCache.update({ id, callbackObject: {}, frame: 2 });
    MobCore.useCache.clean(id);
    assert.equal(MobCore.useCache.getCacheCounter(), 0);

    MobCore.useCache.update({ id, callbackObject: {}, frame: 1 });
    unsubscribe();
    assert.equal(MobCore.useCache.getCacheCounter(), 0);
    // Dopo unsubscribe update è ignorato.
    MobCore.useCache.update({ id, callbackObject: {}, frame: 1 });
    assert.equal(MobCore.useCache.getCacheCounter(), 0);

    MobCore.useFrame(() => {});
    await frames(4);
    assert.equal(calls, 0);
    assert.equal(pendingFrames(), 0);
});

test('useCache: remove toglie il subscriber e le consegne pendenti, il loop si ferma', async () => {
    let calls = 0;
    const { id } = MobCore.useCache.add(() => calls++);
    MobCore.useCache.update({ id, callbackObject: {}, frame: 3 });
    MobCore.useCache.update({ id, callbackObject: {}, frame: 5 });
    assert.equal(MobCore.useCache.getCacheCounter(), 2);
    MobCore.useCache.remove(id);
    assert.equal(MobCore.useCache.getCacheCounter(), 0);
    // Dopo remove update è ignorato.
    MobCore.useCache.update({ id, callbackObject: {}, frame: 1 });
    assert.equal(MobCore.useCache.getCacheCounter(), 0);

    MobCore.useFrame(() => {});
    await frames(6);
    assert.equal(calls, 0);
    assert.equal(pendingFrames(), 0);
});

test('useCache: update({ frame: 0 }) da un callback della cache va al frame successivo; il loop si ferma', async () => {
    // Durante handleCache.fire(N) il frame N è già eseguito: una entry su N non verrebbe mai consegnata, il contatore
    // resterebbe a 1 e il loop non si fermerebbe (segnalibro `firedFrame` in handle-cache.js).
    /** @type {[string, number][]} */
    const calls = [];
    let current = 0;
    let requeue = true;
    const { id, unsubscribe } = MobCore.useCache.add((obj) => {
        calls.push([obj.value, current]);
        if (!requeue) return;
        requeue = false;
        MobCore.useCache.update({
            id,
            callbackObject: { value: 'b' },
            frame: 0,
        });
    });
    MobCore.useCache.update({ id, callbackObject: { value: 'a' }, frame: 1 });

    MobCore.useFrame(() => {});
    for (current = 1; current <= 5; current++) await frame();
    assert.deepEqual(calls, [
        ['a', 2],
        ['b', 3],
    ]);
    assert.equal(MobCore.useCache.getCacheCounter(), 0);
    assert.equal(pendingFrames(), 0);
    unsubscribe();
});

for (const method of /** @type {const} */ ([
    'clean',
    'remove',
    'unsubscribe',
])) {
    test(`useCache: ${method} dal proprio callback, il contatore resta 0 e le consegne successive arrivano`, async () => {
        // INCOERENZA 101: la entry in esecuzione era scalata due volte, contatore a -1 e loop fermo in anticipo.
        const own = MobCore.useCache.add(() => {
            if (method === 'unsubscribe') own.unsubscribe();
            else MobCore.useCache[method](own.id);
        });
        for (const frame of [0, 3])
            MobCore.useCache.update({
                id: own.id,
                callbackObject: {},
                frame,
            });
        MobCore.useFrame(() => {});
        await frames(3);
        assert.equal(MobCore.useCache.getCacheCounter(), 0);

        let calls = 0;
        const other = MobCore.useCache.add(() => calls++);
        MobCore.useCache.update({
            id: other.id,
            callbackObject: {},
            frame: 4,
        });
        MobCore.useFrame(() => {});
        await frames(6);
        assert.equal(calls, 1);
        assert.equal(MobCore.useCache.getCacheCounter(), 0);
        assert.equal(pendingFrames(), 0);
        own.unsubscribe();
        other.unsubscribe();
    });
}

test('useCache: unFreeze dopo che il frame della entry è passato durante il freeze: consegnata, il loop si ferma', async () => {
    // L'opzione `update: false` (entry lasciate al frame originale, mai più raggiunto: loop acceso per sempre) è stata
    // tolta; lo spostamento è sempre attivo.
    /** @type {[string, number][]} */
    const calls = [];
    let current = 0;
    const { id, unsubscribe } = MobCore.useCache.add((obj) =>
        calls.push([obj.value, current])
    );
    MobCore.useCache.update({ id, callbackObject: { value: 'c' }, frame: 1 });
    MobCore.useCache.freeze(id);
    MobCore.useFrame(() => {});
    await frames(5);
    MobCore.useCache.unFreeze({ id });
    for (current = 1; current <= 4; current++) await frame();
    assert.deepEqual(calls, [['c', 2]]);
    assert.equal(MobCore.useCache.getCacheCounter(), 0);
    assert.equal(pendingFrames(), 0);
    unsubscribe();
});

test('useFps dopo la misura risolve subito con instantFps', async () => {
    assert.deepEqual(await MobCore.useFps(), { averageFPS: 60 });
});
