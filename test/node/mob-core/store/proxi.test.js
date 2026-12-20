/**
 * Proxi: getProxi, getSelfProxi, getBoundedProxi, setProxiReadOnlyProp.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Proxi, §setProxiReadOnlyProp, §BindStore),
 * docs/data/mob-core/store.json. Codice: store/store-proxi.js, proxi-read-only.js.
 *
 * Nota: i file di test sono ESM (strict mode). Quando la trap `set` del proxi restituisce `false` (prop
 * inesistente, read-only, target di computed) l'assegnazione lancia `TypeError`; lo stesso per gli oggetti
 * restituiti congelati.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { captureConsole } from './helpers.js';

test('getProxi: lettura e scrittura (= set, con watch)', () => {
    const store = mobStore({ count: 0 });
    const proxi = store.getProxi();
    const calls = [];
    store.watch('count', (value, oldValue) => calls.push([value, oldValue]));
    proxi.count = 2;
    assert.equal(proxi.count, 2);
    assert.equal(store.getProp('count'), 2);
    assert.deepEqual(calls, [[2, 0]]);
    store.destroy();
});

test('la scrittura via proxi rispetta tipo e validazione come set', (t) => {
    captureConsole(t);
    const store = mobStore({
        count: {
            __value: 1,
            __type: Number,
            __validate: (v) => v > 0,
            __strict: true,
        },
    });
    const proxi = store.getProxi();
    proxi.count = 'a';
    proxi.count = -1;
    assert.equal(store.getProp('count'), 1);
    store.destroy();
});

test('getProxi restituisce sempre la stessa istanza', () => {
    const store = mobStore({ count: 0 });
    assert.equal(store.getProxi(), store.getProxi());
    assert.equal(store.getSelfProxi(), store.getSelfProxi());
    assert.equal(store.getBoundedProxi(), store.getBoundedProxi());
    store.destroy();
});

test('operatore in e prop inesistente in lettura', () => {
    const store = mobStore({ count: 0 });
    const proxi = store.getProxi();
    assert.equal('count' in proxi, true);
    assert.equal('missing' in proxi, false);
    assert.equal(proxi.missing, undefined);
    store.destroy();
});

test('scrittura via proxi di una prop inesistente: warning + TypeError', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0 });
    const proxi = store.getProxi();
    assert.throws(() => {
        proxi.missing = 1;
    }, TypeError);
    assert.ok(
        warnings.some((w) => w.includes('missing does not exist in proxi'))
    );
    store.destroy();
});

test('oggetti letti via proxi sono copie congelate (mutazione diretta bloccata)', () => {
    const store = mobStore({ position: { x: 0 } });
    const proxi = store.getProxi();
    assert.throws(() => {
        proxi.position.x = 10;
    }, TypeError);
    assert.deepEqual(store.getProp('position'), { x: 0 });
    store.destroy();
});

// INCOERENZA 1 (test/docs/INCOERENZE.md), corretta il 2026-12-09: shouldFreeze include gli array.

test('array letti via proxi sono copie congelate (mutazione diretta bloccata)', () => {
    const store = mobStore({
        typed: { __value: [2, 1], __type: Array },
        untyped: [1],
    });
    const proxi = store.getProxi();
    for (const mutate of [
        () => proxi.typed.push(2),
        () => proxi.typed.sort(),
        () => proxi.untyped.splice(0, 1),
        () => {
            proxi.untyped[0] = 5;
        },
    ]) {
        assert.throws(mutate, TypeError);
    }
    assert.deepEqual(store.getProp('typed'), [2, 1]);
    assert.deepEqual(store.getProp('untyped'), [1]);
    store.destroy();
});

test('array via proxi: copia nuova a ogni lettura, elementi condivisi (congelamento superficiale)', () => {
    const item = { value: 1 };
    const store = mobStore({ list: { __value: [item], __type: Array } });
    const proxi = store.getProxi();
    assert.notEqual(proxi.list, proxi.list);
    assert.notEqual(proxi.list, store.getProp('list'));
    assert.equal(proxi.list[0], item);
    assert.ok(Object.isFrozen(proxi.list));
    assert.equal(
        Object.isFrozen(store.getProp('list')),
        false,
        'lo store non è congelato'
    );
    store.destroy();
});

test('array via proxi: metodi non mutanti e riassegnazione con spread funzionano', () => {
    const store = mobStore({ list: { __value: [3, 1, 2], __type: Array } });
    const proxi = store.getProxi();
    const calls = [];
    store.watch('list', (value) => calls.push(value));

    assert.deepEqual(
        proxi.list.map((v) => v * 2),
        [6, 2, 4]
    );
    assert.deepEqual(proxi.list.toSorted(), [1, 2, 3]);
    proxi.list = [...proxi.list, 4];
    proxi.list = proxi.list.filter((v) => v !== 1);

    assert.deepEqual(store.getProp('list'), [3, 2, 4]);
    assert.deepEqual(calls, [
        [3, 1, 2, 4],
        [3, 2, 4],
    ]);
    store.destroy();
});

test('array via proxi passato a un altro store (come bindProps): con __type Array nessun watch se il contenuto è uguale', () => {
    const parent = mobStore({ list: { __value: [1, 2], __type: Array } });
    const child = mobStore({ list: { __value: [], __type: Array } });
    const proxi = parent.getProxi();
    let calls = 0;
    child.watch('list', () => calls++);

    child.set('list', proxi.list);
    child.set('list', proxi.list);
    assert.equal(calls, 1, 'la seconda copia ha lo stesso contenuto');
    assert.deepEqual(child.getProp('list'), [1, 2]);
    parent.destroy();
    child.destroy();
});

test('array di uno store collegato letto dal proxi del parent: congelato', () => {
    const child = mobStore({ childList: { __value: [1], __type: Array } });
    const parent = mobStore({ own: 0 });
    parent.bindStore(child);
    assert.throws(() => parent.getProxi().childList.push(2), TypeError);
    assert.throws(() => parent.getBoundedProxi().childList.push(2), TypeError);
    assert.deepEqual(child.getProp('childList'), [1]);
    parent.destroy();
    child.destroy();
});

test("il congelamento è superficiale: un oggetto annidato in 'any' resta mutabile (pericoloso, come da doc)", () => {
    const store = mobStore({
        data: { __value: { nested: { value: 1 } }, __type: 'any' },
    });
    const proxi = store.getProxi();
    proxi.data.nested.value = 2;
    assert.equal(store.getProp('data').nested.value, 2);
    store.destroy();
});

test('riassegnare un oggetto via proxi con spread: merge e watch', () => {
    const store = mobStore({ position: { x: 0, y: 0 } });
    const proxi = store.getProxi();
    let calls = 0;
    store.watch('position', () => calls++);
    proxi.position = { ...proxi.position, x: 4 };
    assert.deepEqual(store.getProp('position'), { x: 4, y: 0 });
    assert.equal(calls, 1);
    store.destroy();
});

/**
 * Eccezione nota (ARCHITETTURA §7, I9, O13): `setProp`/`setObj` riscrivono il record con la copia letta prima del
 * callback, che non ha il proxi appena creato. Il test fissa il comportamento, non una garanzia.
 */
for (const option of ['__validate', '__transform']) {
    test(`primo getProxi dentro ${option}: la richiesta successiva crea un altro proxi, entrambi funzionano`, () => {
        /** @type {any} */
        let inside;
        /** @type {any} */
        let store;
        store = mobStore({
            v: {
                __value: 0,
                [option]: (/** @type {number} */ value) => {
                    if (store) inside = store.getProxi();
                    return option === '__validate' ? true : value;
                },
            },
        });

        store.set('v', 1);
        const outside = store.getProxi();
        assert.notEqual(inside, outside);
        assert.equal(store.getProxi(), outside, 'da qui in poi è stabile');

        inside.v = 2;
        assert.equal(outside.v, 2);
        outside.v = 3;
        assert.equal(inside.v, 3);
        store.destroy();
    });
}

test('primo getProxi dentro la funzione di un computed o di update: resta lo stesso proxi', async () => {
    const store = mobStore({ n: 1, double: 0 });
    /** @type {any} */
    let insideComputed;
    let first = true;
    store.computed(
        'double',
        ({ n }) => {
            if (!first) insideComputed = store.getSelfProxi();
            first = false;
            return n * 2;
        },
        ['n']
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    store.set('n', 2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(insideComputed, store.getSelfProxi());

    /** @type {any} */
    let insideUpdate;
    store.update('n', (/** @type {number} */ value) => {
        insideUpdate = store.getProxi();
        return value + 1;
    });
    assert.equal(insideUpdate, store.getProxi());
    store.destroy();
});

test('Map e Set letti via proxi non sono congelati: è la stessa istanza dello store', () => {
    const map = new Map();
    const store = mobStore({ myMap: { __value: map, __type: Map } });
    const proxi = store.getProxi();
    assert.equal(proxi.myMap, map);
    store.destroy();
});

test('setProxiReadOnlyProp: scrittura via proxi bloccata (warning + TypeError), set resta permesso', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0, other: 0 });
    store.setProxiReadOnlyProp(['count']);
    const proxi = store.getProxi();
    assert.throws(() => {
        proxi.count = 1;
    }, TypeError);
    assert.equal(store.getProp('count'), 0);
    assert.ok(warnings.some((w) => w.includes('count should readOnly')));

    proxi.other = 1;
    assert.equal(store.getProp('other'), 1);

    store.set('count', 2);
    assert.equal(store.getProp('count'), 2);
    store.destroy();
});

test('getProxi / getSelfProxi / getBoundedProxi con uno store collegato', (t) => {
    const warnings = captureConsole(t);
    const child = mobStore({ childProp: 1 });
    const parent = mobStore({ ownProp: 2 });
    parent.bindStore(child);

    const all = parent.getProxi();
    const self = parent.getSelfProxi();
    const bounded = parent.getBoundedProxi();

    assert.deepEqual(
        [all.ownProp, all.childProp],
        [2, 1],
        'getProxi: proprie + collegate'
    );
    assert.deepEqual(
        [self.ownProp, self.childProp],
        [2, undefined],
        'getSelfProxi: solo proprie'
    );
    assert.deepEqual(
        [bounded.ownProp, bounded.childProp],
        [undefined, 1],
        'getBoundedProxi: solo collegate'
    );
    assert.deepEqual(
        ['childProp' in self, 'ownProp' in bounded, 'childProp' in all],
        [false, false, true]
    );

    // Le prop collegate sono in sola lettura dal proxi del parent.
    assert.throws(() => {
        all.childProp = 5;
    }, TypeError);
    assert.equal(child.getProp('childProp'), 1);
    assert.ok(warnings.length > 0);

    parent.destroy();
    child.destroy();
});

// INCOERENZA 89 (test/docs/INCOERENZE.md): solo gli oggetti semplici si copiano, le istanze passano per riferimento.

test('istanza di classe letta via proxi: è la stessa istanza, con metodi e campi privati', () => {
    class Counter {
        #value = 1;
        get value() {
            return this.#value;
        }
    }
    const counter = new Counter();
    const store = mobStore({ p: { __value: counter, __type: 'any' } });
    const proxi = store.getProxi();
    assert.equal(proxi.p, counter);
    assert.equal(proxi.p.value, 1);
    store.destroy();
});

test('oggetto semplice o senza prototipo letto via proxi: copia congelata', () => {
    for (const value of [
        { a: 1 },
        Object.assign(Object.create(null), { a: 1 }),
    ]) {
        const store = mobStore({ p: { __value: value, __type: 'any' } });
        const read = store.getProxi().p;
        assert.notEqual(read, value);
        assert.ok(Object.isFrozen(read));
        assert.equal(read.a, 1);
        store.destroy();
    }
});

// INCOERENZA 92 (test/docs/INCOERENZE.md).
test('scrittura via proxi sul target di un computed: un solo warning + TypeError', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ a: 1, d: 0 });
    store.computed('d', ({ a }) => a * 2, ['a']);
    const proxi = store.getProxi();
    assert.throws(() => {
        proxi.d = 5;
    }, TypeError);
    assert.equal(store.getProp('d'), 2);
    assert.equal(warnings.length, 1);
    store.destroy();
});

test('bindStore dopo getProxi: il proxi già creato vede le prop collegate', () => {
    const child = mobStore({ c: 2 });
    const store = mobStore({ a: 1 });
    const proxi = store.getProxi();
    store.bindStore(child);
    assert.equal(proxi.c, 2);
    store.destroy();
    child.destroy();
});
