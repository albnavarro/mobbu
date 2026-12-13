/**
 * Matrice di dati per repeat: app, operazioni sui dati e controlli condivisi dai file `repeat-matrix-*.test.js`.
 * Gira NEL BROWSER.
 *
 * Ogni `setState('items', …)` aggiorna insieme tutte le varianti del repeat (con e senza key × componente, componente
 * con `observe` esplicito, nodo nativo, wrapper con due componenti, `clean`), più due repeat interni (con e senza key)
 * dentro ogni gruppo di un repeat esterno con key. Dopo ogni passo, a code ferme:
 *
 * - **Stato interno**: `assertModulesConsistent` (DOM ↔ `currentData` ↔ `currentRepeaterState` ↔ proxi `current`, mappe
 *   di repeat/invalidate) con il conteggio dei proxi confrontati, come in `repeat-proxi.test.js`.
 * - **bindProps durante l'aggiornamento**: ogni callback confronta, nel momento in cui scatta, `value`/`index`
 *   (`currentRepeaterState`) con il proxi `current`.
 * - **Rendering atteso**, calcolato dai dati: senza key tutte le voci, con key la prima voce per ogni key (duplicate
 *   scartate). Testo (`bindText` via props, `bindObject`), `bindEffect` (attributo `data-effect` = `label:index`,
 *   classe `even` per indice pari) su ogni radice di item, anche dei repeat interni.
 * - **Nodi conservati**: con key la radice di una key presente prima e dopo è lo stesso nodo (componente non
 *   ricreato); senza key le posizioni comuni conservano il nodo; con `clean` nessun nodo è riusato.
 * - **Eventi**: click su ogni item di ogni contenitore (non annidati): `bindEvents` dei componenti riceve
 *   `value`/`index` della voce attesa e il proxi coincide; `delegateEvents` dei nodi nativi legge dal proxi la voce
 *   attesa. Gli eventi sono serializzati dalla libreria (uno per tick): si attende la callback prima del click
 *   successivo.
 *
 * Spec: docs/data/mob-js/{repeat,bind-props,bind-effect,bind-events,delegate-events}.json; test/docs/MOB-JS.md §5.
 */
import { MobJs, htmlObject } from '@mobJs';
import { test, eq, ok } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import {
    assertModulesConsistent,
    PROXI_TOKEN_ATTR,
    takeProxiCheckCount,
    trackRepeatProxi,
} from '../../infra/mob-js-modules-check.js';

/** @typedef {{ id: string; label: string }} Entry */
/** @typedef {{ id: string }} Group */

/**
 * Varianti di primo livello: tutte osservano `items`.
 *
 * @type {{
 *     name: string;
 *     key: boolean;
 *     kind: 'component' | 'native' | 'wrapper';
 *     explicit?: boolean;
 *     clean?: boolean;
 * }[]}
 */
const VARIANTS = [
    { name: 'keyed-component', key: true, kind: 'component' },
    { name: 'unkeyed-component', key: false, kind: 'component' },
    { name: 'keyed-explicit', key: true, kind: 'component', explicit: true },
    { name: 'unkeyed-explicit', key: false, kind: 'component', explicit: true },
    { name: 'keyed-native', key: true, kind: 'native' },
    { name: 'unkeyed-native', key: false, kind: 'native' },
    { name: 'keyed-wrapper', key: true, kind: 'wrapper' },
    { name: 'unkeyed-wrapper', key: false, kind: 'wrapper' },
    { name: 'keyed-clean', key: true, kind: 'component', clean: true },
    { name: 'unkeyed-clean', key: false, kind: 'component', clean: true },
];

/* ---------------------------------------------------------------- dati */

/**
 * Generatore pseudo-casuale deterministico (mulberry32): stessa sequenza per lo stesso seed.
 *
 * @param {number} seed
 * @returns {() => number} - In [0, 1).
 */
export const createRng = (seed) => {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
};

let labelCounter = 0;

/**
 * Voce con label sempre nuova: label diverse anche per key uguali, così il testo dice quale voce è renderizzata.
 *
 * @param {string} id
 * @returns {Entry}
 */
export const entry = (id) => ({ id, label: `${id}${++labelCounter}` });

/**
 * @param {string} ids - Es. `'a b a c'`; stringa vuota = lista vuota.
 * @returns {Entry[]}
 */
export const list = (ids) => ids.split(' ').filter(Boolean).map(entry);

let freshKeyCounter = 0;

/** Key mai usata prima. */
export const freshKey = () => `n${++freshKeyCounter}`;

/**
 * @template T
 * @param {() => number} rng
 * @param {T[]} array
 * @returns {T[]} - Copia rimescolata (Fisher–Yates).
 */
export const shuffle = (rng, array) => {
    const copy = [...array];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

/**
 * @template T
 * @param {T[]} array
 * @param {number} index
 * @param {T[]} values
 * @returns {T[]}
 */
const insertAt = (array, index, values) => [
    ...array.slice(0, index),
    ...values,
    ...array.slice(index),
];

/**
 * Operazioni sulla lista: ognuna restituisce una lista NUOVA. `newKey` genera la key delle voci aggiunte (sempre
 * nuova nella matrice, da un piccolo insieme nel fuzz così le key tornano e collidono).
 *
 * @typedef {{ rng: () => number; newKey: () => string }} OpContext
 * @type {Record<string, (items: Entry[], ctx: OpContext) => Entry[]>}
 */
export const OPS = {
    // Stessa lunghezza, stesse voci, ordine diverso.
    'shuffle: inverti': (items) => [...items].reverse(),
    'shuffle: ruota a sinistra': (items) => [
        ...items.slice(1),
        ...items.slice(0, 1),
    ],
    'shuffle: scambia prima e ultima': (items) =>
        items.length < 2
            ? [...items]
            : [items.at(-1), ...items.slice(1, -1), items[0]].map(
                  (item) => /** @type {Entry} */ (item)
              ),
    'shuffle: casuale': (items, { rng }) => shuffle(rng, items),

    // Aggiunta.
    'aggiungi in testa': (items, { newKey }) => [entry(newKey()), ...items],
    'aggiungi in mezzo': (items, { newKey }) =>
        insertAt(items, Math.floor(items.length / 2), [entry(newKey())]),
    'aggiungi in coda': (items, { newKey }) => [...items, entry(newKey())],
    'aggiungi tre sparse': (items, { rng, newKey }) =>
        [0, 1, 2].reduce(
            (acc) =>
                insertAt(acc, Math.floor(rng() * (acc.length + 1)), [
                    entry(newKey()),
                ]),
            items
        ),
    'aggiungi doppione in testa': (items, { newKey }) =>
        items.length === 0
            ? [entry(newKey())]
            : [entry(items.at(-1)?.id ?? newKey()), ...items],
    'aggiungi doppione in coda': (items, { newKey }) =>
        items.length === 0 ? [entry(newKey())] : [...items, entry(items[0].id)],
    'raddoppia ogni voce': (items) =>
        items.flatMap((item) => [item, entry(item.id)]),

    // Sottrazione.
    'togli in testa': (items) => items.slice(1),
    'togli in mezzo': (items) =>
        items.filter((_, i) => i !== Math.floor(items.length / 2)),
    'togli in coda': (items) => items.slice(0, -1),
    'togli una sì e una no': (items) => items.filter((_, i) => i % 2 === 1),
    'lascia solo l’ultima': (items) => items.slice(-1),
    svuota: () => [],
    'togli i doppioni': (items) =>
        items.filter(
            (item, i) => items.findIndex(({ id }) => id === item.id) === i
        ),

    // Misti.
    'stesse key, label nuove': (items) => items.map(({ id }) => entry(id)),
    'tutte key nuove, stessa lunghezza': (items, { newKey }) =>
        items.map(() => entry(newKey())),
    'togli una, aggiungi una, rimescola': (items, { rng, newKey }) =>
        shuffle(rng, [
            ...items.filter((_, i) => i !== Math.floor(rng() * items.length)),
            entry(newKey()),
        ]),
    'togli metà e aggiungi in testa e in coda': (items, { newKey }) => [
        entry(newKey()),
        ...items.filter((_, i) => i % 2 === 0),
        entry(newKey()),
    ],
};

/**
 * Liste di partenza.
 *
 * @type {Record<string, () => Entry[]>}
 */
export const STARTS = {
    vuota: () => [],
    'una voce': () => list('a'),
    'tre uniche': () => list('a b c'),
    'sei uniche': () => list('a b c d e f'),
    'doppioni adiacenti': () => list('a a b c'),
    'doppioni sparsi': () => list('a b a c b'),
    'tutte uguali': () => list('a a a'),
    'doppioni misti': () => list('a b b c a d c'),
};

/**
 * Voci renderizzate da un repeat: con key la prima voce per ogni key (`currentData` deduplicato).
 *
 * @template {{ id: string }} T
 * @param {T[]} items
 * @param {boolean} key
 * @returns {T[]}
 */
export const rendered = (items, key) =>
    key
        ? items.filter(
              (item, i) => items.findIndex(({ id }) => id === item.id) === i
          )
        : items;

/* ---------------------------------------------------------------- app */

const Item = MobJs.createComponent({
    tag: 'test-matrix-item',
    component: ({ bindText }) =>
        htmlObject({ className: 'item', content: bindText`${'label'}` }),
    props: {
        label: { __value: '', __type: String },
        proxiToken: { __value: '', __type: String },
    },
});

/** @type {Record<string, any>} */
let p = {};

/** Disallineamenti tra argomenti di bindProps e proxi, rilevati dentro la callback. */
/** @type {string[]} */
const propsMismatches = [];

/** Chiamate reali alle callback di bindProps (controllo che il confronto giri). */
let propsCalls = 0;

/** @type {((record: Record<string, any>) => void) | null} */
let pendingClick = null;

/** @param {Record<string, any>} record */
const recordEvent = (record) => {
    const resolve = pendingClick;
    pendingClick = null;
    resolve?.(record);
};

/** @param {any} value */
const clone = (value) =>
    value === undefined ? undefined : JSON.parse(JSON.stringify(value));

const Host = MobJs.createComponent({
    tag: 'test-matrix-host',
    component: (params) => {
        p = params;
        const {
            repeat,
            bindProps,
            bindObject,
            bindEffect,
            bindEvents,
            delegateEvents,
            staticProps,
        } = params;

        /**
         * BindProps che confronta argomenti `value`/`index` (currentRepeaterState) e proxi a ogni chiamata.
         *
         * @param {string} name
         * @param {Record<string, any>} current
         * @param {() => Record<string, any>} getProps
         * @param {boolean} [explicit] - `observe: ['items']`, altrimenti modalità automatica.
         */
        const checkedProps = (name, current, getProps, explicit) => {
            const props = (
                /** @type {Record<string, any>} */ state,
                /** @type {any} */ value,
                /** @type {number} */ index
            ) => {
                // Rilevamento delle dipendenze in modalità automatica: `props({}, {}, 0)`, non confrontato.
                if (Object.keys(state).length === 0) return getProps();

                propsCalls++;
                const fromState = JSON.stringify({ value, index });
                const fromProxi = JSON.stringify({
                    value: current.value,
                    index: current.index,
                });
                if (fromState !== fromProxi)
                    propsMismatches.push(
                        `${name}: argomenti ${fromState} ≠ proxi ${fromProxi}`
                    );
                return getProps();
            };

            return bindProps(explicit ? { observe: ['items'], props } : props);
        };

        /**
         * @param {Record<string, any>} current
         * @param {boolean} [explicit]
         */
        const effect = (current, explicit) => {
            const definition = {
                toggleAttribute: {
                    'data-effect': () =>
                        `${current.value.label}:${current.index}`,
                },
                toggleClass: { even: () => current.index % 2 === 0 },
            };
            return bindEffect(
                explicit ? { observe: ['items'], ...definition } : definition
            );
        };

        /** @param {Record<string, any>} current */
        const componentEvents = (current) =>
            bindEvents({
                click: (
                    /** @type {Event} */ _event,
                    /** @type {any} */ value,
                    /** @type {number} */ index
                ) =>
                    recordEvent({
                        value: clone(value),
                        index,
                        proxiValue: clone(current.value),
                        proxiIndex: current.index,
                    }),
            });

        /**
         * @param {string} name
         * @param {boolean} [explicit]
         */
        const component =
            (name, explicit) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    component: Item,
                    modules: [
                        staticProps({ proxiToken: trackRepeatProxi(current) }),
                        checkedProps(
                            name,
                            current,
                            () => ({ label: current.value.label }),
                            explicit
                        ),
                        effect(current, explicit),
                        componentEvents(current),
                    ],
                });

        const native = (/** @type {any} */ { current }) =>
            htmlObject({
                tag: 'span',
                attributes: { [PROXI_TOKEN_ATTR]: trackRepeatProxi(current) },
                modules: [
                    effect(current),
                    delegateEvents({
                        click: () =>
                            recordEvent({
                                proxiValue: clone(current.value),
                                proxiIndex: current.index,
                            }),
                    }),
                ],
                content: bindObject`${() => current.value.label}:${() => current.index}`,
            });

        /** @param {string} name */
        const wrapper =
            (name) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    className: 'wrap',
                    attributes: {
                        [PROXI_TOKEN_ATTR]: trackRepeatProxi(current),
                    },
                    modules: effect(current),
                    content: [
                        {
                            component: Item,
                            modules: [
                                checkedProps(`${name} (1)`, current, () => ({
                                    label: current.value.label,
                                })),
                                componentEvents(current),
                            ],
                        },
                        {
                            component: Item,
                            modules: checkedProps(
                                `${name} (2)`,
                                current,
                                () => ({
                                    label: `${current.value.label}:${current.index}`,
                                })
                            ),
                        },
                    ],
                });

        /** @param {(typeof VARIANTS)[number]} variant */
        const renderOf = ({ name, kind, explicit }) => {
            if (kind === 'native') return native;
            if (kind === 'wrapper') return wrapper(name);
            return component(name, explicit);
        };

        return htmlObject({
            className: 'host',
            content: [
                ...VARIANTS.map((variant) => ({
                    className: `tracked ${variant.name}`,
                    content: repeat({
                        observe: 'items',
                        ...(variant.key ? { key: 'id' } : {}),
                        ...(variant.clean ? { clean: true } : {}),
                        render: renderOf(variant),
                    }),
                })),
                {
                    className: 'tracked nested',
                    content: repeat({
                        observe: 'groups',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                className: 'group',
                                attributes: {
                                    [PROXI_TOKEN_ATTR]:
                                        trackRepeatProxi(current),
                                    'data-group': current.value.id,
                                },
                                content: [
                                    {
                                        className: 'tracked inner-keyed',
                                        content: repeat({
                                            observe: 'items',
                                            key: 'id',
                                            render: native,
                                        }),
                                    },
                                    {
                                        className: 'tracked inner-unkeyed',
                                        content: repeat({
                                            observe: 'items',
                                            render: component('inner-unkeyed'),
                                        }),
                                    },
                                ],
                            }),
                    }),
                },
            ],
        });
    },
    state: {
        items: { __value: [], __type: Array },
        groups: { __value: [{ id: 'g1' }, { id: 'g2' }], __type: Array },
    },
});

/* ---------------------------------------------------------------- controlli */

/** @param {Element | null} container */
const roots = (container) =>
    /** @type {HTMLElement[]} */ ([...(container?.children ?? [])]);

/** @param {string} name */
const container = (name) => document.querySelector(`.host > .${name}`);

/**
 * Testo atteso della radice di un item.
 *
 * @param {'component' | 'native' | 'wrapper'} kind
 * @param {Entry} item
 * @param {number} index
 */
const expectedText = (kind, item, index) => {
    if (kind === 'native') return `${item.label}:${index}`;
    if (kind === 'wrapper') return `${item.label}${item.label}:${index}`;
    return item.label;
};

/** Stato corrente: ultimo valore impostato. */
/** @type {{ items: Entry[]; groups: Group[] }} */
const current = { items: [], groups: [{ id: 'g1' }, { id: 'g2' }] };

/**
 * Radici degli item per variante (per il controllo dei nodi conservati): per key (con key) o per posizione.
 *
 * @returns {Map<string, Map<string | number, HTMLElement>>}
 */
const snapshotNodes = () =>
    new Map(
        VARIANTS.map(({ name, key }) => {
            const items = rendered(current.items, key);
            return [
                name,
                new Map(
                    roots(container(name)).map((root, i) => [
                        key ? (items[i]?.id ?? `?${i}`) : i,
                        root,
                    ])
                ),
            ];
        })
    );

/**
 * @param {HTMLElement} element
 * @returns {Promise<Record<string, any>>}
 */
const clickAndWait = (element) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            pendingClick = null;
            reject(new Error('click senza callback entro 1s'));
        }, 1000);
        pendingClick = (record) => {
            clearTimeout(timer);
            resolve(record);
        };
        element.click();
    });

/**
 * Elemento da cliccare nella radice di un item.
 *
 * @param {'component' | 'native' | 'wrapper'} kind
 * @param {HTMLElement} root
 */
const clickTarget = (kind, root) =>
    kind === 'wrapper'
        ? /** @type {HTMLElement} */ (root.querySelector('.item'))
        : root;

/**
 * Controllo completo dello stato attuale rispetto a `current`.
 *
 * @param {string} step
 * @param {Map<string, Map<string | number, HTMLElement>>} before
 * @param {{ items: Entry[] }} previous
 * @param {{ events?: boolean }} [options] - `events: false` salta i click (passo intermedio, es. la partenza).
 */
const checkState = async (step, before, previous, { events = true } = {}) => {
    /** @type {string[]} */
    const problems = [];

    takeProxiCheckCount();
    await assertModulesConsistent();
    const tracked = document.querySelectorAll('.tracked > *').length;
    eq(takeProxiCheckCount(), tracked, `${step}: proxi confrontati`);
    problems.push(...propsMismatches.splice(0));

    const groups = rendered(current.groups, true);

    /**
     * Rendering atteso di un contenitore.
     *
     * @param {string} label
     * @param {Element | null} element
     * @param {'component' | 'native' | 'wrapper'} kind
     * @param {Entry[]} items
     */
    const checkRendering = (label, element, kind, items) => {
        const nodes = roots(element);
        const actual = nodes.map((root) => root.textContent).join(',');
        const expected = items
            .map((item, i) => expectedText(kind, item, i))
            .join(',');
        if (actual !== expected)
            problems.push(`${label}: testo [${actual}] ≠ atteso [${expected}]`);

        const effects = nodes
            .map(
                (root, i) =>
                    `${root.getAttribute('data-effect')}${root.classList.contains('even') === (i % 2 === 0) ? '' : '!even'}`
            )
            .join(',');
        const expectedEffects = items
            .map((item, i) => `${item.label}:${i}`)
            .join(',');
        if (effects !== expectedEffects)
            problems.push(
                `${label}: bindEffect [${effects}] ≠ atteso [${expectedEffects}]`
            );
    };

    for (const { name, key, kind } of VARIANTS)
        checkRendering(
            name,
            container(name),
            kind,
            rendered(current.items, key)
        );

    const groupIds = [...document.querySelectorAll('.host > .nested > .group')]
        .map((group) => group.getAttribute('data-group'))
        .join(',');
    const expectedGroupIds = groups.map(({ id }) => id).join(',');
    if (groupIds !== expectedGroupIds)
        problems.push(
            `nested: gruppi [${groupIds}] ≠ attesi [${expectedGroupIds}]`
        );

    for (const { id } of groups) {
        const group = document.querySelector(
            `.host > .nested > .group[data-group="${id}"]`
        );
        checkRendering(
            `nested ${id} inner-keyed`,
            group?.querySelector(':scope > .inner-keyed') ?? null,
            'native',
            rendered(current.items, true)
        );
        checkRendering(
            `nested ${id} inner-unkeyed`,
            group?.querySelector(':scope > .inner-unkeyed') ?? null,
            'component',
            current.items
        );
    }

    // Nodi conservati.
    const changed =
        JSON.stringify(previous.items) !== JSON.stringify(current.items);
    for (const { name, key, clean } of VARIANTS) {
        const old = before.get(name) ?? new Map();
        const now = roots(container(name));
        const items = rendered(current.items, key);

        if (clean) {
            if (changed && now.some((root) => [...old.values()].includes(root)))
                problems.push(`${name}: clean ha riusato un nodo`);
            continue;
        }

        now.forEach((root, i) => {
            const id = key ? items[i]?.id : i;
            const oldRoot = old.get(id);
            if (oldRoot && oldRoot !== root)
                problems.push(
                    `${name}: ${key ? `key ${id}` : `posizione ${i}`} ricreata invece di essere conservata`
                );
        });
    }

    // Eventi.
    if (events)
        for (const { name, key, kind } of VARIANTS) {
            const items = rendered(current.items, key);
            const nodes = roots(container(name));
            for (const [i, root] of nodes.entries()) {
                const target = clickTarget(kind, root);
                const record = await clickAndWait(target).catch(
                    (/** @type {Error} */ error) => ({ error: error.message })
                );
                if ('error' in record) {
                    problems.push(`${name}[${i}]: ${record.error}`);
                    continue;
                }

                const expected = JSON.stringify({ value: items[i], index: i });
                const fromProxi = JSON.stringify({
                    value: record.proxiValue,
                    index: record.proxiIndex,
                });
                if (fromProxi !== expected)
                    problems.push(
                        `${name}[${i}] click: proxi ${fromProxi} ≠ atteso ${expected}`
                    );

                if (kind === 'native') continue;
                const fromState = JSON.stringify({
                    value: record.value,
                    index: record.index,
                });
                if (fromState !== expected)
                    problems.push(
                        `${name}[${i}] click: value/index ${fromState} ≠ atteso ${expected}`
                    );
            }
        }

    if (problems.length > 0)
        throw new Error(
            `${step}\nprima:  ${JSON.stringify(previous.items)}\ndopo:   ${JSON.stringify(current.items)}\ngruppi: ${JSON.stringify(current.groups)}\n${problems.join('\n')}`
        );
};

/**
 * Valore che resta nello store dopo più `setState` nello stesso tick: il primo che cambia la prop. Il watch del
 * repeat congela la prop osservata appena parte l'aggiornamento (`freezePropById`, repeater/watch) e le scritture
 * successive sono scartate in silenzio (freeze-prop.json; già annotato in `transit-maps.test.js`).
 *
 * @template T
 * @param {T} before
 * @param {T[]} values
 * @returns {T}
 */
const firstChange = (before, values) =>
    values.find((value) => JSON.stringify(value) !== JSON.stringify(before)) ??
    before;

/**
 * Imposta lo stato (uno o più `setState` nello stesso tick, senza attese) e controlla tutto.
 *
 * @param {string} step
 * @param {{ items?: Entry[]; groups?: Group[] }[]} updates - Con più aggiornamenti della stessa prop resta il primo
 *   che la cambia (`firstChange`).
 * @param {{ events?: boolean }} [options] - `events: false` salta i click.
 */
export const apply = async (step, updates, { events = true } = {}) => {
    const before = snapshotNodes();
    const previous = { items: current.items };
    const callsBefore = propsCalls;

    const itemsUpdates = updates.flatMap(({ items }) => (items ? [items] : []));
    const groupsUpdates = updates.flatMap(({ groups }) =>
        groups ? [groups] : []
    );

    for (const update of updates) {
        if (update.items) p.setState('items', update.items);
        if (update.groups) p.setState('groups', update.groups);
    }

    current.items = firstChange(current.items, itemsUpdates);
    current.groups = firstChange(current.groups, groupsUpdates);

    const stored = JSON.stringify({
        items: p.getState().items,
        groups: p.getState().groups,
    });
    const expected = JSON.stringify(current);
    if (stored !== expected)
        throw new Error(
            `${step}: store ${stored} ≠ atteso (primo aggiornamento che cambia la prop) ${expected}`
        );

    await checkState(step, before, previous, { events });

    // Con voci cambiate le callback di bindProps devono essere scattate, altrimenti il loro confronto non misura nulla.
    if (
        current.items.length > 0 &&
        JSON.stringify(previous.items) !== JSON.stringify(current.items)
    )
        ok(propsCalls > callsBefore, `${step}: nessuna callback di bindProps`);
};

/** @param {Entry[]} items */
export const setItems = (/** @type {string} */ step, items, options = {}) =>
    apply(step, [{ items }], options);

export const getItems = () => current.items;
export const getGroups = () => current.groups;

export const mountMatrix = () =>
    mountApp({
        components: [Host],
        layout: () => htmlObject({ component: Host }),
    });

/**
 * Matrice partenza × operazione: per ogni coppia un test che imposta la partenza e poi applica l'operazione (anche
 * il passaggio dal risultato precedente alla nuova partenza è controllato). Coppie con risultato identico alla
 * partenza saltate (nessun aggiornamento da controllare).
 *
 * @param {string[]} startNames - Chiavi di `STARTS`.
 * @param {number} seed
 */
export const runMatrix = async (startNames, seed) => {
    const rng = createRng(seed);
    const ctx = { rng, newKey: freshKey };

    for (const startName of startNames) {
        for (const [opName, op] of Object.entries(OPS)) {
            const start = STARTS[startName]();
            const next = op(start, ctx);
            const sameIds = (
                /** @type {Entry[]} */ a,
                /** @type {Entry[]} */ b
            ) => JSON.stringify(a) === JSON.stringify(b);
            if (sameIds(start, next)) continue;

            await test(`${startName} → ${opName}`, async () => {
                await setItems(`partenza ${startName}`, start, {
                    events: false,
                });
                await setItems(`${startName} → ${opName}`, next);
            });
        }
    }
};

const FUZZ_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const FUZZ_GROUP_KEYS = ['g1', 'g2', 'g3', 'g4'];

/**
 * Sequenza casuale deterministica: operazioni di `OPS` applicate in catena alla lista corrente, con key prese da un
 * piccolo insieme (tornano dopo essere state rimosse e collidono), mutazioni dei gruppi del repeat esterno e più
 * `setState` nello stesso tick. Copre gli stati intermedi che la matrice partenza → operazione non raggiunge. Un
 * passo fallito riporta lo stato prima e dopo; seed e numero del passo bastano per riprodurlo.
 *
 * @param {number} seed
 * @param {number} steps
 */
export const runFuzz = async (seed, steps) => {
    const rng = createRng(seed);
    const pick = (/** @type {string[]} */ array) =>
        array[Math.floor(rng() * array.length)];
    const ctx = { rng, newKey: () => pick(FUZZ_KEYS) };
    const opNames = Object.keys(OPS);

    /** @param {Group[]} groups */
    const mutateGroups = (groups) => {
        const roll = rng();
        if (roll < 0.25) return shuffle(rng, groups);
        if (roll < 0.5) return [...groups, { id: pick(FUZZ_GROUP_KEYS) }];
        if (roll < 0.75) return groups.filter(() => rng() < 0.6);
        return FUZZ_GROUP_KEYS.filter(() => rng() < 0.5).map((id) => ({ id }));
    };

    await test(`seed ${seed}: partenza`, () =>
        apply('partenza', [{ items: FUZZ_KEYS.slice(0, 4).map(entry) }], {
            events: false,
        }));

    for (let step = 1; step <= steps; step++) {
        const roll = rng();

        if (roll < 0.15) {
            const groups = mutateGroups(current.groups);
            const name = `seed ${seed} #${step} gruppi`;
            await test(name, () => apply(name, [{ groups }]));
            continue;
        }

        if (roll < 0.25) {
            // Due o tre setState di items nello stesso tick, più un cambio dei gruppi in posizione casuale (prima, in mezzo
            // o dopo): items che aggiunge voci seguito da groups era l'INCOERENZA 63 (`repeat-matrix-nested.test.js`).
            const names = [pick(opNames), pick(opNames), pick(opNames)].slice(
                0,
                2 + Math.floor(rng() * 2)
            );
            const itemsUpdates = names.reduce(
                (acc, opName) => [
                    ...acc,
                    OPS[opName](acc.at(-1) ?? current.items, ctx),
                ],
                /** @type {Entry[][]} */ ([])
            );
            const groupsAt = Math.floor(rng() * (itemsUpdates.length + 1));
            const updates = [
                ...itemsUpdates.slice(0, groupsAt).map((items) => ({ items })),
                { groups: mutateGroups(current.groups) },
                ...itemsUpdates.slice(groupsAt).map((items) => ({ items })),
            ];
            const name = `seed ${seed} #${step} stesso tick: ${names.join(' + ')}`;
            await test(name, () => apply(name, updates));
            continue;
        }

        const opName = pick(opNames);
        const items = OPS[opName](current.items, ctx);
        const name = `seed ${seed} #${step} ${opName}`;
        await test(name, () => apply(name, [{ items }]));
    }
};
