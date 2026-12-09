/**
 * bindStore: più store collegati.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§BindStore), docs/data/mob-core/store.json.
 * Codice: store/bind-store.js, store-get.js, store-watch.js, store-emit.js, store-set.js (computed), destroy.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { storeMap } from '../../../../src/js/mob/mob-core/store/store-map.js';
import { captureConsole, nextLoop } from './helpers.js';

const createPair = () => {
    const child = mobStore({ prop2: 0 });
    const parent = mobStore({ prop1: 0, sum: 0 });
    parent.bindStore([child]);
    return { parent, child };
};

test('get, getProp e proxi in lettura vedono le prop dello store collegato', () => {
    const { parent, child } = createPair();
    child.set('prop2', 3);
    assert.deepEqual(parent.get(), { prop1: 0, sum: 0, prop2: 3 });
    assert.equal(parent.getProp('prop2'), 3);
    assert.equal(parent.getProxi().prop2, 3);
    parent.destroy();
    child.destroy();
});

test('bindStore accetta anche un singolo store (non array)', () => {
    const child = mobStore({ prop2: 4 });
    const parent = mobStore({ prop1: 0 });
    parent.bindStore(child);
    assert.equal(parent.getProp('prop2'), 4);
    parent.destroy();
    child.destroy();
});

test('watch dal parent su una prop del collegato', () => {
    const { parent, child } = createPair();
    const calls = [];
    parent.watch('prop2', (value) => calls.push(value));
    child.set('prop2', 7);
    assert.deepEqual(calls, [7]);
    parent.destroy();
    child.destroy();
});

test('computed del parent con dipendenze del collegato (esempio della doc)', async () => {
    const { parent, child } = createPair();
    const proxi = parent.getProxi();
    const sums = [];
    parent.watch('sum', (sum) => sums.push(sum));
    parent.computed('sum', () => proxi.prop1 + proxi.prop2);

    parent.set('prop1', 2);
    child.set('prop2', 4);
    await nextLoop();
    assert.equal(parent.getProp('sum'), 6);
    // Il primo valore è l'emit del target accodato da computed() alla dichiarazione (vedi computed.test.js).
    assert.deepEqual(sums, [0, 6]);
    parent.destroy();
    child.destroy();
});

test('computed del parent con dipendenze esplicite del collegato', async () => {
    const { parent, child } = createPair();
    parent.computed('sum', ({ prop1, prop2 }) => prop1 + prop2, [
        'prop1',
        'prop2',
    ]);
    child.set('prop2', 5);
    await nextLoop();
    assert.equal(parent.getProp('sum'), 5);
    parent.destroy();
    child.destroy();
});

test('emit ed emitAsync dal parent su una prop del collegato', async () => {
    const { parent, child } = createPair();
    let childCalls = 0;
    child.watch('prop2', () => childCalls++);
    parent.emit('prop2');
    assert.deepEqual(await parent.emitAsync('prop2'), { success: true });
    assert.equal(childCalls, 2);
    parent.destroy();
    child.destroy();
});

test('set dal parent su una prop del collegato non è permesso (warning)', (t) => {
    const warnings = captureConsole(t);
    const { parent, child } = createPair();
    parent.set('prop2', 9);
    assert.equal(child.getProp('prop2'), 0);
    assert.ok(warnings.some((w) => w.includes('store.prop2 not exist')));
    parent.destroy();
    child.destroy();
});

test('prop con lo stesso nome: warning di conflitto, bind non eseguito', (t) => {
    const warnings = captureConsole(t);
    const child = mobStore({ shared: 1 });
    const parent = mobStore({ shared: 2 });
    parent.bindStore(child);
    assert.equal(parent.getProp('shared'), 2);
    assert.equal(parent.getBoundedProxi().shared, undefined);
    assert.ok(warnings.some((w) => w.includes('prop conflict')));
    parent.destroy();
    child.destroy();
});

test('bind circolare diretto: warning, secondo bind non eseguito', (t) => {
    const warnings = captureConsole(t);
    const a = mobStore({ a: 1 });
    const b = mobStore({ b: 1 });
    a.bindStore(b);
    b.bindStore(a);
    assert.equal(b.getBoundedProxi().a, undefined);
    // a.get() include già le prop di b: scatta prima il controllo dei conflitti, non quello circolare.
    assert.ok(warnings.some((w) => w.includes('prop conflict')));
    a.destroy();
    b.destroy();
});

test('stesso store collegato due volte: warning', (t) => {
    const warnings = captureConsole(t);
    const { parent, child } = createPair();
    parent.bindStore(child);
    assert.ok(warnings.some((w) => w.includes('binded more than once')));
    parent.destroy();
    child.destroy();
});

test('destroy nell’ordine giusto (prima il parent): i watch del parent sul collegato vengono rimossi', (t) => {
    const warnings = captureConsole(t);
    const { parent, child } = createPair();
    let calls = 0;
    parent.watch('prop2', () => calls++);
    parent.destroy();
    child.set('prop2', 1);
    assert.equal(calls, 0);
    child.destroy();
    assert.equal(warnings.length, 0);
});

test('destroy nell’ordine sbagliato (prima il collegato): warning, il parent non vede più le prop', (t) => {
    const warnings = captureConsole(t);
    const { parent, child } = createPair();
    child.destroy();
    assert.ok(warnings.some((w) => w.includes('used by another store')));
    assert.equal(parent.getProp('prop2'), undefined);
    assert.deepEqual(parent.get(), { prop1: 0, sum: 0 });
    parent.destroy();
});

test('dopo il destroy di entrambi storeMap torna alla dimensione iniziale', () => {
    const initialSize = storeMap.size;
    const { parent, child } = createPair();
    parent.watch('prop2', () => {});
    parent.destroy();
    child.destroy();
    assert.equal(storeMap.size, initialSize);
});
