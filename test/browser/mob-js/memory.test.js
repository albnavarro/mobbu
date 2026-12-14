/**
 * Memoria: le strutture interne di MobJs (`MobJsInternal`) tornano alla size iniziale dopo un cambio rotta, dopo un
 * repeat svuotato, dopo un invalidate ridisegnato e dopo `remove`. Gira NEL BROWSER.
 *
 * Schema (MOB-JS.md §5): misurare le size → montare/smontare → settle() → stesse size. Le WeakMap (es.
 * `eventDelegationMap`) non hanno size e restano fuori.
 *
 * Spec: docs/data/mob-js/{memory-management,remove,repeat,invalidate,routing}.json, mob-js/doc/README.md §Memoria;
 * test/docs/MOB-JS.md §5, §7 "Ciclo di vita e memoria".
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import {
    afterEach,
    test,
    eq,
    ok,
    settle,
    done,
} from '../../infra/browser-harness.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp, navigate } from '../../infra/mob-js-app.js';

/**
 * Registri degli eventi delegati: potati solo alla fine di un parse (`cleanDelegateEvent`), quindi dopo un `remove`
 * senza parse restano pieni fino al parse successivo. Coperti da `delegate-registry.test.js`.
 */
const LAZY_REGISTRIES = new Set([
    'eventTargetRefs',
    'activeHandlers',
    'eventRegistered',
]);

/**
 * Size di tutte le Map/Set esportate da MobJsInternal (tranne `LAZY_REGISTRIES`), più i contatori di
 * repeat/invalidate attivi.
 *
 * @returns {Record<string, number>}
 */
const snapshot = () => {
    /** @type {Record<string, number>} */
    const sizes = {};
    for (const [name, value] of Object.entries(MobJsInternal)) {
        if (LAZY_REGISTRIES.has(name)) continue;
        if (value instanceof Map || value instanceof Set)
            sizes[name] = value.size;
    }
    sizes.activeRepeater = MobJsInternal.getNumberOfActiveRepeater();
    sizes.activeInvalidate = MobJsInternal.getNumberOfActiveInvalidate();
    sizes.slotPlaceholderSize = MobJsInternal.getSlotPlaceholderSize();
    return sizes;
};

/**
 * Confronta due snapshot e lancia con l'elenco delle differenze.
 *
 * @param {Record<string, number>} actual
 * @param {Record<string, number>} expected
 */
const sameSizes = (actual, expected) => {
    const diff = Object.keys({ ...actual, ...expected })
        .filter((key) => actual[key] !== expected[key])
        .map((key) => `${key}: ${expected[key]} → ${actual[key]}`);
    if (diff.length > 0) throw new Error(`size diverse:\n${diff.join('\n')}`);
};

/** @type {Record<string, any>} */
let heavy = {};

const Card = MobJs.createComponent({
    tag: 'test-memory-card',
    component: ({
        bindText,
        bindEffect,
        delegateEvents,
        getProxi,
        onMount,
        setRef,
    }) => {
        const proxi = getProxi();
        onMount(() => () => {});
        return htmlObject({
            className: 'card',
            modules: [
                bindEffect({ toggleClass: { active: () => proxi.active } }),
                delegateEvents({ click: () => {} }),
                setRef('cardRoot'),
            ],
            content: bindText`${'label'}`,
        });
    },
    props: {
        label: { __value: '', __type: String },
        active: { __value: false, __type: Boolean },
    },
});

const Layout = MobJs.createComponent({
    tag: 'test-memory-layout',
    component: () =>
        htmlObject({
            className: 'layout',
            content: [
                { tag: 'mobjs-slot', attributes: { name: 'main' } },
                { tag: 'mobjs-slot' },
            ],
        }),
});

const Heavy = MobJs.createComponent({
    tag: 'test-memory-heavy',
    component: (params) => {
        heavy = params;
        const {
            repeat,
            invalidate,
            bindProps,
            bindEvents,
            bindObject,
            staticProps,
            getProxi,
            getState,
        } = params;
        const proxi = getProxi();

        /** @param {{ current: any }} args */
        const card = ({ current }) =>
            htmlObject({
                component: Card,
                modules: [
                    bindProps(() => ({
                        label: current.value.label,
                        active: proxi.active,
                    })),
                    bindEvents({ click: () => {} }),
                ],
            });

        return htmlObject({
            className: 'heavy',
            content: [
                {
                    className: 'keyed',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: card,
                    }),
                },
                {
                    className: 'unkeyed',
                    content: repeat({ observe: 'items', render: card }),
                },
                {
                    className: 'native',
                    content: repeat({
                        observe: 'items',
                        render: ({ current }) =>
                            htmlObject({
                                tag: 'span',
                                content: bindObject`${() => current.value.label}`,
                            }),
                    }),
                },
                {
                    className: 'invalidated',
                    content: invalidate({
                        observe: ['items'],
                        render: () =>
                            htmlObject({
                                content: getState().items.map(
                                    (/** @type {any} */ item) => ({
                                        component: Card,
                                        modules: staticProps({
                                            label: item.label,
                                        }),
                                    })
                                ),
                            }),
                    }),
                },
                {
                    component: Layout,
                    content: [
                        {
                            component: Card,
                            slotPosition: 'main',
                            modules: bindProps(() => ({
                                active: proxi.active,
                            })),
                        },
                        {
                            component: Card,
                            modules: staticProps({ label: 'unnamed' }),
                        },
                    ],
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
        active: { __value: false, __type: Boolean },
    },
});

await mountApp({
    components: [Heavy],
    routes: [
        {
            hash: 'home',
            layout: () => htmlObject({ className: 'home', content: 'home' }),
            props: {},
        },
        {
            hash: 'heavy',
            layout: () => htmlObject({ component: Heavy }),
            props: {},
        },
        { hash: 'pageNotFound', layout: () => '404', props: {} },
    ],
    options: { pageNotFound: 'pageNotFound' },
});

afterEach(assertModulesConsistent);

const initial = snapshot();

await test('la pagina pesante alloca strutture (controllo che lo snapshot misuri qualcosa)', async () => {
    await navigate('heavy');
    ok(document.querySelector('.heavy'), 'pagina montata');
    const loaded = snapshot();
    ok(
        loaded.componentMap > initial.componentMap,
        `componentMap ${initial.componentMap} → ${loaded.componentMap}`
    );
    ok(loaded.activeRepeater > initial.activeRepeater, 'repeat attivi');
    ok(loaded.activeInvalidate > initial.activeInvalidate, 'invalidate attivi');
});

await test('cambio rotta: tutte le size tornano a quelle iniziali', async () => {
    await navigate('home');
    sameSizes(snapshot(), initial);
});

await test('andata e ritorno ripetuti: nessun accumulo', async () => {
    for (let i = 0; i < 3; i++) {
        await navigate('heavy');
        await navigate('home');
    }
    sameSizes(snapshot(), initial);
});

/** @param {{ id: string; label: string }[]} items */
const setItems = async (items) => {
    heavy.setState('items', items);
    await settle();
    await assertModulesConsistent();
};

await test('repeat svuotato e ripopolato: size tornano a quelle della prima lista vuota', async () => {
    await navigate('heavy');
    await setItems([]);
    const empty = snapshot();
    await setItems([
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
        { id: 'z', label: 'Z' },
        { id: 'w', label: 'W' },
    ]);
    ok(snapshot().componentMap > empty.componentMap, 'lista popolata');
    await setItems([]);
    sameSizes(snapshot(), empty);
});

await test('aggiornamenti ripetuti di repeat/invalidate (riordino, sostituzione): nessun accumulo', async () => {
    const list = [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
    ];
    await setItems(list);
    const reference = snapshot();
    for (let i = 0; i < 5; i++) {
        await setItems([...list].reverse());
        await setItems([{ id: 'n', label: 'N' }, ...list.slice(1)]);
        await setItems(list);
    }
    sameSizes(snapshot(), reference);
});

await test('bindProps verso i figli: aggiornamenti ripetuti non accumulano', async () => {
    const reference = snapshot();
    for (let i = 0; i < 5; i++) {
        heavy.setState('active', i % 2 === 0);
        await settle();
    }
    heavy.setState('active', false);
    await settle();
    sameSizes(snapshot(), reference);
});

await test('remove del componente pagina: size iniziali (come la rotta home)', async () => {
    heavy.remove();
    await settle();
    eq(document.querySelector('.heavy'), null);
    sameSizes(snapshot(), initial);
    await navigate('home');
    sameSizes(snapshot(), initial);
});

done();
