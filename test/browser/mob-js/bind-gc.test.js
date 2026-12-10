/**
 * bindEffect/bindText/bindObject su nodi nativi dentro un repeat: il nodo rimosso viene raccolto dal GC prima che il
 * watcher controlli `isConnected`. Gira NEL BROWSER, con `globalThis.gc` (`--js-flags=--expose-gc`, browser-runner).
 *
 * I tre moduli tengono il nodo in una `WeakRef`. Prima della correzione (INCOERENZA 28) si scollegavano con
 * `if (ref?.deref() && !ref.deref()?.isConnected)`: se il GC aveva già raccolto il nodo, `deref()` era `undefined`, la
 * condizione falsa e l'unsubscribe non arrivava più (watcher nello store fino alla distruzione del componente). Ora
 * `if (!ref?.deref()?.isConnected)`: staccato o raccolto.
 *
 * La finestra va dalla rimozione al controllo: per bindEffect i microtask dopo il tick di repeat/invalidate, per
 * bindText/bindObject anche `useNextLoop` → `useFrame`. Solo un GC major la chiude: con `gc({ type: 'minor' })` i
 * nodi restano (sonda 2026-12-10). Il test forza il GC in due punti della finestra e verifica prima che i nodi siano
 * davvero stati raccolti (altrimenti il test non misurerebbe nulla).
 *
 * Spec: modules/{bind-effetc,bind-text,bind-object}/index.js; test/docs/INCOERENZE.md §28.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { storeMap } from '../../../src/js/mob/mob-core/store/store-map.js';
import { test, ok, settle, frames, done } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

const gc = /** @type {any} */ (globalThis).gc;

/** @type {any} */
let host;

/**
 * Watcher registrati per prop nello store del componente host.
 *
 * @returns {Record<string, number>}
 */
const watchers = () => {
    const store = MobJsInternal.componentMap.get(host.id)?.state;
    const state = storeMap.get(store.getId());
    /** @type {Record<string, number>} */
    const counts = {};
    for (const [prop, map] of state.watcherByProp) counts[prop] = map.size;
    return counts;
};

/**
 * @param {Record<string, number>} actual
 * @param {Record<string, number>} expected
 * @param {string} label
 */
const sameCounts = (actual, expected, label) => {
    const diff = Object.keys({ ...actual, ...expected })
        .filter((key) => (actual[key] ?? 0) !== (expected[key] ?? 0))
        .map((key) => `${key}: ${expected[key] ?? 0} → ${actual[key] ?? 0}`);
    if (diff.length > 0)
        throw new Error(`${label}, watcher diversi:\n${diff.join('\n')}`);
};

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

/** @param {string} id */
const item = (id) => ({ id });

const Host = MobJs.createComponent({
    tag: 'test-bind-gc',
    component: (params) => {
        host = params;
        const { repeat, bindEffect, bindText, bindObject, getProxi } = params;
        const proxi = getProxi();
        return htmlObject({
            className: 'bind-gc',
            content: repeat({
                observe: 'items',
                key: 'id',
                render: () =>
                    htmlObject({
                        tag: 'li',
                        className: 'gc-node',
                        modules: bindEffect({
                            observe: ['flag'],
                            toggleClass: { on: () => proxi.flag },
                        }),
                        content: [
                            { tag: 'span', content: bindText`${'label'}` },
                            {
                                tag: 'span',
                                content: bindObject`${{ observe: 'label', value: () => proxi.label }}`,
                            },
                        ],
                    }),
            }),
        });
    },
    state: {
        items: { __value: [item('a')], __type: Array },
        flag: { __value: false, __type: Boolean },
        label: { __value: 'L', __type: String },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

/** Watcher con un solo nodo, senza GC: riferimento. */
const reference = watchers();

await test('gc esposto nella pagina (browser-runner: --js-flags=--expose-gc)', () => {
    ok(typeof gc === 'function', 'globalThis.gc');
});

/** @type {[string, () => Promise<void>][]} */
const moments = [
    ['subito dopo il tick di MobJs', async () => {}],
    ['un task dopo il tick (finestra di bindText/bindObject)', nextTask],
];

for (const [name, wait] of moments) {
    await test(`nodi rimossi dal repeat raccolti dal GC ${name}: i watcher si scollegano comunque`, async () => {
        host.setState('items', ['a', 'b', 'c'].map(item));
        await settle();

        const removed = [...document.querySelectorAll('.gc-node')]
            .slice(1)
            .map((element) => new WeakRef(element));

        host.setState('items', [item('a')]);
        await MobJs.tick();
        await wait();
        gc();
        await settle();
        await frames(2);

        // Precondizione: senza nodi raccolti il test non misura nulla.
        await nextTask();
        gc();
        ok(
            removed.every((ref) => ref.deref() === undefined),
            'nodi rimossi raccolti dal GC'
        );

        // Scollegati già dalla rimozione (osservazione forzata di `items`).
        sameCounts(watchers(), reference, 'dopo la rimozione');

        // Prima della correzione un watcher con il nodo raccolto non si scollegava più nemmeno qui.
        host.setState('flag', !host.getState().flag);
        host.setState('label', `${host.getState().label}x`);
        await settle();
        await frames(2);
        sameCounts(watchers(), reference, 'dopo il cambio di flag/label');
    });
}

done();
