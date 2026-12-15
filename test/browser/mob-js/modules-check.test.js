/**
 * Il controllo di coerenza di repeat/invalidate (`test/infra/mob-js-modules-check.js`) vede davvero le incoerenze: su
 * un'app coerente non segnala nulla, poi ogni test corrompe un solo dato interno, verifica il messaggio atteso e
 * ripristina. Senza questi test un controllo che non controlla nulla resterebbe verde. Gira NEL BROWSER.
 *
 * Spec: test/docs/MOB-JS.md §5.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { test, eq, ok, settle, done } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import {
    assertModulesConsistent,
    checkModulesConsistency,
    PROXI_TOKEN_ATTR,
    repeatProxiRegistry,
    takeProxiCheckCount,
    trackRepeatProxi,
} from '../../infra/mob-js-modules-check.js';

const {
    componentMap,
    repeatIdsMap,
    repeatInstancesMap,
    invalidateIdsMap,
    invalidateInstancesMap,
} = MobJsInternal;

const Item = MobJs.createComponent({
    tag: 'test-check-item',
    component: ({ bindText }) =>
        htmlObject({ className: 'item', content: bindText`${'label'}` }),
    props: {
        label: { __value: '', __type: String },
        proxiToken: { __value: '', __type: String },
    },
});

/** @type {Record<string, any>} */
let p = {};

const Host = MobJs.createComponent({
    tag: 'test-check-host',
    component: (params) => {
        p = params;
        const { repeat, invalidate, bindProps, getState, staticProps } = params;
        return htmlObject({
            className: 'host',
            content: [
                {
                    className: 'keyed',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                component: Item,
                                modules: [
                                    staticProps({
                                        proxiToken: trackRepeatProxi(current),
                                    }),
                                    bindProps(() => ({
                                        label: current.value.label,
                                    })),
                                ],
                            }),
                    }),
                },
                {
                    className: 'native',
                    content: repeat({
                        observe: 'items',
                        render: ({ current }) =>
                            htmlObject({
                                tag: 'span',
                                className: 'native-item',
                                attributes: {
                                    [PROXI_TOKEN_ATTR]:
                                        trackRepeatProxi(current),
                                },
                                content: current.value.label,
                            }),
                    }),
                },
                {
                    className: 'invalidated',
                    content: invalidate({
                        observe: ['items', 'title'],
                        render: () =>
                            htmlObject({
                                tag: 'p',
                                content: `${getState().title}:${getState().items.length}`,
                            }),
                    }),
                },
            ],
        });
    },
    state: {
        items: {
            __value: [
                { id: 'a', label: 'A' },
                { id: 'b', label: 'B' },
                { id: 'c', label: 'C' },
            ],
            __type: Array,
        },
        title: { __value: 't', __type: String },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

const hostId = /** @type {string} */ (
    [...componentMap].find(
        ([, item]) => item.componentName === 'test-check-host'
    )?.[0]
);

/**
 * Id dell'istanza di repeat con il contenitore indicato.
 *
 * @param {string} selector
 * @returns {string}
 */
const repeatIdOf = (selector) => {
    const element = document.querySelector(selector);
    const entry = [...repeatInstancesMap].find(
        ([, item]) => item.element === element
    );
    ok(entry, `repeat in ${selector}`);
    return /** @type {any} */ (entry)[0];
};

const keyedId = repeatIdOf('.keyed');
const nativeId = repeatIdOf('.native');
const invalidateId = /** @type {string} */ (
    [...invalidateInstancesMap].find(
        ([, item]) => item.element === document.querySelector('.invalidated')
    )?.[0]
);

/**
 * Sostituisce temporaneamente il valore di una chiave, esegue il controllo, ripristina.
 *
 * @param {Map<string, any>} map
 * @param {string} key
 * @param {(value: any) => any} change - Valore corrotto (riceve l'originale, non modificarlo).
 * @returns {string[]}
 */
const corrupt = (map, key, change) => {
    const had = map.has(key);
    const original = map.get(key);
    map.set(key, change(original));
    try {
        return checkModulesConsistency();
    } finally {
        if (had) {
            map.set(key, original);
        } else {
            map.delete(key);
        }
    }
};

/**
 * @param {string[]} problems
 * @param {string} fragment
 */
const reports = (problems, fragment) =>
    ok(
        problems.some((problem) => problem.includes(fragment)),
        `atteso "${fragment}" in:\n${problems.join('\n') || '(nessun problema)'}`
    );

await test('app coerente: nessun problema, e le strutture controllate sono popolate', async () => {
    await assertModulesConsistent();
    ok(hostId, 'host in componentMap');
    eq(repeatIdsMap.get(hostId)?.length, 2, 'due repeat nello scope');
    eq(invalidateIdsMap.get(hostId)?.length, 1, 'un invalidate nello scope');
    eq(repeatInstancesMap.get(keyedId).componentChildren.length, 3);
    eq(repeatInstancesMap.get(nativeId).nativeDOMChildren.length, 3);
    eq(repeatInstancesMap.get(nativeId).componentChildren.length, 0);
});

await test('repeatIdsMap: id senza istanza', () =>
    reports(
        corrupt(repeatIdsMap, hostId, (list) => [
            ...list,
            { repeatId: 'ghost' },
        ]),
        'ghost senza istanza'
    ));

await test('repeatIdsMap: id duplicato', () =>
    reports(
        corrupt(repeatIdsMap, hostId, (list) => [...list, list[0]]),
        'compare più volte'
    ));

await test('repeatIdsMap: istanza non registrata nell’array del suo scope', () =>
    reports(
        corrupt(repeatIdsMap, hostId, (list) =>
            list.filter((/** @type {any} */ item) => item.repeatId !== keyedId)
        ),
        `repeat ${keyedId}: scopeId ${hostId} ma registrato in repeatIdsMap[—]`
    ));

await test('repeatIdsMap: chiave di un componente non più vivo', () =>
    reports(
        corrupt(repeatIdsMap, 'dead-component', () => []),
        'chiave dead-component non è un componente vivo'
    ));

await test('repeatIdsMap/invalidateIdsMap: array vuoto di un componente vivo ammesso', () => {
    // Un componente che ha avuto moduli e ora non più: la chiave resta con [] finché il componente vive.
    const itemId = repeatInstancesMap.get(keyedId).componentChildren[0];
    eq(corrupt(repeatIdsMap, itemId, () => []).join('\n'), '');
    eq(corrupt(invalidateIdsMap, itemId, () => []).join('\n'), '');
});

await test('repeatInstancesMap: non inizializzato', () =>
    reports(
        corrupt(repeatInstancesMap, keyedId, (item) => ({
            ...item,
            initialized: false,
        })),
        `repeat ${keyedId}: non inizializzato`
    ));

await test('repeatInstancesMap/invalidateInstancesMap: host non consumato', () => {
    reports(
        corrupt(repeatInstancesMap, keyedId, (item) => ({
            ...item,
            host: document.createElement('mobjs-repeat'),
        })),
        `repeat ${keyedId}: host <mobjs-repeat> non consumato`
    );
    reports(
        corrupt(invalidateInstancesMap, invalidateId, (item) => ({
            ...item,
            host: document.createElement('mobjs-invalidate'),
        })),
        `invalidate ${invalidateId}: host <mobjs-invalidate> non consumato`
    );
});

await test('repeatInstancesMap: contenitore staccato dal DOM', () =>
    reports(
        corrupt(repeatInstancesMap, keyedId, (item) => ({
            ...item,
            element: document.createElement('div'),
        })),
        'contenitore staccato dal DOM'
    ));

await test('repeatInstancesMap: due moduli sullo stesso contenitore', () =>
    reports(
        corrupt(repeatInstancesMap, nativeId, (item) => ({
            ...item,
            element: repeatInstancesMap.get(keyedId).element,
        })),
        'condividono il contenitore'
    ));

await test('repeatInstancesMap: prop osservata inesistente', () =>
    reports(
        corrupt(repeatInstancesMap, keyedId, (item) => ({
            ...item,
            observed: 'missing',
        })),
        'prop osservata missing assente'
    ));

await test('componentChildren: id di un componente distrutto', () =>
    reports(
        corrupt(repeatInstancesMap, keyedId, (item) => ({
            ...item,
            componentChildren: [...item.componentChildren, 'dead-child'],
        })),
        'dead-child, non più in componentMap'
    ));

await test('componentChildren: componente del repeat mancante', () =>
    reports(
        corrupt(repeatInstancesMap, keyedId, (item) => ({
            ...item,
            componentChildren: item.componentChildren.slice(1),
        })),
        'assenti da componentChildren'
    ));

await test('currentData: voce in più rispetto al DOM e non derivata dallo stato', () => {
    const problems = corrupt(repeatInstancesMap, keyedId, (item) => ({
        ...item,
        currentData: [...item.currentData, { id: 'z', label: 'Z' }],
    }));
    reports(problems, '3 figli nel contenitore per 4 voci');
    reports(problems, 'non deriva dallo stato items');
});

await test('currentRepeaterState: indice diverso dalla posizione nel DOM', () => {
    const childId = repeatInstancesMap.get(keyedId).componentChildren[0];
    reports(
        corrupt(componentMap, childId, (item) => ({
            ...item,
            currentRepeaterState: {
                ...item.currentRepeaterState,
                index: 99,
            },
        })),
        'currentRepeaterState.index 99'
    );
});

await test('currentRepeaterState: valore diverso da currentData', () => {
    const childId = repeatInstancesMap.get(keyedId).componentChildren[0];
    reports(
        corrupt(componentMap, childId, (item) => ({
            ...item,
            currentRepeaterState: {
                ...item.currentRepeaterState,
                current: { id: 'a', label: 'old' },
            },
        })),
        '≠ currentData'
    );
});

await test('nativeDOMChildren: nodo staccato trattenuto', () =>
    reports(
        corrupt(repeatInstancesMap, nativeId, (item) => ({
            ...item,
            nativeDOMChildren: item.nativeDOMChildren.map(
                (/** @type {any} */ child, /** @type {number} */ index) =>
                    index === 0
                        ? { ...child, element: document.createElement('span') }
                        : child
            ),
        })),
        'nativeDOMChildren[0] non è il figlio 0'
    ));

await test('nativeDOMChildren: valore vecchio', () =>
    reports(
        corrupt(repeatInstancesMap, nativeId, (item) => ({
            ...item,
            nativeDOMChildren: item.nativeDOMChildren.map(
                (/** @type {any} */ child, /** @type {number} */ index) =>
                    index === 1 ? { ...child, value: { id: 'old' } } : child
            ),
        })),
        'nativeDOMChildren[1].value'
    ));

await test('invalidateIdsMap: id senza istanza', () =>
    reports(
        corrupt(invalidateIdsMap, hostId, (list) => [
            ...list,
            { invalidateId: 'ghost-invalidate' },
        ]),
        'ghost-invalidate senza istanza in invalidateInstancesMap'
    ));

await test('invalidateInstancesMap: unsubscribe non allineati a observed', () =>
    reports(
        corrupt(invalidateInstancesMap, invalidateId, (item) => ({
            ...item,
            unsubscribe: item.unsubscribe.slice(1),
        })),
        'unsubscribe 1 per 2 prop osservate'
    ));

await test('componentMap: componente con l’elemento staccato dal DOM', () =>
    reports(
        corrupt(componentMap, 'leaked', () => ({
            ...componentMap.get(hostId),
            element: document.createElement('div'),
            componentName: 'leaked-component',
        })),
        'componente leaked (leaked-component)'
    ));

/**
 * Sostituisce temporaneamente il proxi registrato per il token dell'item in posizione `position` del contenitore.
 *
 * @param {string} selector - Contenitore del repeat.
 * @param {number} position
 * @param {(proxi: Record<string, any>) => Record<string, any>} change
 * @returns {string[]}
 */
const corruptProxi = (selector, position, change) => {
    const root = /** @type {Element} */ (
        document.querySelector(selector)?.children[position]
    );
    const component = [...componentMap.values()].find(
        (item) => item.element === root
    );
    const token =
        root.getAttribute(PROXI_TOKEN_ATTR) ??
        component?.state.get().proxiToken;
    ok(token, `token dell'item ${position} in ${selector}`);
    const original = repeatProxiRegistry.get(token);
    repeatProxiRegistry.set(token, change(original));
    try {
        return checkModulesConsistency();
    } finally {
        repeatProxiRegistry.set(token, original);
    }
};

await test('proxi: tutti gli item tracciati confrontati', () => {
    takeProxiCheckCount();
    eq(checkModulesConsistency().join('\n'), '');
    eq(takeProxiCheckCount(), 6, '3 componenti + 3 nodi nativi');
});

await test('proxi: indice diverso dalla posizione dell’item', () =>
    reports(
        corruptProxi('.native', 1, (proxi) => ({
            value: proxi.value,
            index: 0,
        })),
        'item in posizione 1, proxi.index 0'
    ));

await test('proxi: valore diverso da currentData', () =>
    reports(
        corruptProxi('.native', 0, () => ({
            value: { id: 'a', label: 'old' },
            index: 0,
        })),
        'proxi.value {"id":"a","label":"old"} ≠ currentData'
    ));

await test('proxi ↔ currentRepeaterState del componente disallineati', () =>
    reports(
        corruptProxi('.keyed', 2, (proxi) => ({
            value: proxi.value,
            index: 1,
        })),
        'currentRepeaterState {"current":{"id":"c","label":"C"},"index":2} ≠ proxi'
    ));

await test('dopo i ripristini e un aggiornamento reale: di nuovo coerente', async () => {
    p.setState('items', [
        { id: 'c', label: 'C' },
        { id: 'a', label: 'A' },
    ]);
    await settle();
    await assertModulesConsistent();
    eq(repeatInstancesMap.get(keyedId).componentChildren.length, 2);
    eq(repeatInstancesMap.get(nativeId).nativeDOMChildren.length, 2);
});

done();
