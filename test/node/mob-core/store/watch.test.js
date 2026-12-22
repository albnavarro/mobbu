/**
 * Reattività: watch (+ opzioni), emit, emitAsync.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Watch, §Emit, §Emit async), docs/data/mob-core/store.json.
 * Codice: store/index.js, store-watch.js, fire-queque.js, store-emit.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { storeMap } from '../../../../src/js/mob/mob-core/store/store-map.js';
import {
    captureConsole,
    emptySnapshot,
    mapSnapshot,
    nextLoop,
} from './helpers.js';

test('watch sincrono: (nuovo, vecchio, validation) dentro set', () => {
    const store = mobStore({ count: 0 });
    const calls = [];
    store.watch('count', (...args) => calls.push(args));
    store.set('count', 1);
    assert.deepEqual(calls, [[1, 0, true]]);
    store.destroy();
});

test('watch: la funzione restituita rimuove il watcher', () => {
    const store = mobStore({ count: 0 });
    let calls = 0;
    const unwatch = store.watch('count', () => calls++);
    store.set('count', 1);
    unwatch();
    store.set('count', 2);
    assert.equal(calls, 1);
    unwatch();
    store.destroy();
});

test('più watcher sulla stessa prop: tutti chiamati, in ordine di registrazione', () => {
    const store = mobStore({ count: 0 });
    const calls = [];
    store.watch('count', (value) => calls.push(['a', value]));
    store.watch('count', (value) => calls.push(['b', value]));
    store.set('count', 1);
    assert.deepEqual(calls, [
        ['a', 1],
        ['b', 1],
    ]);
    store.destroy();
});

test('watch su una prop inesistente: unsubscribe no-op, nessun errore', (t) => {
    captureConsole(t);
    const store = mobStore({ count: 0 });
    const unwatch = store.watch('missing', () => {});
    assert.equal(typeof unwatch, 'function');
    unwatch();
    store.destroy();
});

// INCOERENZA 2 (test/docs/INCOERENZE.md), corretta il 2026-12-09: vedi missing-prop.test.js.

test('watch con proxi: watch(() => proxi.prop, cb)', () => {
    const store = mobStore({ count: 0 });
    const proxi = store.getProxi();
    const calls = [];
    store.watch(
        () => proxi.count,
        (value) => calls.push(value)
    );
    proxi.count = 4;
    assert.deepEqual(calls, [4]);
    store.destroy();
});

test('wait: una sola chiamata al loop successivo, ultimo valore e primo vecchio valore', async () => {
    const store = mobStore({ count: 0 });
    const calls = [];
    store.watch('count', (value, oldValue) => calls.push([value, oldValue]), {
        wait: true,
    });
    store.set('count', 1);
    store.set('count', 2);
    store.set('count', 3);
    assert.deepEqual(calls, []);
    await nextLoop();
    assert.deepEqual(calls, [[3, 0]]);
    store.destroy();
});

test('wait: un nuovo ciclo dopo il loop riparte da capo', async () => {
    const store = mobStore({ count: 0 });
    const calls = [];
    store.watch('count', (value, oldValue) => calls.push([value, oldValue]), {
        wait: true,
    });
    store.set('count', 1);
    await nextLoop();
    store.set('count', 2);
    await nextLoop();
    assert.deepEqual(calls, [
        [1, 0],
        [2, 1],
    ]);
    store.destroy();
});

test('wait e sincrono sulla stessa prop convivono', async () => {
    const store = mobStore({ count: 0 });
    const calls = [];
    store.watch('count', (value) => calls.push(['sync', value]));
    store.watch('count', (value) => calls.push(['wait', value]), {
        wait: true,
    });
    store.set('count', 1);
    store.set('count', 2);
    await nextLoop();
    assert.deepEqual(calls, [
        ['sync', 1],
        ['sync', 2],
        ['wait', 2],
    ]);
    store.destroy();
});

test('wait: unsubscribe prima del loop → il callback in coda viene comunque eseguito', async () => {
    const store = mobStore({ count: 0 });
    let calls = 0;
    const unwatch = store.watch('count', () => calls++, { wait: true });
    store.set('count', 1);
    unwatch();
    await nextLoop();
    assert.equal(calls, 1);
    store.destroy();
});

// INCOERENZA 84 (test/docs/INCOERENZE.md): un watcher wait riceve sempre l'ultimo valore.

test('wait: un set della stessa prop dentro un callback wait arriva a tutti i watcher wait al loop dopo', async () => {
    const store = mobStore({ count: 0 });
    const first = [];
    const second = [];
    store.watch(
        'count',
        (value, oldValue) => {
            first.push([value, oldValue]);
            if (value > 3) store.set('count', 3);
        },
        { wait: true }
    );
    store.watch('count', (value, oldValue) => second.push([value, oldValue]), {
        wait: true,
    });
    store.set('count', 5);
    await nextLoop();
    assert.deepEqual(second, [[5, 0]]);
    await nextLoop(2);
    const expected = [
        [5, 0],
        [3, 5],
    ];
    assert.deepEqual(first, expected);
    assert.deepEqual(second, expected);
    store.destroy();
});

test('wait: un emit della stessa prop dentro un callback wait prenota un nuovo giro', async () => {
    const store = mobStore({ count: 0 });
    let calls = 0;
    store.watch(
        'count',
        () => {
            calls++;
            if (calls === 1) store.emit('count');
        },
        { wait: true }
    );
    store.set('count', 1);
    await nextLoop(3);
    assert.equal(calls, 2);
    store.destroy();
});

for (const syncFirst of [true, false]) {
    test(`wait: set della stessa prop in un watcher sincrono registrato ${syncFirst ? 'prima' : 'dopo'}, il wait riceve l'ultimo valore e il primo vecchio`, async () => {
        const store = mobStore({ count: 0 });
        const calls = [];
        const addSync = () =>
            store.watch('count', (value) => {
                if (value > 3) store.set('count', 3);
            });
        const addWait = () =>
            store.watch(
                'count',
                (value, oldValue) => calls.push([value, oldValue]),
                { wait: true }
            );
        for (const add of syncFirst ? [addSync, addWait] : [addWait, addSync])
            add();

        store.set('count', 5);
        await nextLoop(2);
        assert.equal(store.getProp('count'), 3);
        assert.deepEqual(calls, [[3, 0]]);
        store.destroy();
    });
}

test('wait: destroy in un watcher sincrono registrato prima, il callback wait non viene eseguito', async () => {
    const store = mobStore({ count: 0 });
    let calls = 0;
    store.watch('count', () => store.destroy());
    store.watch('count', () => calls++, { wait: true });
    store.set('count', 1);
    await nextLoop(2);
    assert.equal(calls, 0);
});

test('immediate: nessuna chiamata sincrona, al loop successivo valore corrente come (nuovo, vecchio)', async () => {
    const store = mobStore({ count: 7 });
    const calls = [];
    store.watch('count', (value, oldValue) => calls.push([value, oldValue]), {
        immediate: true,
    });
    assert.deepEqual(calls, []);
    await nextLoop();
    assert.deepEqual(calls, [[7, 7]]);
    store.destroy();
});

test('immediate: passa da emit, quindi scattano anche gli altri watcher della prop', async () => {
    const store = mobStore({ count: 7 });
    const calls = [];
    store.watch('count', () => calls.push('other'));
    store.watch('count', () => calls.push('immediate'), { immediate: true });
    await nextLoop();
    assert.deepEqual(calls, ['other', 'immediate']);
    store.destroy();
});

test('emit: tutti i watcher, sincrono, con (valore, valore, validation)', () => {
    const store = mobStore({ count: 2 });
    const calls = [];
    store.watch('count', (...args) => calls.push(args));
    store.emit('count');
    assert.deepEqual(calls, [[2, 2, true]]);
    store.destroy();
});

test('emit via proxi: emit(() => proxi.prop)', () => {
    const store = mobStore({ count: 2 });
    const proxi = store.getProxi();
    let calls = 0;
    store.watch('count', () => calls++);
    store.emit(() => proxi.count);
    assert.equal(calls, 1);
    store.destroy();
});

test('emit di una prop inesistente: warning', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0 });
    store.emit('missing');
    assert.ok(warnings.some((w) => w.includes('store.missing not exist')));
    store.destroy();
});

test('emit con watcher wait: chiamata al loop successivo', async () => {
    const store = mobStore({ count: 2 });
    let calls = 0;
    store.watch('count', () => calls++, { wait: true });
    store.emit('count');
    assert.equal(calls, 0);
    await nextLoop();
    assert.equal(calls, 1);
    store.destroy();
});

test('emitAsync attende i watcher async in sequenza e risolve { success: true }', async () => {
    const store = mobStore({ prop: { __value: '', __type: 'any' } });
    const order = [];
    store.watch('prop', async (value) => {
        await nextLoop();
        order.push(`a:${value}`);
    });
    store.watch('prop', async (value) => {
        order.push(`b:${value}`);
    });
    store.set('prop', 'test', { emit: false });
    const result = await store.emitAsync('prop');
    assert.deepEqual(result, { success: true });
    assert.deepEqual(order, ['a:test', 'b:test']);
    store.destroy();
});

test('emitAsync ignora i watcher con wait', async () => {
    const store = mobStore({ count: 0 });
    let calls = 0;
    store.watch('count', () => calls++, { wait: true });
    await store.emitAsync('count');
    await nextLoop();
    assert.equal(calls, 0);
    store.destroy();
});

test('emitAsync via proxi e su prop inesistente', async (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0 });
    const proxi = store.getProxi();
    assert.deepEqual(await store.emitAsync(() => proxi.count), {
        success: true,
    });
    assert.deepEqual(await store.emitAsync('missing'), { success: false });
    assert.ok(warnings.length > 0);
    store.destroy();
});

test('emitAsync: un errore in un watcher rifiuta la Promise', async () => {
    const store = mobStore({ count: 0 });
    store.watch('count', async () => {
        throw new Error('boom');
    });
    await assert.rejects(store.emitAsync('count'), /boom/);
    store.destroy();
});

// Stato della mappa globale (storeMap): watcherByProp / watcherMetadata dopo watch e unwatch.

test('mappa: ogni watch aggiunge una voce in watcherByProp e in watcherMetadata', () => {
    const store = mobStore({ a: 0, b: 0 });
    assert.deepEqual(mapSnapshot(store), emptySnapshot());
    store.watch('a', () => {});
    store.watch('a', () => {}, { wait: true });
    store.watch('b', () => {});
    assert.deepEqual(
        mapSnapshot(store),
        emptySnapshot({ watchers: { a: 2, b: 1 }, metadata: 3 })
    );
    store.destroy();
});

test('mappa: unwatch rimuove solo il proprio watcher, la prop sparisce quando resta a 0', () => {
    const store = mobStore({ a: 0, b: 0 });
    const unwatchA1 = store.watch('a', () => {});
    const unwatchA2 = store.watch('a', () => {});
    const unwatchB = store.watch('b', () => {}, { wait: true });

    unwatchA1();
    assert.deepEqual(
        mapSnapshot(store),
        emptySnapshot({ watchers: { a: 1, b: 1 }, metadata: 2 })
    );

    unwatchA2();
    assert.deepEqual(
        mapSnapshot(store),
        emptySnapshot({ watchers: { b: 1 }, metadata: 1 })
    );

    unwatchB();
    assert.deepEqual(mapSnapshot(store), emptySnapshot());
    store.destroy();
});

test('mappa: unwatch chiamato due volte non tocca gli altri watcher', () => {
    const store = mobStore({ a: 0 });
    const unwatch = store.watch('a', () => {});
    store.watch('a', () => {});
    unwatch();
    unwatch();
    assert.deepEqual(
        mapSnapshot(store),
        emptySnapshot({ watchers: { a: 1 }, metadata: 1 })
    );
    store.destroy();
});

test('mappa: unwatch in ordine inverso alla registrazione', () => {
    const store = mobStore({ a: 0 });
    const unwatchers = Array.from({ length: 5 }, () =>
        store.watch('a', () => {})
    );
    for (const [index, unwatch] of [...unwatchers].reverse().entries()) {
        unwatch();
        const left = 4 - index;
        assert.deepEqual(
            mapSnapshot(store),
            emptySnapshot(
                left > 0 ? { watchers: { a: left }, metadata: left } : {}
            )
        );
    }
    store.destroy();
});

test('mappa: watch via proxi registra e rimuove come watch per nome', () => {
    const store = mobStore({ a: 0 });
    const proxi = store.getProxi();
    const unwatch = store.watch(
        () => proxi.a,
        () => {}
    );
    assert.deepEqual(
        mapSnapshot(store),
        emptySnapshot({ watchers: { a: 1 }, metadata: 1 })
    );
    unwatch();
    assert.deepEqual(mapSnapshot(store), emptySnapshot());
    store.destroy();
});

/**
 * INCOERENZA 96 (test/docs/INCOERENZE.md): l'emit di `immediate` parte solo se il watcher è registrato.
 */
test('immediate su una prop inesistente: un solo warning, nessun emit al loop successivo', async (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ a: 0 });
    let calls = 0;
    const unwatch = store.watch('missing', () => calls++, { immediate: true });
    await nextLoop();

    assert.equal(warnings.length, 1);
    assert.equal(calls, 0);
    assert.equal(typeof unwatch, 'function');
    unwatch();
    store.destroy();
});

test('immediate su una prop di uno store collegato: il callback riceve il valore corrente', async (t) => {
    const warnings = captureConsole(t);
    const child = mobStore({ c: 3 });
    const parent = mobStore({ p: 0 });
    parent.bindStore(child);
    /** @type {number[]} */
    const calls = [];
    parent.watch('c', (value) => calls.push(value), { immediate: true });
    await nextLoop();

    assert.deepEqual(calls, [3]);
    assert.equal(warnings.length, 0);
    parent.destroy();
    child.destroy();
});

test('mappa: watch immediate registra un watcher normale, unwatch lo rimuove', async () => {
    const store = mobStore({ a: 0 });
    const unwatch = store.watch('a', () => {}, { immediate: true });
    await nextLoop();
    assert.deepEqual(
        mapSnapshot(store),
        emptySnapshot({ watchers: { a: 1 }, metadata: 1 })
    );
    unwatch();
    assert.deepEqual(mapSnapshot(store), emptySnapshot());
    store.destroy();
});

test('mappa: watch su prop inesistente non registra nulla', (t) => {
    captureConsole(t);
    const store = mobStore({ a: 0 });
    store.watch('missing', () => {});
    assert.deepEqual(mapSnapshot(store), emptySnapshot());
    store.destroy();
});

test('mappa: unwatch durante la notifica non salta né duplica gli altri watcher', () => {
    const store = mobStore({ a: 0 });
    const calls = [];
    const unwatchFirst = store.watch('a', () => {
        calls.push('first');
        unwatchFirst();
    });
    store.watch('a', () => calls.push('second'));
    store.set('a', 1);
    store.set('a', 2);
    assert.deepEqual(calls, ['first', 'second', 'second']);
    assert.deepEqual(
        mapSnapshot(store),
        emptySnapshot({ watchers: { a: 1 }, metadata: 1 })
    );
    store.destroy();
});

test('mappa: destroy con watcher attivi rimuove lo store, unwatch successivi e watch dopo destroy non lo ricreano', () => {
    const initialSize = storeMap.size;
    const store = mobStore({ a: 0 });
    const unwatch = store.watch('a', () => {});
    store.watch('a', () => {}, { wait: true });
    store.destroy();
    assert.equal(mapSnapshot(store), undefined);
    unwatch();
    store.watch('a', () => {})();
    assert.equal(mapSnapshot(store), undefined);
    assert.equal(storeMap.size, initialSize);
});

// INCOERENZA 87 (test/docs/INCOERENZE.md): `oldValue` di un watcher wait è il valore prima del primo set del loop.
for (const initial of [null, undefined, 0, '', false]) {
    test(`wait: valore iniziale ${JSON.stringify(initial)}, più set nello stesso loop → oldValue iniziale`, async () => {
        const store = mobStore({ p: { __value: initial, __type: 'any' } });
        /** @type {any[]} */
        const first = [];
        /** @type {any[]} */
        const second = [];
        store.watch('p', (value, old) => first.push([value, old]), {
            wait: true,
        });
        store.watch('p', (value, old) => second.push([value, old]), {
            wait: true,
        });
        store.set('p', 1);
        store.set('p', 2);
        store.set('p', 3);
        await nextLoop();
        assert.deepEqual(first, [[3, initial]]);
        assert.deepEqual(second, [[3, initial]]);

        store.set('p', null);
        await nextLoop();
        store.set('p', 4);
        store.set('p', 5);
        await nextLoop();
        assert.deepEqual(first.slice(1), [
            [null, 3],
            [5, null],
        ]);
        store.destroy();
    });
}

/**
 * Registrare un watcher da dentro un altro watcher non è un uso previsto (ARCHITETTURA §5.1, V1; nota alla voce 84 di
 * test/docs/INCOERENZE.md). Il test fissa il comportamento attuale, non una garanzia.
 */
test('watcher aggiunti da un watcher sincrono durante il giro: il sincrono è chiamato subito, il wait dal cambio successivo', async () => {
    const store = mobStore({ a: 0 });
    /** @type {string[]} */
    const calls = [];
    let added = false;
    store.watch('a', () => {
        if (added) return;
        added = true;
        store.watch('a', (value) => calls.push(`sync:${value}`));
        store.watch('a', (value) => calls.push(`wait:${value}`), {
            wait: true,
        });
    });

    store.set('a', 1);
    await nextLoop();
    assert.deepEqual(calls, ['sync:1']);

    store.set('a', 2);
    await nextLoop();
    assert.deepEqual(calls, ['sync:1', 'sync:2', 'wait:2']);
    store.destroy();
});
