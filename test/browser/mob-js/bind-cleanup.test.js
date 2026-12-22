/**
 * Pulizia dei watcher di bindEffect/bindText/bindObject su nodi NATIVI dentro repeat/invalidate. Gira NEL BROWSER.
 *
 * Caso non esplicitato nella doc: i tre moduli registrano i watcher sullo store del componente che li dichiara
 * (`watchById(parentId, …)`). Un nodo nativo rimosso da un repeat/invalidate non distrugge nessuno store: il watcher
 * si scollega solo quando scatta e trova il nodo staccato (`!isConnected`). Per questo ogni modulo osserva a forza
 * anche le prop del repeat/invalidate del componente (`getRepeaterObservedByComponentid`,
 * `getInvalidateObservedByComponentid` in `modules/{bind-effect,bind-text,bind-object}/index.js`): la rimozione
 * stessa fa scattare il watcher. Senza, un bind che osserva solo `flag` resta vivo finché `flag` non cambia.
 *
 * Il test conta i watcher in `watcherByProp` dello store del componente host (non visibile da `MobJsInternal`, quindi
 * fuori da `memory.test.js`) e non tocca mai `flag`/`label`: le size devono tornare quelle di riferimento solo per
 * effetto della rimozione dei nodi.
 *
 * Spec: modules/bind-effect/index.js:238, modules/bind-text/index.js:196, modules/bind-object/index.js:171;
 * test/docs/MOB-JS.md §7 "Ciclo di vita e memoria".
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { storeMap } from '../../../src/js/mob/mob-core/store/store-map.js';
import {
    afterEach,
    test,
    eq,
    ok,
    settle,
    done,
} from '../../infra/browser-harness.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp } from '../../infra/mob-js-app.js';

/** @type {Record<string, any>} */
const hosts = {};

/**
 * Watcher registrati per prop nello store del componente.
 *
 * @param {any} params - Parametri del componente (serve `id`).
 * @returns {Record<string, number>}
 */
const watchers = (params) => {
    const store = MobJsInternal.componentMap.get(params.id)?.state;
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

/**
 * Nodo nativo con i tre moduli, nessuno dei quali osserva la prop del repeat/invalidate:
 * - bindEffect con observe esplicito su `flag`;
 * - bindText su `label`;
 * - bindObject con observe esplicito su `label`;
 * - bindObject che non legge stato (solo `value`, es. `current.value` del repeat).
 *
 * @param {any} params
 * @param {() => string} value
 */
const nativeNode = ({ bindEffect, bindText, bindObject, getProxi }, value) => {
    const proxi = getProxi();
    return htmlObject({
        tag: 'li',
        className: 'leak-node',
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
            { tag: 'span', content: bindObject`${value}` },
        ],
    });
};

/** @param {string} id */
const item = (id) => ({ id, label: id.toUpperCase() });

/**
 * @param {string} tag
 * @param {(params: any) => any} content
 */
const createHost = (tag, content) =>
    MobJs.createComponent({
        tag,
        component: (params) => {
            hosts[tag] = params;
            return htmlObject({ className: tag, content: content(params) });
        },
        state: {
            items: {
                __value: ['a', 'b', 'c'].map(item),
                __type: Array,
            },
            groups: {
                __value: [{ id: 'g1' }, { id: 'g2' }],
                __type: Array,
            },
            children: { __value: ['x', 'y'], __type: Array },
            flag: { __value: false, __type: Boolean },
            label: { __value: 'L', __type: String },
        },
    });

const Keyed = createHost('test-cleanup-keyed', (params) =>
    params.repeat({
        observe: 'items',
        key: 'id',
        render: ({ current }) => nativeNode(params, () => current.value.label),
    })
);

const Unkeyed = createHost('test-cleanup-unkeyed', (params) =>
    params.repeat({
        observe: 'items',
        render: ({ current }) => nativeNode(params, () => current.value.label),
    })
);

const Clean = createHost('test-cleanup-clean', (params) =>
    params.repeat({
        observe: 'items',
        clean: true,
        render: ({ current }) => nativeNode(params, () => current.value.label),
    })
);

/**
 * Il repeat interno sta in un wrapper (`.children`), non direttamente nella root dell'item esterno: senza wrapper il
 * repeat interno non viene distrutto (INCOERENZA 27, test `todo` in fondo al file) e lo scenario misurerebbe quello.
 */
const Nested = createHost('test-cleanup-nested', (params) =>
    params.repeat({
        observe: 'groups',
        key: 'id',
        render: ({ current }) =>
            htmlObject({
                className: 'group',
                content: {
                    className: 'children',
                    content: params.repeat({
                        observe: 'children',
                        render: ({ current: child }) =>
                            nativeNode(
                                params,
                                () => `${current.value.id}-${child.value}`
                            ),
                    }),
                },
            }),
    })
);

/**
 * INCOERENZA 27: modulo interno (repeat o invalidate) contenuto DIRETTAMENTE nella root dell'item del repeat esterno,
 * nessun bind. Host separati, uno per forma.
 *
 * Con `withComponent` la root dell'item contiene anche un componente: la rimozione passa dal ramo "componenti" di
 * add-with-key/add-without-key (`repeaterInnerWrap` = root dell'item) invece che da quello dei nodi nativi.
 *
 * @param {string} tag
 * @param {{ key?: string; inner: 'repeat' | 'invalidate'; withComponent?: boolean }} options
 */
const createDirectNestedHost = (tag, { key, inner, withComponent = false }) =>
    createHost(tag, (params) =>
        params.repeat({
            observe: 'groups',
            ...(key ? { key } : {}),
            render: ({ current }) =>
                htmlObject({
                    className: 'group',
                    content: [
                        ...(withComponent ? [{ component: Leaf }] : []),
                        inner === 'repeat'
                            ? params.repeat({
                                  observe: 'children',
                                  render: ({ current: child }) =>
                                      htmlObject({
                                          tag: 'span',
                                          className: 'leak-node',
                                          content: `${current.value.id}-${child.value}`,
                                      }),
                              })
                            : params.invalidate({
                                  observe: ['children'],
                                  render: () =>
                                      htmlObject({
                                          content: params
                                              .getState()
                                              .children.map(
                                                  (
                                                      /** @type {string} */ child
                                                  ) => ({
                                                      tag: 'span',
                                                      className: 'leak-node',
                                                      content: `${current.value.id}-${child}`,
                                                  })
                                              ),
                                      }),
                              }),
                    ],
                }),
        })
    );

const Leaf = MobJs.createComponent({
    tag: 'test-cleanup-leaf',
    component: () => htmlObject({ className: 'leaf', content: 'leaf' }),
});

const DirectKeyed = createDirectNestedHost('test-direct-keyed', {
    key: 'id',
    inner: 'repeat',
});
const DirectUnkeyed = createDirectNestedHost('test-direct-unkeyed', {
    inner: 'repeat',
});
const DirectInvalidate = createDirectNestedHost('test-direct-invalidate', {
    key: 'id',
    inner: 'invalidate',
});
const DirectKeyedComponent = createDirectNestedHost(
    'test-direct-keyed-component',
    { key: 'id', inner: 'repeat', withComponent: true }
);
const DirectUnkeyedComponent = createDirectNestedHost(
    'test-direct-unkeyed-component',
    { inner: 'repeat', withComponent: true }
);

const Invalidated = createHost('test-cleanup-invalidate', (params) =>
    params.invalidate({
        observe: ['items'],
        render: () =>
            htmlObject({
                tag: 'ul',
                content: params
                    .getState()
                    .items.map((/** @type {any} */ value) =>
                        nativeNode(params, () => value.label)
                    ),
            }),
    })
);

await mountApp({
    components: [
        Keyed,
        Unkeyed,
        Clean,
        Nested,
        Invalidated,
        DirectKeyed,
        DirectUnkeyed,
        DirectInvalidate,
        DirectKeyedComponent,
        DirectUnkeyedComponent,
        Leaf,
    ],
    layout: () =>
        htmlObject({
            content: [
                { component: Keyed },
                { component: Unkeyed },
                { component: Clean },
                { component: Nested },
                { component: Invalidated },
                { component: DirectKeyed },
                { component: DirectUnkeyed },
                { component: DirectInvalidate },
                { component: DirectKeyedComponent },
                { component: DirectUnkeyedComponent },
            ],
        }),
});

/**
 * Gli host `withComponent` mettono un componente accanto al repeat interno nella root dell'item: contenitore non
 * dedicato (contro repeat.json), voluto per coprire il ramo "componenti" dell'INCOERENZA 27.
 */
const modulesCheck = {
    sharedContainerScopes: [
        'test-direct-keyed-component',
        'test-direct-unkeyed-component',
    ],
};

afterEach(() => assertModulesConsistent(modulesCheck));

/**
 * Scenario: riferimento a lista corta e vuota, poi lista lunga → corta → vuota (due giri). Dopo ogni rimozione i
 * watcher tornano quelli di riferimento, senza che `flag`/`label` cambino mai.
 *
 * @param {object} params
 * @param {string} params.tag
 * @param {string} params.prop - Stato osservato dal repeat/invalidate esterno.
 * @param {any[]} params.many
 * @param {any[]} params.few
 * @param {number} [params.nodesPerEntry] - Nodi `.leak-node` per voce (nested: figli per gruppo).
 * @param {string[]} [params.grow] - Prop i cui watcher devono crescere a lista piena (controllo che si misuri
 *   qualcosa).
 */
const scenario = async ({
    tag,
    prop,
    many,
    few,
    nodesPerEntry = 1,
    grow = ['flag', 'label'],
}) => {
    const host = hosts[tag];
    const root = /** @type {HTMLElement} */ (document.querySelector(`.${tag}`));

    /** @param {any[]} list */
    const set = async (list) => {
        host.setState(prop, list);
        await settle();
        await assertModulesConsistent(modulesCheck);
        eq(
            root.querySelectorAll('.leak-node').length,
            list.length * nodesPerEntry,
            `nodi renderizzati (${list.length} voci)`
        );
    };

    await set(few);
    const fewRef = watchers(host);
    await set([]);
    const emptyRef = watchers(host);

    for (let round = 0; round < 2; round++) {
        await set(many);
        const loaded = watchers(host);
        for (const name of grow) {
            ok(
                (loaded[name] ?? 0) > (emptyRef[name] ?? 0),
                `watcher su ${name} registrati a lista piena (${emptyRef[name] ?? 0} → ${loaded[name] ?? 0})`
            );
        }
        await set(few);
        sameCounts(watchers(host), fewRef, `giro ${round}, lista corta`);
        await set([]);
        sameCounts(watchers(host), emptyRef, `giro ${round}, lista vuota`);
    }

    eq(host.getState().flag, false, 'flag mai modificato');
    eq(host.getState().label, 'L', 'label mai modificato');
};

const many = ['a', 'b', 'c', 'd', 'e'].map(item);

await test('repeat con key: rimozione in mezzo e svuotamento scollegano i watcher dei nodi rimossi', () =>
    scenario({
        tag: 'test-cleanup-keyed',
        prop: 'items',
        many,
        few: [item('b'), item('d')],
    }));

await test('repeat senza key: rimozione in coda e svuotamento scollegano i watcher dei nodi rimossi', () =>
    scenario({
        tag: 'test-cleanup-unkeyed',
        prop: 'items',
        many,
        few: [item('a'), item('b')],
    }));

await test('repeat con clean: true: i watcher dei nodi ricreati non si accumulano', () =>
    scenario({
        tag: 'test-cleanup-clean',
        prop: 'items',
        many,
        few: [item('a'), item('b')],
    }));

await test('repeat annidati: l’esterno che rimuove un gruppo scollega i watcher dei nodi dell’interno', () =>
    scenario({
        tag: 'test-cleanup-nested',
        prop: 'groups',
        many: [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }, { id: 'g4' }],
        few: [{ id: 'g2' }],
        nodesPerEntry: 2,
    }));

await test('invalidate: i watcher dei nodi del render precedente si scollegano al re-render', () =>
    scenario({
        tag: 'test-cleanup-invalidate',
        prop: 'items',
        many,
        few: [item('a'), item('b')],
    }));

/**
 * INCOERENZA 27 (corretta): modulo annidato direttamente nella root dell'item del repeat esterno, distrutto con
 * l'item. Prima della correzione il modulo interno restava vivo (watcher su `children` e voce in `repeatIdsMap` per
 * ogni item rimosso).
 */
const groupsMany = [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }, { id: 'g4' }];
const groupsFew = [{ id: 'g2' }];

/** @type {[string, string, any[]][]} */
const directCases = [
    [
        'repeat con key, repeat interno direttamente nella root dell’item',
        'test-direct-keyed',
        groupsFew,
    ],
    [
        'repeat senza key, repeat interno direttamente nella root dell’item',
        'test-direct-unkeyed',
        [{ id: 'g1' }],
    ],
    [
        'repeat con key, invalidate direttamente nella root dell’item',
        'test-direct-invalidate',
        groupsFew,
    ],
    [
        'repeat con key, componente e repeat interno direttamente nella root dell’item',
        'test-direct-keyed-component',
        groupsFew,
    ],
    [
        'repeat senza key, componente e repeat interno direttamente nella root dell’item',
        'test-direct-unkeyed-component',
        [{ id: 'g1' }],
    ],
];

for (const [name, tag, few] of directCases) {
    await test(`${name}: la rimozione del gruppo distrugge il modulo interno`, () =>
        scenario({
            tag,
            prop: 'groups',
            many: groupsMany,
            few,
            nodesPerEntry: 2,
            grow: ['children'],
        }));
}

done();
