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
    store.emit('count');
    assert.deepEqual(await store.emitAsync('count'), { success: false });
    store.destroy();
});

test('un proxi ottenuto prima del destroy non legge più nulla', () => {
    const store = mobStore({ count: 3 });
    const proxi = store.getProxi();
    store.destroy();
    assert.equal(proxi.count, undefined);
    assert.equal('count' in proxi, false);
});

/**
 * INCOERENZA 95 (test/docs/INCOERENZE.md): la trap `set` restituiva `false` senza record → `TypeError` nei moduli ES.
 */
test('scrittura via proxi dopo il destroy: ignorata, nessun TypeError e nessun warning, con i tre proxi', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 3 });
    const proxies = [
        store.getProxi(),
        store.getSelfProxi(),
        store.getBoundedProxi(),
    ];
    store.destroy();

    for (const proxi of proxies) {
        assert.doesNotThrow(() => {
            proxi.count = 5;
        });
        assert.equal(proxi.count, undefined);
    }

    assert.equal(warnings.length, 0);
});

test('proxi di uno store vivo: prop inesistente e target di un computed lanciano ancora TypeError con warning', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 1, double: 0 });
    const proxi = store.getProxi();
    store.computed('double', ({ count }) => count * 2, ['count']);

    assert.throws(() => {
        proxi.missing = 1;
    }, TypeError);
    assert.throws(() => {
        proxi.double = 1;
    }, TypeError);
    assert.equal(warnings.length, 2);
    store.destroy();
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

/**
 * INCOERENZA 93 (test/docs/INCOERENZE.md): un errore in un callback del loop successivo non blocca gli altri store.
 *
 * L'errore non è intercettato: arriva a `uncaughtException`. Il test sostituisce i listener del processo per la sua
 * durata, altrimenti il runner lo conterebbe come fallimento.
 *
 * @returns {{ errors: string[]; restore: () => void }}
 */
const captureUncaught = () => {
    /** @type {string[]} */
    const errors = [];
    const previous = process.listeners('uncaughtException');
    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', (error) => errors.push(error.message));

    return {
        errors,
        restore: () => {
            process.removeAllListeners('uncaughtException');
            for (const listener of previous)
                process.on('uncaughtException', listener);
        },
    };
};

test('errore in un watcher wait: computed e wait degli altri store girano al loop dopo e restano attivi', async () => {
    const { errors, restore } = captureUncaught();
    const a = mobStore({ x: 0 });
    const b = mobStore({ n: 1, double: 0 });
    const c = mobStore({ y: 0 });
    b.computed('double', ({ n }) => n * 2, ['n']);
    await nextLoop(2);

    const waitCalls = [];
    c.watch('y', (value) => waitCalls.push(value), { wait: true });
    a.watch(
        'x',
        () => {
            throw new Error('boom');
        },
        { wait: true }
    );

    a.set('x', 1);
    b.set('n', 5);
    c.set('y', 1);
    await nextLoop(2);
    assert.deepEqual(errors, ['boom'], 'errore non intercettato');
    assert.equal(b.getProp('double'), 10, 'computed di un altro store');
    assert.deepEqual(waitCalls, [1], 'wait di un altro store');

    b.set('n', 7);
    c.set('y', 2);
    await nextLoop();
    assert.equal(b.getProp('double'), 14);
    assert.deepEqual(waitCalls, [1, 2]);

    restore();
    for (const store of [a, b, c]) store.destroy();
});

test('errore nella funzione di un computed: i computed dello store e degli altri store restano attivi', async () => {
    const { errors, restore } = captureUncaught();
    const a = mobStore({ n: 1, double: 0, other: 0, otherPlus: 0 });
    const b = mobStore({ n: 1, double: 0 });
    let shouldThrow = false;
    a.computed(
        'double',
        ({ n }) => {
            if (shouldThrow) throw new Error('boom');
            return n * 2;
        },
        ['n']
    );
    a.computed('otherPlus', ({ other }) => other + 1, ['other']);
    b.computed('double', ({ n }) => n * 2, ['n']);
    await nextLoop(2);

    shouldThrow = true;
    a.set('n', 2);
    b.set('n', 2);
    await nextLoop(2);
    assert.deepEqual(errors, ['boom']);
    assert.equal(
        a.getProp('double'),
        2,
        'il ricalcolo che ha lanciato è perso'
    );
    assert.equal(b.getProp('double'), 4, 'computed di un altro store');

    shouldThrow = false;
    a.set('n', 3);
    a.set('other', 10);
    b.set('n', 3);
    await nextLoop();
    assert.equal(a.getProp('double'), 6, 'il cambio successivo ricalcola');
    assert.equal(a.getProp('otherPlus'), 11);
    assert.equal(b.getProp('double'), 6);

    restore();
    a.destroy();
    b.destroy();
});
