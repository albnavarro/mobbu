/**
 * Computed: dipendenze esplicite, autodetect via proxi, cascata, blocco del target.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Computed), docs/data/mob-core/store.json.
 * Codice: store/index.js (computed), store-set.js (storeComputedEntryPoint, addToComputedWaitLsit, fireComputed).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { captureConsole, nextLoop } from './helpers.js';

test('dipendenze esplicite: valore iniziale subito, ricalcolo al loop successivo', async () => {
    const store = mobStore({ sum: 0, a: 1, b: 2 });
    store.computed('sum', ({ a, b }) => a + b, ['a', 'b']);
    assert.equal(store.getProp('sum'), 3);
    store.set('a', 10);
    assert.equal(store.getProp('sum'), 3, 'non ancora ricalcolato');
    await nextLoop();
    assert.equal(store.getProp('sum'), 12);
    store.destroy();
});

test('dipendenze esplicite: il callback riceve solo le chiavi dichiarate', () => {
    const store = mobStore({ sum: 0, a: 1, b: 2 });
    /** @type {any} */
    let received;
    store.computed(
        'sum',
        (values) => {
            received = values;
            return 0;
        },
        ['a']
    );
    assert.deepEqual(received, { a: 1 });
    store.destroy();
});

test('batch: più dipendenze cambiate nello stesso loop → un solo ricalcolo', async () => {
    const store = mobStore({ sum: 0, a: 1, b: 2 });
    let runs = 0;
    store.computed(
        'sum',
        ({ a, b }) => {
            runs++;
            return a + b;
        },
        ['a', 'b']
    );
    await nextLoop();
    runs = 0;
    store.set('a', 2);
    store.set('b', 3);
    store.set('a', 4);
    await nextLoop();
    assert.equal(runs, 1);
    assert.equal(store.getProp('sum'), 7);
    store.destroy();
});

test('il watcher del target scatta al loop dopo la dichiarazione e dopo ogni ricalcolo', async () => {
    const store = mobStore({ sum: 0, a: 1 });
    const calls = [];
    store.watch('sum', (value) => calls.push(value));
    store.computed('sum', ({ a }) => a * 2, ['a']);
    assert.deepEqual(
        calls,
        [],
        'il valore iniziale non emette in modo sincrono'
    );
    await nextLoop();
    assert.deepEqual(calls, [2]);
    store.set('a', 5);
    await nextLoop();
    assert.deepEqual(calls, [2, 10]);
    store.destroy();
});

test('ricalcolo con lo stesso risultato: nessun watch sul target (skipEqual)', async () => {
    const store = mobStore({ isPositive: false, a: 1 });
    store.computed('isPositive', ({ a }) => a > 0, ['a']);
    await nextLoop();
    let calls = 0;
    store.watch('isPositive', () => calls++);
    store.set('a', 2);
    await nextLoop();
    assert.equal(calls, 0);
    store.destroy();
});

test('autodetect via proxi: computed(prop, () => proxi.a + proxi.b)', async () => {
    const store = mobStore({ sum: 0, a: 1, b: 2, other: 0 });
    const proxi = store.getProxi();
    let runs = 0;
    store.computed('sum', () => {
        runs++;
        return proxi.a + proxi.b;
    });
    assert.equal(store.getProp('sum'), 3);
    store.set('b', 5);
    await nextLoop();
    assert.equal(store.getProp('sum'), 6);

    runs = 0;
    store.set('other', 1);
    await nextLoop();
    assert.equal(runs, 0, 'una prop non letta non è una dipendenza');
    store.destroy();
});

test('autodetect: target e dipendenze via proxi', async () => {
    const store = mobStore({ sum: 0, a: 1, b: 2 });
    const proxi = store.getProxi();
    store.computed(
        () => proxi.sum,
        () => proxi.a + proxi.b
    );
    store.set('a', 3);
    await nextLoop();
    assert.equal(store.getProp('sum'), 5);
    store.destroy();
});

test('proxi con dipendenze esplicite: solo quelle dichiarate fanno ricalcolare', async () => {
    const store = mobStore({ sum: 0, a: 1, b: 2 });
    const proxi = store.getProxi();
    store.computed(
        () => proxi.sum,
        () => proxi.a + proxi.b,
        [() => proxi.a]
    );
    store.set('b', 10);
    await nextLoop();
    assert.equal(store.getProp('sum'), 3, 'b non è dipendenza dichiarata');
    store.set('a', 2);
    await nextLoop();
    assert.equal(store.getProp('sum'), 12);
    store.destroy();
});

test('cascata: serve un loop per livello', async () => {
    const store = mobStore({ initialProp: 1, dependency1: 0, dependency2: 0 });
    const proxi = store.getProxi();
    store.computed(
        () => proxi.dependency1,
        () => proxi.initialProp * 2
    );
    store.computed(
        () => proxi.dependency2,
        () => proxi.dependency1 * 2
    );
    assert.equal(store.getProp('dependency2'), 4);

    store.set('initialProp', 5);
    await nextLoop();
    assert.equal(store.getProp('dependency1'), 10);
    assert.equal(store.getProp('dependency2'), 4);
    await nextLoop();
    assert.equal(store.getProp('dependency2'), 20);
    store.destroy();
});

test('il target di un computed è bloccato: set, update, quickSetProp e proxi ignorati', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ sum: 0, a: 1 });
    const proxi = store.getProxi();
    store.computed('sum', ({ a }) => a, ['a']);

    store.set('sum', 99);
    store.update('sum', () => 99);
    store.quickSetProp('sum', 99);
    assert.throws(() => {
        proxi.sum = 99;
    }, TypeError);

    assert.equal(store.getProp('sum'), 1);
    assert.ok(warnings.some((w) => w.includes('explicit set is not allowed')));
    store.destroy();
});

test('un secondo computed sullo stesso target è ignorato', async (t) => {
    captureConsole(t);
    const store = mobStore({ sum: 0, a: 1 });
    store.computed('sum', ({ a }) => a, ['a']);
    store.computed('sum', ({ a }) => a * 100, ['a']);
    store.set('a', 2);
    await nextLoop();
    assert.equal(store.getProp('sum'), 2);
    store.destroy();
});

test('dipendenza circolare o target tra le dipendenze: warning, computed non registrato', async (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ a: 1, b: 0, c: 0 });
    store.computed('b', ({ a }) => a, ['a']);
    store.computed('a', ({ b }) => b, ['b']);
    store.computed('c', ({ c }) => c + 1, ['c']);
    assert.equal(
        warnings.filter((w) => w.includes('circular dependencies')).length,
        2
    );

    store.set('a', 5);
    await nextLoop();
    assert.equal(store.getProp('b'), 5);
    assert.equal(store.getProp('a'), 5, 'a resta scrivibile');
    store.destroy();
});

test('un errore nel callback del computed alla dichiarazione propaga', () => {
    const store = mobStore({ sum: 0 });
    assert.throws(
        () =>
            store.computed(
                'sum',
                () => {
                    throw new Error('boom');
                },
                []
            ),
        /boom/
    );
    store.destroy();
});
