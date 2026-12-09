/**
 * Prop inesistente: ogni metodo avvisa ed esce in modo neutro, con e senza store collegati.
 *
 * INCOERENZA 2 (src/js/todo/test-concept/INCOERENZE.md), corretta il 2026-12-09: prima `watch` era sempre
 * silenzioso e `getProp`/`emit`/`emitAsync` lo erano con `bindStore` (la ricerca negli store collegati proseguiva
 * con id `''`). Codice: store/store-watch.js, store-get.js, store-emit.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { storeMap } from '../../../../src/js/mob/mob-core/store/store-map.js';
import { captureConsole } from './helpers.js';

const SCENARIOS = {
    'senza bindStore': () => {
        const store = mobStore({ own: 1 });
        return { store, destroy: () => store.destroy() };
    },
    'con bindStore': () => {
        const child = mobStore({ childProp: 1 });
        const store = mobStore({ own: 1 });
        store.bindStore(child);
        return {
            store,
            destroy: () => {
                store.destroy();
                child.destroy();
            },
        };
    },
};

const METHODS = [
    {
        name: 'watch',
        run: (store) => store.watch('missing', () => {}),
        check: (result) => assert.equal(typeof result, 'function'),
        message: "missing to watch doesn't exist",
    },
    {
        name: 'getProp',
        run: (store) => store.getProp('missing'),
        check: (result) => assert.equal(result, undefined),
        message: 'store.missing not exist',
    },
    {
        name: 'set',
        run: (store) => store.set('missing', 1),
        check: () => {},
        message: 'store.missing not exist',
    },
    {
        name: 'emit',
        run: (store) => store.emit('missing'),
        check: () => {},
        message: 'store.missing not exist',
    },
    {
        name: 'emitAsync',
        run: (store) => store.emitAsync('missing'),
        check: (result) => assert.deepEqual(result, { success: false }),
        message: 'store.missing not exist',
    },
];

for (const [scenario, create] of Object.entries(SCENARIOS)) {
    for (const { name, run, check, message } of METHODS) {
        test(`${name} su prop inesistente, ${scenario}: un warning e risultato neutro`, async (t) => {
            const warnings = captureConsole(t);
            const { store, destroy } = create();
            const result = await run(store);
            check(result);
            assert.equal(warnings.length, 1, warnings.join('\n'));
            assert.ok(warnings[0].includes(message), warnings[0]);
            destroy();
        });
    }
}

test('con bindStore le prop esistenti (proprie e collegate) non danno warning', async (t) => {
    const warnings = captureConsole(t);
    const { store, destroy } = SCENARIOS['con bindStore']();
    for (const prop of ['own', 'childProp']) {
        store.watch(prop, () => {})();
        store.getProp(prop);
        store.emit(prop);
        assert.deepEqual(await store.emitAsync(prop), { success: true });
    }
    assert.deepEqual(warnings, []);
    destroy();
});

for (const [scenario, create] of Object.entries(SCENARIOS)) {
    test(`watch su prop inesistente, ${scenario}: nessun unsubscribe accumulato nello stato`, (t) => {
        captureConsole(t);
        const { store, destroy } = create();
        for (let i = 0; i < 3; i++) store.watch('missing', () => {});
        assert.equal(
            storeMap.get(store.getId()).unsubscribeBindInstance.length,
            0
        );
        destroy();
    });
}
