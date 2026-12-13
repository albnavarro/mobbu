/**
 * Mappe di passaggio: a render concluso le strutture che MobJs usa per trasportare i dati utente dal parse
 * all'inizializzazione (bindEffect, bindText, bindProps, staticProps, delegateEvents, onMount, slot, code…) devono
 * essere VUOTE. Gira NEL BROWSER.
 *
 * Differenza con `memory.test.js`: lì il controllo è relativo (size uguali prima/dopo un montaggio). Qui è assoluto
 * (size 0) e si fa dopo OGNI passo, anche con la pagina montata: un residuo già presente nella baseline o che resta
 * finché il componente vive viene visto.
 *
 * Classificazione (test/docs/MOB-JS.md §5): solo `TRANSIT_MAPS` è attesa a 0. Le strutture che vivono quanto il
 * componente (`componentMap`, `instanceMap`, `repeatIdsMap`, `repeatInstancesMap`, `invalidateIdsMap`,
 * `invalidateInstancesMap`) restano fuori.
 *
 * Nota: `removeOrphanTempIds` (cambio rotta) svuota `bindPropsMap`, `bindComponentTobindId`, `staticPropsMap`,
 * `bindEventMap` come rete di sicurezza. Gli scenari di aggiornamento (repeat/invalidate/runtime) non cambiano rotta:
 * lì il residuo non verrebbe nascosto.
 *
 * Spec: comportamento interno, non documentato (richiesta utente 2026-12-11); test/docs/MOB-JS.md §5, §7.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { afterEach, test, ok, eq, done } from '../../infra/browser-harness.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp, navigate, settleQueues } from '../../infra/mob-js-app.js';

/**
 * Strutture di passaggio esportate da `MobJsInternal`: devono essere vuote a render concluso.
 *
 * - Moduli: dati raccolti durante il parse, consumati all'inizializzazione del componente/nodo.
 * - `currentRepeaterValueMap`: `current` dell'item passato al componente, letto e cancellato in creazione.
 * - `repeatIdHostMap`/`invalidateIdHostMap`: web component segnaposto, rimosso al primo accesso al parent.
 * - `activeRepeatMap`: repeat in corso di aggiornamento.
 * - `eventToAdd`: eventi delegati da registrare, svuotata a fine `applyDelegationBindEvent`.
 * - Code (`queque`, `repeaterQueque`, `invalidateQueque`): operazioni async in corso, vuote dopo `tick()`.
 */
const TRANSIT_MAPS = /** @type {const} */ ([
    'bindEffectMap',
    'bindEventMap',
    'bindObjectToInitializeMap',
    'bindObjectPlaceholderMap',
    'bindTextToInitializeMap',
    'bindTextPlaceholderMap',
    'bindPropsMap',
    'bindComponentTobindId',
    'staticPropsMap',
    'tempDelegateEventMap',
    'eventToAdd',
    'onMountCallbackMap',
    'slotPlaceholder',
    'userPlaceholder',
    'currentRepeaterValueMap',
    'repeatIdHostMap',
    'invalidateIdHostMap',
    'activeRepeatMap',
    'queque',
    'repeaterQueque',
    'invalidateQueque',
]);

/**
 * Attende le code ferme (`settleQueues`: non dipende dai tempi della cascata bindProps → repeat/invalidate
 * annidati), poi lancia con l'elenco delle mappe non vuote e delle loro chiavi.
 *
 * @param {string} step - Passo, per il messaggio.
 */
const assertTransitEmpty = async (step) => {
    await settleQueues();

    const internal = /** @type {Record<string, any>} */ (MobJsInternal);
    const dirty = TRANSIT_MAPS.flatMap((name) => {
        const value = internal[name];
        if (!(value instanceof Map || value instanceof Set))
            return [`${name}: non esportata da MobJsInternal`];
        if (value.size === 0) return [];
        const keys = [...value.keys()]
            .slice(0, 5)
            .map((key) =>
                typeof key === 'string' ? key : (key?.tagName ?? typeof key)
            );
        return [`${name}: ${value.size} (${keys.join(', ')})`];
    });
    if (dirty.length > 0)
        throw new Error(`${step}: mappe non vuote\n${dirty.join('\n')}`);
};

/** @type {Record<string, any>} */
let host = {};

const Card = MobJs.createComponent({
    tag: 'test-transit-card',
    component: ({
        bindText,
        bindObject,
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
            content: [
                { tag: 'span', content: bindText`${'label'}` },
                { tag: 'i', content: bindObject`${() => proxi.label}` },
            ],
        });
    },
    props: {
        label: { __value: '', __type: String },
        active: { __value: false, __type: Boolean },
    },
});

const Layout = MobJs.createComponent({
    tag: 'test-transit-layout',
    component: () =>
        htmlObject({
            className: 'layout',
            content: [
                { tag: 'mobjs-slot', attributes: { name: 'main' } },
                { tag: 'mobjs-slot' },
            ],
        }),
});

const NoSlot = MobJs.createComponent({
    tag: 'test-transit-no-slot',
    component: () => htmlObject({ className: 'no-slot', content: 'no slot' }),
});

/**
 * Item di un repeat con dentro un repeat e un invalidate annidati (stato proprio).
 */
const Group = MobJs.createComponent({
    tag: 'test-transit-group',
    component: ({ repeat, invalidate, bindProps, getProxi, getState }) => {
        const proxi = getProxi();
        return htmlObject({
            className: 'group',
            content: [
                {
                    className: 'group-repeat',
                    content: repeat({
                        observe: 'children',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                component: Card,
                                modules: bindProps(() => ({
                                    label: current.value.label,
                                    active: proxi.active,
                                })),
                            }),
                    }),
                },
                {
                    className: 'group-invalidate',
                    content: invalidate({
                        observe: ['children'],
                        render: () =>
                            htmlObject({
                                content: getState().children.map(
                                    (/** @type {any} */ child) =>
                                        htmlObject({
                                            component: Card,
                                            modules: bindProps(() => ({
                                                label: child.label,
                                            })),
                                        })
                                ),
                            }),
                    }),
                },
            ],
        });
    },
    props: {
        children: { __value: [], __type: Array },
        active: { __value: false, __type: Boolean },
    },
});

const Host = MobJs.createComponent({
    tag: 'test-transit-host',
    component: (params) => {
        host = params;
        const {
            repeat,
            invalidate,
            bindProps,
            bindEvents,
            bindObject,
            staticProps,
            setRef,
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
            className: 'host',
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
                    className: 'groups',
                    content: repeat({
                        observe: 'groups',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                component: Group,
                                modules: bindProps(() => ({
                                    children: current.value.children,
                                    active: proxi.active,
                                })),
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
                { className: 'runtime', modules: setRef('runtime') },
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
        groups: {
            __value: [
                { id: 'g1', children: [{ id: 'c1', label: 'C1' }] },
                {
                    id: 'g2',
                    children: [
                        { id: 'c2', label: 'C2' },
                        { id: 'c3', label: 'C3' },
                    ],
                },
            ],
            __type: Array,
        },
        active: { __value: false, __type: Boolean },
    },
});

await mountApp({
    components: [Host],
    routes: [
        {
            hash: 'home',
            layout: () => htmlObject({ className: 'home', content: 'home' }),
            props: {},
        },
        {
            hash: 'host',
            layout: () => htmlObject({ component: Host }),
            props: {},
        },
        { hash: 'pageNotFound', layout: () => '404', props: {} },
    ],
    options: { pageNotFound: 'pageNotFound' },
});

afterEach(assertModulesConsistent);

/**
 * @param {string} prop
 * @param {any} value
 */
const set = async (prop, value) => {
    host.setState(prop, value);
    await settleQueues();
    await assertModulesConsistent();
};

const items = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
];

await test('inizializzazione: mappe di passaggio vuote', async () => {
    await assertTransitEmpty('home');
});

await test('pagina con tutti i moduli montata: mappe di passaggio vuote', async () => {
    await navigate('host');
    ok(document.querySelector('.host'), 'pagina montata');
    eq(document.querySelectorAll('.groups .group').length, 2, 'gruppi');
    await assertTransitEmpty('host montata');
});

await test('repeat/invalidate: inserimento, rimozione, riordino, svuotamento, ripopolamento', async () => {
    await set('items', [...items, { id: 'd', label: 'D' }]);
    await assertTransitEmpty('inserimento');
    await set('items', items.slice(1));
    await assertTransitEmpty('rimozione');
    await set('items', [...items].reverse());
    await assertTransitEmpty('riordino');
    await set('items', []);
    eq(document.querySelectorAll('.keyed .card').length, 0, 'lista vuota');
    await assertTransitEmpty('svuotamento');
    await set('items', items);
    eq(document.querySelectorAll('.keyed .card').length, 3, 'lista ripopolata');
    await assertTransitEmpty('ripopolamento');
});

await test('repeat/invalidate annidati nell item: aggiornamento esterno e interno', async () => {
    await set('groups', [
        ...host.getState().groups,
        { id: 'g3', children: [{ id: 'c4', label: 'C4' }] },
    ]);
    eq(
        document.querySelectorAll('.groups .group').length,
        3,
        'gruppo aggiunto'
    );
    await assertTransitEmpty('gruppo aggiunto');

    await set('groups', [
        {
            id: 'g1',
            children: [
                { id: 'c5', label: 'C5' },
                { id: 'c1', label: 'C1' },
            ],
        },
        { id: 'g3', children: [] },
    ]);
    await assertTransitEmpty('figli aggiornati, gruppo rimosso');

    await set('groups', []);
    eq(
        document.querySelectorAll('.groups .group').length,
        0,
        'gruppi svuotati'
    );
    await assertTransitEmpty('gruppi svuotati');
});

await test('bindProps verso i figli (anche slot e annidati): mappe vuote dopo ogni aggiornamento', async () => {
    await set('groups', [{ id: 'g1', children: [{ id: 'c1', label: 'C1' }] }]);
    for (let i = 0; i < 3; i++) {
        await set('active', i % 2 === 0);
        await assertTransitEmpty(`active ${i}`);
    }
});

/**
 * Durante la costruzione della lista la prop del repeat è congelata (`freezePropById`, repeater/watch): i setState
 * successivi nello stesso tick sono scartati. Qui conta solo che DOM e stato coincidano e che le mappe siano vuote.
 */
await test('aggiornamenti nello stesso tick senza attendere: mappe vuote a fine coda', async () => {
    host.setState('items', [{ id: 'x', label: 'X' }]);
    host.setState('items', [...items].reverse());
    host.setState('groups', [
        { id: 'g9', children: [{ id: 'c9', label: 'C9' }] },
    ]);
    host.setState('items', items);
    await settleQueues();
    eq(
        document.querySelectorAll('.keyed .card').length,
        host.getState().items.length,
        'DOM coerente con lo stato'
    );
    await assertTransitEmpty('aggiornamenti concatenati');
});

await test('delegateEvents/bindEvents: evento eseguito, nessuna registrazione in sospeso', async () => {
    /** @type {HTMLElement | null} */ (
        document.querySelector('.keyed .card')
    )?.click();
    await settleQueues();
    await assertTransitEmpty('click');
});

await test('renderComponent a runtime (clean e beforeend): mappe vuote', async () => {
    const { runtime } = host.getRef();
    for (const [label, clean] of /** @type {const} */ ([
        ['rt1', true],
        ['rt2', false],
        ['rt3', true],
    ])) {
        await host.renderComponent({
            attachTo: runtime,
            component: htmlObject({
                component: Card,
                modules: host.staticProps({ label }),
            }),
            position: 'beforeend',
            clean,
        });
        await settleQueues();
        await assertTransitEmpty(`renderComponent ${label}`);
    }
    eq(document.querySelectorAll('.runtime .card').length, 1, 'clean finale');
});

/**
 * Contenuto che non trova uno slot: `slotPosition` con nome inesistente, componente senza slot. Renderizzato a
 * runtime, quindi senza cambio rotta: `removeOrphanTempIds` non interviene e un modulo dichiarato sul contenuto e mai
 * consumato resterebbe nelle mappe.
 *
 * Comportamento attuale (non documentato, verificato 2026-12-11): il contenuto non viene scartato. Con nome inesistente
 * finisce nello slot senza nome; senza slot resta nella root del componente. I moduli vengono quindi consumati.
 */
await test('renderComponent con contenuto non usato (slot inesistente, componente senza slot): mappe vuote', async () => {
    const { runtime } = host.getRef();
    /** @param {string} label */
    const orphans = (label) => [
        {
            component: Card,
            slotPosition: 'missing',
            modules: [
                host.bindProps(() => ({ active: host.getProxi().active })),
                host.bindEvents({ click: () => {} }),
            ],
        },
        {
            component: Card,
            modules: host.staticProps({ label }),
        },
    ];

    await host.renderComponent({
        attachTo: runtime,
        component: htmlObject({ component: Layout, content: orphans('slot') }),
    });
    await settleQueues();
    eq(
        runtime.querySelectorAll('.layout .card').length,
        2,
        'contenuto montato nel layout'
    );
    await assertTransitEmpty('slot inesistente');

    await host.renderComponent({
        attachTo: runtime,
        component: htmlObject({
            component: NoSlot,
            content: orphans('noslot'),
        }),
    });
    await settleQueues();
    eq(
        runtime.querySelectorAll('.no-slot .card').length,
        2,
        'contenuto montato nella root'
    );
    await assertTransitEmpty('componente senza slot');
});

await test('remove del componente pagina e cambio rotta: mappe vuote', async () => {
    host.remove();
    await settleQueues();
    eq(document.querySelector('.host'), null);
    await assertTransitEmpty('remove');
    await navigate('home');
    await assertTransitEmpty('home');
});

await test('andata e ritorno ripetuti: mappe vuote a ogni rotta', async () => {
    for (let i = 0; i < 3; i++) {
        await navigate('host');
        await assertTransitEmpty(`host ${i}`);
        await navigate('home');
        await assertTransitEmpty(`home ${i}`);
    }
});

done();
