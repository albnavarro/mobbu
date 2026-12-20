/**
 * Scrittura: set, update, Map/Set.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Set, §Update, §Built-in objects Map/Set),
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

// INCOERENZA 3 (test/docs/INCOERENZE.md), corretta il 2026-12-09: un oggetto semplice dentro un
// gruppo è già il terzo livello. Validation invariata nel set (INCOERENZA 58, 2026-12-12).

test('set su un gruppo: sotto-chiave con oggetto di un livello → warning, nessuna modifica, validation invariata', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ position: { x: 0, y: 0 } });
    let calls = 0;
    store.watch('position', () => calls++);
    store.set('position', { x: { a: 1 }, y: 5 });
    assert.deepEqual(store.getProp('position'), { x: 0, y: 0 });
    assert.equal(store.getValidation().position.x, true);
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

/**
 * Eccezione a I8 (ARCHITETTURA §6.2): una dipendenza scritta con `emit: false` lascia il computed vecchio.
 */
test('dipendenza scritta con { emit: false }: il computed si riallinea con emit o al cambio successivo', async () => {
    const store = mobStore({ count: 0, double: 0 });
    store.computed('double', ({ count }) => count * 2, ['count']);
    await nextLoop();

    store.set('count', 5, { emit: false });
    await nextLoop();
    assert.equal(store.getProp('double'), 0);

    store.emit('count');
    await nextLoop();
    assert.equal(store.getProp('double'), 10, 'emit legge il valore attuale');

    store.set('count', 7, { emit: false });
    store.set('count', 8);
    await nextLoop();
    assert.equal(store.getProp('double'), 16, 'cambio successivo');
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

// INCOERENZA 86 (test/docs/INCOERENZE.md): il confronto di skipEqual accetta valori non del tipo dichiarato.

/** @type {[string, any, () => any][]} */
const COLLECTIONS = [
    ['Array', Array, () => [1]],
    ['Map', Map, () => new Map([['a', 1]])],
    ['Set', Set, () => new Set([1])],
];

for (const [name, type, create] of COLLECTIONS) {
    test(`${name}: valore iniziale non del tipo dichiarato, il primo set corretto lo sostituisce`, (t) => {
        captureConsole(t);
        for (const initial of [null, undefined, 'x', 3]) {
            const store = mobStore({ p: { __value: initial, __type: type } });
            /** @type {any[]} */
            const calls = [];
            store.watch('p', (value) => calls.push(value));
            store.set('p', create());
            assert.deepEqual(store.getProp('p'), create(), String(initial));
            assert.deepEqual(calls, [create()], String(initial));
            store.destroy();
        }
    });

    test(`${name} in un gruppo: valore di tipo sbagliato → warning, gruppo invariato`, (t) => {
        const warnings = captureConsole(t);
        for (const bad of [null, undefined, 'x', 5]) {
            const store = mobStore({
                g: { list: { __value: create(), __type: type }, n: 1 },
            });
            let calls = 0;
            store.watch('g', () => calls++);
            warnings.length = 0;
            store.set('g', { list: bad, n: 2 });
            assert.equal(warnings.length, 1, String(bad));
            assert.deepEqual(store.getProp('g'), { list: create(), n: 1 });
            assert.equal(calls, 0);
            store.destroy();
        }
    });

    test(`${name} in un gruppo: valore iniziale null, il primo set corretto lo sostituisce`, (t) => {
        captureConsole(t);
        const store = mobStore({
            g: { list: { __value: null, __type: type } },
        });
        store.set('g', { list: create() });
        assert.deepEqual(store.getProp('g'), { list: create() });
        store.destroy();
    });
}

test('Map: chiavi diverse con valori undefined → non sono uguali', () => {
    const store = mobStore({
        p: { __value: new Map([['a', undefined]]), __type: Map },
    });
    let calls = 0;
    store.watch('p', () => calls++);
    store.set('p', new Map([['b', undefined]]));
    assert.deepEqual([...store.getProp('p').keys()], ['b']);
    assert.equal(calls, 1);
    store.set('p', new Map([['b', undefined]]));
    assert.equal(calls, 1, 'stesso contenuto');
    store.destroy();
});

// INCOERENZA 89 (test/docs/INCOERENZE.md): istanze e oggetti nativi si confrontano e si passano per riferimento.

class Private {
    #value;
    constructor(value) {
        this.#value = value;
    }
    get value() {
        return this.#value;
    }
    increment() {
        this.#value++;
        return this;
    }
}

for (const [name, declare, read] of /** @type {const} */ ([
    ['any', (value) => ({ __value: value, __type: 'any' }), (value) => value],
    ['Array', (value) => ({ __value: [value], __type: Array }), ([v]) => v],
    [
        'oggetto any',
        (value) => ({ __value: { node: value }, __type: 'any' }),
        ({ node }) => node,
    ],
])) {
    test(`${name}: istanza diversa con campi privati → scritta, watch; stessa istanza → nessun watch`, () => {
        const first = new Private(1);
        const second = new Private(5);
        const store = mobStore({ p: declare(first) });
        let calls = 0;
        store.watch('p', () => calls++);
        store.set('p', declare(first).__value);
        assert.equal(calls, 0);
        store.set('p', declare(second).__value);
        assert.equal(read(store.getProp('p')), second);
        assert.equal(calls, 1);
        store.destroy();
    });
}

test('update con clone su un istanza: fn riceve l istanza, i metodi funzionano', () => {
    const instance = new Private(1);
    const store = mobStore({ p: { __value: instance, __type: 'any' } });
    let calls = 0;
    store.watch('p', () => calls++);
    store.update('p', (value) => value.increment(), { clone: true });
    assert.equal(store.getProp('p'), instance);
    assert.equal(store.getProp('p').value, 2);
    assert.equal(calls, 0, 'stesso riferimento: serve emit');
    store.update('p', (value) => new Private(value.value + 1), {
        clone: true,
    });
    assert.equal(store.getProp('p').value, 3);
    assert.equal(calls, 1);
    store.destroy();
});
