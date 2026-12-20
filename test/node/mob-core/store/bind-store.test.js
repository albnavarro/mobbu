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
import {
    captureConsole,
    emptySnapshot,
    mapSnapshot,
    nextLoop,
} from './helpers.js';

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
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes('circular dependencies'));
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

// Stato della mappa globale (storeMap): bindInstance / bindInstanceBy / unsubscribeBindInstance / watcherByProp.

test('mappa: bindStore registra i due lati del collegamento', () => {
    const { parent, child } = createPair();
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({ bindInstance: [child.getId()] })
    );
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({ bindInstanceBy: [parent.getId()] })
    );
    parent.destroy();
    child.destroy();
});

test('mappa: bindStore con array di più store', () => {
    const childA = mobStore({ a: 0 });
    const childB = mobStore({ b: 0 });
    const parent = mobStore({ p: 0 });
    parent.bindStore([childA, childB]);
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({ bindInstance: [childA.getId(), childB.getId()] })
    );
    for (const child of [childA, childB]) {
        assert.deepEqual(
            mapSnapshot(child),
            emptySnapshot({ bindInstanceBy: [parent.getId()] })
        );
    }
    parent.destroy();
    assert.deepEqual(mapSnapshot(childA), emptySnapshot());
    assert.deepEqual(mapSnapshot(childB), emptySnapshot());
    childA.destroy();
    childB.destroy();
});

test('mappa: bind falliti (conflitto, doppio, su sé stesso, circolare) non lasciano tracce', (t) => {
    captureConsole(t);
    const a = mobStore({ x: 0 });
    const conflict = mobStore({ x: 1 });
    const child = mobStore({ c: 0 });

    a.bindStore(conflict);
    assert.deepEqual(mapSnapshot(a), emptySnapshot());
    assert.deepEqual(mapSnapshot(conflict), emptySnapshot());

    a.bindStore(child);
    a.bindStore(child);
    a.bindStore(a);
    child.bindStore(a);
    assert.deepEqual(
        mapSnapshot(a),
        emptySnapshot({ bindInstance: [child.getId()] })
    );
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({ bindInstanceBy: [a.getId()] })
    );

    a.destroy();
    conflict.destroy();
    child.destroy();
});

test('mappa: watch del parent su prop collegata vive nel child, unsubscribe tracciato nel parent', () => {
    const { parent, child } = createPair();
    parent.watch('prop2', () => {});
    parent.watch('prop2', () => {});
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({ boundUnsubscribe: 2, bindInstance: [child.getId()] })
    );
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({
            watchers: { prop2: 2 },
            metadata: 2,
            bindInstanceBy: [parent.getId()],
        })
    );
    parent.destroy();
    child.destroy();
});

test('mappa: unwatch di una prop collegata pulisce child e parent (anche chiamato due volte)', () => {
    const { parent, child } = createPair();
    const unwatch = parent.watch('prop2', () => {});
    parent.watch('prop2', () => {});
    unwatch();
    unwatch();
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({ boundUnsubscribe: 1, bindInstance: [child.getId()] })
    );
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({
            watchers: { prop2: 1 },
            metadata: 1,
            bindInstanceBy: [parent.getId()],
        })
    );
    parent.destroy();
    child.destroy();
});

test('mappa: watch misti (prop propria + collegata) si puliscono ognuno nel proprio store', () => {
    const { parent, child } = createPair();
    const unwatchOwn = parent.watch('prop1', () => {});
    const unwatchBound = parent.watch('prop2', () => {});
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({
            watchers: { prop1: 1 },
            metadata: 1,
            boundUnsubscribe: 1,
            bindInstance: [child.getId()],
        })
    );
    unwatchBound();
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({
            watchers: { prop1: 1 },
            metadata: 1,
            bindInstance: [child.getId()],
        })
    );
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({ bindInstanceBy: [parent.getId()] })
    );
    unwatchOwn();
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({ bindInstance: [child.getId()] })
    );
    parent.destroy();
    child.destroy();
});

test('mappa: i watch del child stesso non sono toccati da unwatch/destroy del parent', () => {
    const { parent, child } = createPair();
    child.watch('prop2', () => {});
    const unwatch = parent.watch('prop2', () => {});
    unwatch();
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({
            watchers: { prop2: 1 },
            metadata: 1,
            bindInstanceBy: [parent.getId()],
        })
    );
    parent.watch('prop2', () => {});
    parent.destroy();
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({ watchers: { prop2: 1 }, metadata: 1 })
    );
    child.destroy();
});

test('mappa: destroy del parent con watch collegati attivi svuota il child', () => {
    const { parent, child } = createPair();
    parent.watch('prop2', () => {});
    parent.watch('prop2', () => {}, { wait: true });
    parent.destroy();
    assert.equal(mapSnapshot(parent), undefined);
    assert.deepEqual(mapSnapshot(child), emptySnapshot());
    child.destroy();
});

test('mappa: due parent sullo stesso child, il destroy di uno rimuove solo i suoi watcher', () => {
    const child = mobStore({ c: 0 });
    const parentA = mobStore({ a: 0 });
    const parentB = mobStore({ b: 0 });
    parentA.bindStore(child);
    parentB.bindStore(child);
    parentA.watch('c', () => {});
    parentB.watch('c', () => {});
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({
            watchers: { c: 2 },
            metadata: 2,
            bindInstanceBy: [parentA.getId(), parentB.getId()],
        })
    );

    parentA.destroy();
    assert.deepEqual(
        mapSnapshot(child),
        emptySnapshot({
            watchers: { c: 1 },
            metadata: 1,
            bindInstanceBy: [parentB.getId()],
        })
    );
    assert.deepEqual(
        mapSnapshot(parentB),
        emptySnapshot({ boundUnsubscribe: 1, bindInstance: [child.getId()] })
    );

    parentB.destroy();
    assert.deepEqual(mapSnapshot(child), emptySnapshot());
    child.destroy();
});

test('mappa: catena a tre livelli, destroy dall’alto verso il basso', () => {
    const leaf = mobStore({ leaf: 0 });
    const middle = mobStore({ middle: 0 });
    const top = mobStore({ top: 0 });
    middle.bindStore(leaf);
    top.bindStore(middle);
    middle.watch('leaf', () => {});
    top.watch('middle', () => {});
    assert.deepEqual(
        mapSnapshot(middle),
        emptySnapshot({
            watchers: { middle: 1 },
            metadata: 1,
            boundUnsubscribe: 1,
            bindInstance: [leaf.getId()],
            bindInstanceBy: [top.getId()],
        })
    );

    top.destroy();
    assert.deepEqual(
        mapSnapshot(middle),
        emptySnapshot({ boundUnsubscribe: 1, bindInstance: [leaf.getId()] })
    );
    middle.destroy();
    assert.deepEqual(mapSnapshot(leaf), emptySnapshot());
    leaf.destroy();
});

test('mappa: destroy nell’ordine sbagliato, il child si toglie dalla bindInstance del parent', (t) => {
    captureConsole(t);
    const initialSize = storeMap.size;
    const { parent, child } = createPair();
    const unwatch = parent.watch('prop2', () => {});
    child.destroy();
    // L'unsubscribe collegato resta (array di funzioni senza id dello store): innocuo, liberato da unwatch/destroy.
    assert.deepEqual(
        mapSnapshot(parent),
        emptySnapshot({ boundUnsubscribe: 1 })
    );
    unwatch();
    assert.deepEqual(mapSnapshot(parent), emptySnapshot());
    parent.destroy();
    assert.equal(storeMap.size, initialSize);
});

test('mappa: child distrutto per primo con due parent, entrambi lo tolgono dalla bindInstance', (t) => {
    captureConsole(t);
    const child = mobStore({ c: 0 });
    const other = mobStore({ o: 0 });
    const parentA = mobStore({ a: 0 });
    const parentB = mobStore({ b: 0 });
    parentA.bindStore([child, other]);
    parentB.bindStore(child);
    child.destroy();
    assert.deepEqual(
        mapSnapshot(parentA),
        emptySnapshot({ bindInstance: [other.getId()] })
    );
    assert.deepEqual(mapSnapshot(parentB), emptySnapshot());
    assert.deepEqual(
        mapSnapshot(other),
        emptySnapshot({ bindInstanceBy: [parentA.getId()] })
    );
    assert.equal(parentA.getProp('c'), undefined);
    assert.equal(parentA.getProp('o'), 0);
    parentA.destroy();
    parentB.destroy();
    other.destroy();
});

// INCOERENZA 91 (test/docs/INCOERENZE.md): nomi confrontati tra gli store visibili, cicli di qualunque lunghezza.

test('due bindStore separati con un nome in comune: warning, il secondo è rifiutato', (t) => {
    const warnings = captureConsole(t);
    const a = mobStore({ k: 'a' });
    const b = mobStore({ k: 'b' });
    const parent = mobStore({ p: 0 });
    parent.bindStore(a);
    parent.bindStore(b);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes("prop conflict on following prop: 'k'"));
    assert.equal(parent.get().k, 'a');
    assert.equal(parent.getProp('k'), 'a');
    assert.equal(parent.getProxi().k, 'a');
    assert.deepEqual(mapSnapshot(b), emptySnapshot());
    parent.destroy();
    a.destroy();
    b.destroy();
});

test('le prop degli store collegati a un child non contano: il parent non le vede', (t) => {
    const warnings = captureConsole(t);
    const shared = mobStore({ mq: 1, p: 'shared' });
    const a = mobStore({ a: 1 });
    const b = mobStore({ b: 2 });
    const parent = mobStore({ p: 0 });
    a.bindStore(shared);
    b.bindStore(shared);
    parent.bindStore([a, b]);
    assert.deepEqual(parent.get(), { p: 0, a: 1, b: 2 });
    assert.equal(warnings.length, 0);
    parent.destroy();
    a.destroy();
    b.destroy();
    shared.destroy();
});

for (const length of [3, 4]) {
    test(`ciclo di ${length} store: warning, l ultimo legame è rifiutato`, (t) => {
        const warnings = captureConsole(t);
        const stores = Array.from({ length }, (_, index) =>
            mobStore({ [`prop${index}`]: index })
        );
        for (const [index, store] of stores.entries()) {
            store.bindStore(stores[(index + 1) % length]);
        }
        assert.equal(warnings.length, 1);
        assert.ok(warnings[0].includes('circular dependencies'));
        assert.deepEqual(
            mapSnapshot(stores[length - 1]),
            emptySnapshot({ bindInstanceBy: [stores[length - 2].getId()] })
        );
        for (const store of stores) store.destroy();
    });
}

test('ciclo di tre store con computed: i ricalcoli si fermano', async (t) => {
    captureConsole(t);
    const a = mobStore({ a: 0 });
    const b = mobStore({ b: 0 });
    const c = mobStore({ c: 0 });
    a.bindStore(b);
    b.bindStore(c);
    c.bindStore(a);
    let runs = 0;
    a.computed(
        'a',
        ({ b }) => {
            runs++;
            return (b ?? 0) + 1;
        },
        ['b']
    );
    b.computed('b', ({ c }) => (c ?? 0) + 1, ['c']);
    c.computed('c', ({ a }) => (a ?? 0) + 1, ['a']);
    await nextLoop(20);
    const before = runs;
    await nextLoop(20);
    const after = runs;
    // Prima del confronto: se il ciclo tornasse, il test deve fallire e non tenere vivo il processo.
    a.destroy();
    b.destroy();
    c.destroy();
    assert.equal(after, before);
});

test('stesso store due volte nello stesso array: warning, nessun legame', (t) => {
    const warnings = captureConsole(t);
    const child = mobStore({ c: 0 });
    const parent = mobStore({ p: 0 });
    parent.bindStore([child, child]);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes('binded more than once'));
    assert.deepEqual(mapSnapshot(parent), emptySnapshot());
    assert.deepEqual(mapSnapshot(child), emptySnapshot());
    parent.destroy();
    child.destroy();
});

/**
 * INCOERENZA 94 (test/docs/INCOERENZE.md): il destroy ferma anche i callback `wait` in coda sulle prop di uno store
 * collegato. La voce in `waitMap` è sotto l'id dello store che possiede la prop.
 */
test('destroy del parent con un wait in coda su una prop del child: il callback non gira, quello del child sì', async () => {
    const child = mobStore({ c: 0 });
    const parent = mobStore({ p: 0 });
    parent.bindStore(child);
    /** @type {string[]} */
    const calls = [];
    parent.watch('c', (value) => calls.push(`parent:${value}`), {
        wait: true,
    });
    child.watch('c', (value) => calls.push(`child:${value}`), { wait: true });

    child.set('c', 1);
    parent.destroy();
    child.set('c', 2);
    await nextLoop(2);
    assert.deepEqual(calls, ['child:2']);
    child.destroy();
});

test('due parent con un wait sulla stessa prop del child: il destroy di uno non ferma l altro', async () => {
    const child = mobStore({ c: 0 });
    const first = mobStore({ a: 0 });
    const second = mobStore({ b: 0 });
    first.bindStore(child);
    second.bindStore(child);
    /** @type {string[]} */
    const calls = [];
    first.watch('c', (value) => calls.push(`first:${value}`), { wait: true });
    second.watch('c', (value) => calls.push(`second:${value}`), {
        wait: true,
    });

    child.set('c', 1);
    first.destroy();
    await nextLoop();
    assert.deepEqual(calls, ['second:1']);
    second.destroy();
    child.destroy();
});

test('unsubscribe normale di un wait su una prop del child: il callback già in coda gira (regola invariata)', async () => {
    const child = mobStore({ c: 0 });
    const parent = mobStore({ p: 0 });
    parent.bindStore(child);
    /** @type {number[]} */
    const calls = [];
    const unwatch = parent.watch('c', (value) => calls.push(value), {
        wait: true,
    });

    child.set('c', 1);
    unwatch();
    await nextLoop();
    assert.deepEqual(calls, [1]);

    child.set('c', 2);
    await nextLoop();
    assert.deepEqual(calls, [1], 'dal cambio successivo non scatta più');
    parent.destroy();
    child.destroy();
});

test('destroy del parent dentro un callback wait dello stesso giro: i callback successivi del giro girano comunque', async () => {
    const child = mobStore({ c: 0 });
    const parent = mobStore({ p: 0 });
    parent.bindStore(child);
    /** @type {string[]} */
    const calls = [];
    child.watch(
        'c',
        () => {
            calls.push('destroy');
            parent.destroy();
        },
        { wait: true }
    );
    parent.watch('c', (value) => calls.push(`parent:${value}`), {
        wait: true,
    });

    child.set('c', 1);
    await nextLoop();
    assert.deepEqual(calls, ['destroy', 'parent:1']);
    child.destroy();
});

/**
 * INCOERENZA 97 (test/docs/INCOERENZE.md): uno store distrutto non ha più un record, il legame lascerebbe un id morto.
 */
test('bindStore di uno store già distrutto: warning, nessun legame', (t) => {
    const warnings = captureConsole(t);
    const parent = mobStore({ a: 0 });
    const child = mobStore({ b: 1 });
    child.destroy();

    parent.bindStore(child);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /destroyed/);
    assert.deepEqual(mapSnapshot(parent), emptySnapshot());

    parent.bindStore(child);
    assert.equal(warnings.length, 2);
    assert.match(warnings[1], /destroyed/, 'non "binded more than once"');
    parent.destroy();
});

test('bindStore di un array con uno store vivo e uno distrutto: warning, nessuno dei due è legato', (t) => {
    const warnings = captureConsole(t);
    const parent = mobStore({ a: 0 });
    const alive = mobStore({ b: 1 });
    const dead = mobStore({ c: 2 });
    dead.destroy();

    parent.bindStore([alive, dead]);
    assert.equal(warnings.length, 1);
    assert.deepEqual(mapSnapshot(parent), emptySnapshot());
    assert.deepEqual(mapSnapshot(alive), emptySnapshot());

    parent.bindStore(alive);
    assert.equal(warnings.length, 1, 'lo store vivo si può ancora legare');
    assert.equal(parent.getProp('b'), 1);
    parent.destroy();
    alive.destroy();
});
