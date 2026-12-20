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

// INCOERENZA 85 (test/docs/INCOERENZE.md): un computed torna allineato alle dipendenze quando il target è scongelato.

const loops = async (n = 3) => {
    for (let i = 0; i < n; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
};

/** `count` → `double` → `next`, con i valori iniziali già emessi. */
const createChain = async () => {
    const store = mobStore({ count: 1, double: 0, next: 0 });
    store.computed('double', ({ count }) => count * 2, ['count']);
    store.computed('next', ({ double }) => double + 1, ['double']);
    await loops();
    /** @type {any[]} */
    const calls = [];
    store.watch('double', (current, previous) =>
        calls.push([current, previous])
    );
    return { store, calls };
};

test('computed con target congelato: fermo durante il freeze, ricalcolato al loop dopo unFreezeProp', async () => {
    const { store, calls } = await createChain();
    store.freezeProp('double');
    store.set('count', 5);
    await loops();
    assert.equal(store.getProp('double'), 2);

    store.unFreezeProp('double');
    assert.equal(store.getProp('double'), 2, 'non è sincrono');
    await loops();
    assert.equal(store.getProp('double'), 10);
    assert.equal(store.getProp('next'), 11, 'anche i computed a cascata');
    assert.deepEqual(calls, [[10, 2]]);
    store.destroy();
});

test('computed con target congelato: più cambi durante il freeze, un solo watch con l ultimo valore', async () => {
    const { store, calls } = await createChain();
    store.freezeProp('double');
    for (const value of [5, 7, 9]) {
        store.set('count', value);
        await loops(1);
    }
    store.unFreezeProp('double');
    await loops();
    assert.deepEqual(calls, [[18, 2]]);
    store.destroy();
});

test('computed con target congelato: dipendenza tornata al valore iniziale, nessun watch', async () => {
    const { store, calls } = await createChain();
    store.freezeProp('double');
    store.set('count', 5);
    await loops(1);
    store.set('count', 1);
    await loops(1);
    store.unFreezeProp('double');
    await loops();
    assert.equal(store.getProp('double'), 2);
    assert.deepEqual(calls, []);
    store.destroy();
});

test('computed con target ricongelato prima del ricalcolo: recuperato al successivo unFreezeProp', async () => {
    const { store } = await createChain();
    store.freezeProp('double');
    store.set('count', 5);
    await loops(1);
    store.unFreezeProp('double');
    store.freezeProp('double');
    await loops();
    assert.equal(store.getProp('double'), 2);
    store.unFreezeProp('double');
    await loops();
    assert.equal(store.getProp('double'), 10);
    store.destroy();
});

test('computed: il watcher di un target ne congela un altro nello stesso ricalcolo, recuperato', async () => {
    const store = mobStore({ a: 1, x: 0, y: 0 });
    store.computed('x', ({ a }) => a, ['a']);
    store.computed('y', ({ a }) => a, ['a']);
    await loops();
    store.watch('x', () => store.freezeProp('y'));
    store.set('a', 5);
    await loops();
    assert.equal(store.getProp('y'), 1);
    store.unFreezeProp('y');
    await loops();
    assert.equal(store.getProp('y'), 5);
    store.destroy();
});

test('computed dichiarato con il target già congelato: valore calcolato dopo unFreezeProp', async () => {
    const store = mobStore({ a: 1, d: 0 });
    store.freezeProp('d');
    store.computed('d', ({ a }) => a * 2, ['a']);
    await loops();
    assert.equal(store.getProp('d'), 0);
    store.unFreezeProp('d');
    await loops();
    assert.equal(store.getProp('d'), 2);
    store.destroy();
});

test('computed con target congelato e dipendenza di uno store collegato: recuperato', async () => {
    const child = mobStore({ k: 1 });
    const store = mobStore({ d: 0 });
    store.bindStore(child);
    store.computed('d', ({ k }) => k * 2, ['k']);
    await loops();
    store.freezeProp('d');
    child.set('k', 4);
    await loops();
    store.unFreezeProp('d');
    await loops();
    assert.equal(store.getProp('d'), 8);
    store.destroy();
    child.destroy();
});

test('computed con target congelato: destroy prima del recupero, il computed non gira più', async () => {
    let runs = 0;
    const store = mobStore({ a: 1, d: 0 });
    store.computed(
        'd',
        ({ a }) => {
            runs++;
            return a * 2;
        },
        ['a']
    );
    await loops();
    store.freezeProp('d');
    store.set('a', 5);
    await loops();
    store.unFreezeProp('d');
    const before = runs;
    store.destroy();
    await loops();
    assert.equal(runs, before);
});

/**
 * INCOERENZA 99 (test/docs/INCOERENZE.md): un target congelato non viene calcolato, il risultato sarebbe scartato.
 */
test('computed con target congelato: la funzione non gira durante il freeze, una volta dopo unFreezeProp', async () => {
    const store = mobStore({ n: 1, double: 0, other: 0, otherPlus: 0 });
    let runs = 0;
    store.computed(
        'double',
        ({ n }) => {
            runs++;
            return n * 2;
        },
        ['n']
    );
    store.computed('otherPlus', ({ other }) => other + 1, ['other']);
    await nextLoop(2);
    runs = 0;

    store.freezeProp('double');
    store.set('n', 2);
    await nextLoop();
    for (const value of [1, 2, 3]) {
        store.set('other', value);
        await nextLoop();
    }
    assert.equal(runs, 0);
    assert.equal(store.getProp('double'), 2);
    assert.equal(store.getProp('otherPlus'), 4, 'gli altri computed girano');

    store.unFreezeProp('double');
    await nextLoop();
    assert.equal(runs, 1);
    assert.equal(store.getProp('double'), 4);
    store.destroy();
});

test('computed: il watcher di un target ne scongela un altro nello stesso ricalcolo, scritto al loop successivo', async () => {
    const store = mobStore({ n: 1, a: 0, b: 0 });
    store.computed('a', ({ n }) => n + 1, ['n']);
    store.computed('b', ({ n }) => n + 2, ['n']);
    await nextLoop(2);
    store.watch('a', () => store.unFreezeProp('b'));

    store.freezeProp('b');
    store.set('n', 10);
    await nextLoop();
    assert.equal(store.getProp('a'), 11);
    assert.equal(store.getProp('b'), 3, 'non calcolato in questo giro');
    await nextLoop();
    assert.equal(store.getProp('b'), 12);
    store.destroy();
});
