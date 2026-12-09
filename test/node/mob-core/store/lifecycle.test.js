/**
 * Ciclo di vita e memoria: destroy, storeMap, getId, errori nei callback, debug.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Destroy, §getId, "architectural note"),
 * docs/data/mob-core/store.json. Codice: store/destroy.js, store-map.js, fire-queque.js, store-debug.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { storeMap } from '../../../../src/js/mob/mob-core/store/store-map.js';
import { captureConsole, nextLoop } from './helpers.js';

test('destroy: nessun watcher, nessun computed, storeMap torna alla dimensione iniziale', async () => {
    const initialSize = storeMap.size;
    const store = mobStore({ count: 0, double: 0 });
    let watchCalls = 0;
    let computedRuns = 0;
    store.watch('count', () => watchCalls++);
    store.computed(
        'double',
        ({ count }) => {
            computedRuns++;
            return count * 2;
        },
        ['count']
    );
    await nextLoop();
    assert.equal(storeMap.size, initialSize + 1);

    computedRuns = 0;
    store.destroy();
    store.set('count', 1);
    await nextLoop();

    assert.equal(watchCalls, 0);
    assert.equal(computedRuns, 0);
    assert.equal(storeMap.size, initialSize);
});

test('destroy con un watch wait in coda: il callback non viene eseguito', async () => {
    const store = mobStore({ count: 0 });
    let calls = 0;
    store.watch('count', () => calls++, { wait: true });
    store.set('count', 1);
    store.destroy();
    await nextLoop();
    assert.equal(calls, 0);
});

test('destroy con un computed in coda: nessun errore al loop successivo', async () => {
    const store = mobStore({ count: 0, double: 0 });
    store.computed('double', ({ count }) => count * 2, ['count']);
    store.set('count', 1);
    store.destroy();
    await nextLoop();
});

test('dopo destroy i metodi non lanciano e restituiscono valori vuoti', async () => {
    const store = mobStore({ count: 0 });
    store.destroy();
    assert.deepEqual(store.get(), {});
    assert.equal(store.getProp('count'), undefined);
    assert.deepEqual(store.getProxi(), {});
    assert.equal(typeof store.watch('count', () => {}), 'function');
    store.set('count', 1);
    store.update('count', (v) => v);
    store.quickSetProp('count', 1);
    store.emit('count');
    assert.equal(await store.emitAsync('count'), '');
    store.destroy();
});

test('un proxi ottenuto prima del destroy non legge più nulla', () => {
    const store = mobStore({ count: 3 });
    const proxi = store.getProxi();
    store.destroy();
    assert.equal(proxi.count, undefined);
    assert.equal('count' in proxi, false);
});

test('getId univoco tra istanze', () => {
    const stores = Array.from({ length: 50 }, () => mobStore({}));
    const ids = new Set(stores.map((store) => store.getId()));
    assert.equal(ids.size, 50);
    for (const store of stores) store.destroy();
});

test('un errore in un watcher propaga dal set (nessun try/catch, per scelta)', () => {
    const store = mobStore({ count: 0 });
    store.watch('count', () => {
        throw new Error('boom');
    });
    assert.throws(() => store.set('count', 1), /boom/);
    assert.equal(store.getProp('count'), 1, 'il valore è già stato scritto');
    store.destroy();
});

test('un errore in __validate o __transform propaga dal set', () => {
    const store = mobStore({
        a: {
            __value: 0,
            __validate: (v) =>
                v > 0
                    ? (() => {
                          throw new Error('validate');
                      })()
                    : true,
        },
        b: {
            __value: 0,
            __transform: (v) =>
                v > 0
                    ? (() => {
                          throw new Error('transform');
                      })()
                    : v,
        },
    });
    assert.throws(() => store.set('a', 1), /validate/);
    assert.throws(() => store.set('b', 1), /transform/);
    store.destroy();
});

test('debug, debugStore, debugValidate: scrivono in console, non lanciano, non mutano lo stato', (t) => {
    const logs = captureConsole(t, 'log');
    const store = mobStore({ count: 1, position: { x: 0 } });
    store.watch('count', () => {});
    const before = JSON.stringify(store.get());

    store.debug();
    store.debugStore();
    store.debugValidate();

    assert.equal(logs.length, 3);
    assert.deepEqual(JSON.parse(logs[1]), { count: 1, position: { x: 0 } });
    assert.equal(JSON.stringify(store.get()), before);
    store.destroy();
});
