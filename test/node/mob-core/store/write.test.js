/**
 * Scrittura: set, update, quickSetProp, Map/Set.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Set, §Update, §quickSetProp, §Built-in objects Map/Set),
 * docs/data/mob-core/store.json. Codice: store/index.js, store-set.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { captureConsole, nextLoop } from './helpers.js';

test('set su un gruppo fa merge delle chiavi passate', () => {
    const store = mobStore({
        position: { x: 0, y: { __value: 0, __type: Number } },
    });
    const calls = [];
    store.watch('position', (value, oldValue) => calls.push([value, oldValue]));
    store.set('position', { y: 10 });
    assert.deepEqual(store.getProp('position'), { x: 0, y: 10 });
    assert.deepEqual(calls, [
        [
            { x: 0, y: 10 },
            { x: 0, y: 0 },
        ],
    ]);
    store.destroy();
});

test('set su un gruppo: chiave inesistente → warning, nessuna modifica', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ position: { x: 0 } });
    store.set('position', { z: 1 });
    assert.deepEqual(store.getProp('position'), { x: 0 });
    assert.ok(warnings.some((w) => w.includes("keys 'z' not exist")));
    store.destroy();
});

test('set su un gruppo: valore non-oggetto → warning, nessuna modifica', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ position: { x: 0 } });
    store.set('position', 5);
    assert.deepEqual(store.getProp('position'), { x: 0 });
    assert.ok(warnings.some((w) => w.includes('allow only objects')));
    store.destroy();
});

test('set su un gruppo: sotto-chiave con oggetto annidato → warning di profondità, nessuna modifica', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ position: { x: 0 } });
    store.set('position', { x: { a: { b: 1 } } });
    assert.deepEqual(store.getProp('position'), { x: 0 });
    assert.ok(warnings.some((w) => w.includes('depth > 1')));
    store.destroy();
});

// INCOERENZA 3 (src/js/todo/test-concept/INCOERENZE.md), corretta il 2026-12-09: un oggetto semplice dentro un
// gruppo è già il terzo livello.

test('set su un gruppo: sotto-chiave con oggetto di un livello → warning, nessuna modifica, validation false', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ position: { x: 0, y: 0 } });
    let calls = 0;
    store.watch('position', () => calls++);
    store.set('position', { x: { a: 1 }, y: 5 });
    assert.deepEqual(store.getProp('position'), { x: 0, y: 0 });
    assert.equal(store.getValidation().position.x, false);
    assert.equal(calls, 0);
    assert.ok(warnings.some((w) => w.includes('depth > 1')));
    store.destroy();
});

test("set su un gruppo: oggetti ammessi nelle sotto-chiavi 'any', array (anche di oggetti) ammessi ovunque", (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        group: {
            data: { __value: {}, __type: 'any' },
            list: { __value: [], __type: Array },
            untypedList: [],
        },
    });
    store.set('group', {
        data: { a: { b: 1 } },
        list: [{ a: 1 }],
        untypedList: [{ a: { b: 1 } }],
    });
    assert.deepEqual(store.getProp('group'), {
        data: { a: { b: 1 } },
        list: [{ a: 1 }],
        untypedList: [{ a: { b: 1 } }],
    });
    assert.deepEqual(warnings, []);
    store.destroy();
});

test('set su un gruppo: __strict per chiave scarta solo le chiavi non valide', () => {
    const store = mobStore({
        position: {
            x: { __value: 0, __validate: (v) => v >= 0, __strict: true },
            y: 0,
        },
    });
    store.set('position', { x: -1, y: 5 });
    assert.deepEqual(store.getProp('position'), { x: 0, y: 5 });
    store.destroy();
});

test('set su un gruppo: stessi valori → nessun watch', () => {
    const store = mobStore({ position: { x: 1, y: 2 } });
    let calls = 0;
    store.watch('position', () => calls++);
    store.set('position', { x: 1 });
    assert.equal(calls, 0);
    store.destroy();
});

test('set di una prop inesistente: warning, nessuna prop creata', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0 });
    store.set('missing', 1);
    assert.equal(Object.hasOwn(store.get(), 'missing'), false);
    assert.ok(warnings.some((w) => w.includes('store.missing not exist')));
    store.destroy();
});

test('set via proxi come chiave: set(() => proxi.prop, value)', () => {
    const store = mobStore({ count: 0 });
    const proxi = store.getProxi();
    store.set(() => proxi.count, 3);
    assert.equal(store.getProp('count'), 3);
    store.destroy();
});

test('update(prop, fn): fn riceve il valore corrente', () => {
    const store = mobStore({ count: 1 });
    const calls = [];
    store.watch('count', (value, oldValue) => calls.push([value, oldValue]));
    store.update('count', (value) => value + 1);
    assert.equal(store.getProp('count'), 2);
    assert.deepEqual(calls, [[2, 1]]);
    store.destroy();
});

test('update su un gruppo con spread: merge e watch', () => {
    const store = mobStore({ position: { x: 0, y: 0 } });
    let calls = 0;
    store.watch('position', () => calls++);
    store.update('position', (value) => ({ ...value, x: 4 }));
    assert.deepEqual(store.getProp('position'), { x: 4, y: 0 });
    assert.equal(calls, 1);
    store.destroy();
});

test('update senza clone che muta un Array: stesso riferimento → nessun watch (ma il valore è mutato)', () => {
    const list = [];
    const store = mobStore({ list: { __value: list, __type: Array } });
    let calls = 0;
    store.watch('list', () => calls++);
    store.update('list', (value) => {
        value.push(10);
        return value;
    });
    assert.equal(calls, 0);
    assert.deepEqual(store.getProp('list'), [10]);
    store.destroy();
});

test('update con clone: fn riceve una copia, il watch riceve (nuovo, vecchio) distinti', () => {
    const store = mobStore({ list: { __value: [], __type: Array } });
    const calls = [];
    store.watch('list', (value, oldValue) => calls.push([value, oldValue]));
    const before = store.getProp('list');
    store.update(
        'list',
        (value) => {
            value.push(10);
            return value;
        },
        { clone: true }
    );
    assert.deepEqual(before, [], "l'originale non è mutato");
    assert.deepEqual(calls, [[[10], []]]);
    store.destroy();
});

test('update via proxi come chiave', () => {
    const store = mobStore({ count: 1 });
    const proxi = store.getProxi();
    store.update(
        () => proxi.count,
        (value) => value * 10
    );
    assert.equal(store.getProp('count'), 10);
    store.destroy();
});

test('set/update con { emit: false }: valore aggiornato, nessun watch, nessun computed', async () => {
    const store = mobStore({ count: 0, double: 0 });
    store.computed('double', ({ count }) => count * 2, ['count']);
    await nextLoop();
    let calls = 0;
    store.watch('count', () => calls++);

    store.set('count', 1, { emit: false });
    store.update('count', (value) => value + 1, { emit: false });
    await nextLoop();

    assert.equal(store.getProp('count'), 2);
    assert.equal(calls, 0);
    assert.equal(store.getProp('double'), 0, 'computed non ricalcolato');
    store.destroy();
});

test('quickSetProp salta transform/validate/strict/type ma fa scattare i watch con validation true', () => {
    const store = mobStore({
        count: {
            __value: 1,
            __type: Number,
            __transform: (value) => value * 2,
            __validate: (value) => value > 0,
            __strict: true,
        },
    });
    const calls = [];
    store.watch('count', (value, oldValue, validation) =>
        calls.push([value, oldValue, validation])
    );
    store.quickSetProp('count', -5);
    assert.equal(store.getProp('count'), -5);
    store.quickSetProp('count', 'a');
    assert.equal(store.getProp('count'), 'a');
    assert.deepEqual(calls, [
        [-5, 1, true],
        ['a', -5, true],
    ]);
    store.destroy();
});

test('quickSetProp non salta i valori uguali', () => {
    const store = mobStore({ count: 1 });
    let calls = 0;
    store.watch('count', () => calls++);
    store.quickSetProp('count', 1);
    assert.equal(calls, 1);
    store.destroy();
});

test('quickSetProp con { emit: false }: nessun watch', () => {
    const store = mobStore({ count: 1 });
    let calls = 0;
    store.watch('count', () => calls++);
    store.quickSetProp('count', 2, { emit: false });
    assert.equal(store.getProp('count'), 2);
    assert.equal(calls, 0);
    store.destroy();
});

test('quickSetProp: i computed scattano solo con { fireComputed: true }', async () => {
    const store = mobStore({ count: 1, double: 0 });
    store.computed('double', ({ count }) => count * 2, ['count']);

    store.quickSetProp('count', 5);
    await nextLoop();
    assert.equal(store.getProp('double'), 2);

    store.quickSetProp('count', 6, { fireComputed: true });
    await nextLoop();
    assert.equal(store.getProp('double'), 12);
    store.destroy();
});

test('quickSetProp su una prop inesistente: ignorato senza warning', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0 });
    store.quickSetProp('missing', 1);
    assert.equal(Object.hasOwn(store.get(), 'missing'), false);
    assert.equal(warnings.length, 0);
    store.destroy();
});

test('Map: mutazione diretta via proxi + emit → watch con la Map aggiornata', () => {
    const store = mobStore({
        myMap: { __value: new Map(), __type: Map, __skipEqual: false },
    });
    const proxi = store.getProxi();
    const calls = [];
    store.watch(
        () => proxi.myMap,
        (value) => calls.push(value.get('key'))
    );
    proxi.myMap.set('key', 10);
    store.emit('myMap');
    assert.deepEqual(calls, [10]);
    store.destroy();
});

test('Map: update con clone → nuova Map, watch, originale intatta', () => {
    const original = new Map();
    const store = mobStore({
        myMap: { __value: original, __type: Map, __skipEqual: false },
    });
    const calls = [];
    store.watch('myMap', (value, oldValue) => calls.push([value, oldValue]));
    store.update(
        'myMap',
        (map) => {
            map.set('key', 11);
            return map;
        },
        { clone: true }
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0].get('key'), 11);
    assert.equal(calls[0][1], original);
    assert.equal(original.has('key'), false);
    store.destroy();
});

test('Map con __skipEqual di default: update che muta in place → nessun watch', () => {
    const store = mobStore({ myMap: { __value: new Map(), __type: Map } });
    let calls = 0;
    store.watch('myMap', () => calls++);
    store.update('myMap', (map) => {
        map.set('key', 1);
        return map;
    });
    assert.equal(calls, 0);
    store.destroy();
});

test('Set: update con clone → watch; set con contenuto uguale → nessun watch', () => {
    const store = mobStore({ mySet: { __value: new Set([1]), __type: Set } });
    let calls = 0;
    store.watch('mySet', () => calls++);
    store.update(
        'mySet',
        (set) => {
            set.add(2);
            return set;
        },
        { clone: true }
    );
    assert.equal(calls, 1);
    store.set('mySet', new Set([1, 2]));
    assert.equal(calls, 1, 'stesso contenuto');
    store.destroy();
});
