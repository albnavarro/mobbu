/**
 * Prop congelate: `freezeProp`/`unFreezeProp` dello store. Meccanismo usato da MobJs (`freezeProp` del componente,
 * render di repeat/invalidate) perché il freeze valga anche per le scritture via proxi.
 *
 * INCOERENZA 13 (test/docs/INCOERENZE.md), corretta il 2026-12-10.
 * Codice: store/frozen-prop.js, store-set.js (`storeSetEntryPoint`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { captureConsole, nextLoop } from './helpers.js';

test('prop congelata: set, update e proxi saltati in silenzio, nessun watch', async (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0, other: 0 });
    const proxi = store.getProxi();
    const calls = [];
    store.watch('count', (value) => calls.push(value));

    store.freezeProp('count');
    store.set('count', 1);
    store.update('count', (value) => value + 10);
    proxi.count = 2; // nessun TypeError: la trap set restituisce true
    store.set('other', 5);
    await nextLoop();

    assert.equal(store.getProp('count'), 0);
    assert.equal(store.getProp('other'), 5, 'le altre prop restano scrivibili');
    assert.deepEqual(calls, []);
    assert.equal(warnings.length, 0);
    store.destroy();
});

test('update su prop congelata: la funzione non viene chiamata', () => {
    const store = mobStore({ count: 0 });
    let called = false;
    store.freezeProp('count');
    store.update('count', (value) => {
        called = true;
        return value + 1;
    });
    assert.equal(called, false);
    store.destroy();
});

test('unFreezeProp riabilita le scritture; freeze ripetuto non richiede più unFreeze', () => {
    const store = mobStore({ count: 0 });
    store.freezeProp('count');
    store.freezeProp('count');
    store.unFreezeProp('count');
    store.getProxi().count = 3;
    assert.equal(store.getProp('count'), 3);
    store.destroy();
});

test('getFrozenProps: elenco aggiornato da freeze/unFreeze, restituisce una copia', () => {
    const store = mobStore({ count: 0, other: 0 });
    assert.deepEqual(store.getFrozenProps(), []);

    store.freezeProp('count');
    store.freezeProp('other');
    store.freezeProp('count');
    assert.deepEqual(store.getFrozenProps(), ['count', 'other']);

    const list = store.getFrozenProps();
    list.length = 0;
    assert.deepEqual(store.getFrozenProps(), ['count', 'other']);

    store.unFreezeProp('count');
    assert.deepEqual(store.getFrozenProps(), ['other']);

    store.destroy();
    assert.deepEqual(
        store.getFrozenProps(),
        [],
        'store distrutto: lista vuota'
    );
});

test('emit su prop congelata: i watcher scattano (il freeze blocca solo le scritture)', async () => {
    const store = mobStore({ count: 0 });
    const calls = [];
    store.watch('count', (value) => calls.push(value));
    store.freezeProp('count');
    store.emit('count');
    await nextLoop();
    assert.deepEqual(calls, [0]);
    store.destroy();
});
