/**
 * Fuzz di repeat e invalidate annidati: app, controlli e sequenza casuale condivisi dai file
 * `repeat-invalidate-fuzz-*.test.js`. Gira NEL BROWSER.
 *
 * L'invalidate da solo non ha diff (cancella e ricostruisce): il rischio sta nelle combinazioni con il repeat, dove due
 * moduli asincroni lavorano sullo stesso sotto-albero (INCOERENZE 63-67). Struttura, tutto sullo stato di un solo
 * componente (`items`, `groups`, `mode`):
 *
 * - `keyed-inv` / `unkeyed-inv`: repeat su `items` (con e senza key); ogni item ha due invalidate:
 *   - su `mode`: blocco con il modo, un componente (`bindProps` + `bindEvents` dal proxi `current`) e un nodo nativo
 *     (`bindObject` `label:index`). Non si ricostruisce quando cambia solo `items`: i bind lo tengono aggiornato;
 *     Dentro, un invalidate annidato su `groups` con un componente: nasce di nuovo a ogni re-render del padre, fuori
 *     dal render del repeat, e deve comunque conoscere l'item;
 *   - su `items` (la stessa prop del repeat, freeze sovrapposti): testo statico `label:index` letto dal proxi al
 *     momento del render, quindi corretto solo se il re-render legge la voce aggiornata.
 * - `inv-repeat`: invalidate su `mode` che contiene due repeat su `items` (con key nativo, senza key componenti).
 * - `nested`: repeat con key su `groups` → invalidate su `mode` → due repeat su `items`, più un `ChildList` per gruppo.
 * - `keyed-slot` / `unkeyed-slot`: radice dell'item = componente `Layout` con slot con nome e senza nome. Dall'host:
 *   `bindProps` al layout (titolo), componente nello slot `main` (`bindProps` + `bindEvents`), nodo nativo e invalidate
 *   su `mode` con un componente nello slot senza nome.
 * - `child-top` e un figlio per gruppo: `ChildList` riceve `entries` e `mode` via `bindProps` e li ripete con i propri
 *   repeat (con key componenti, senza key nativi): cascata bindProps → repeat del figlio, anche dentro un item.
 *
 * Dopo ogni passo, a code ferme:
 *
 * - **Stato interno**: `assertModulesConsistent` (anche le mappe di invalidate e i componenti di render precedenti non
 *   distrutti), proxi confrontati = radici dei contenitori `.tracked`, `bindProps` confrontato dentro la callback.
 * - **Testo atteso** in ogni item e in ogni repeat interno, calcolato dai dati.
 * - **Nodi**: radici dei repeat conservate (key / posizione); blocchi degli invalidate ricostruiti se e solo se la prop
 *   osservata è cambiata.
 * - **Eventi**: click sul componente dentro l'invalidate di ogni item e su quello nello slot `main`: `bindEvents` riceve
 *   value/index della voce e il proxi coincide.
 *
 * Con più `setState` nello stesso tick resta, per ogni prop, il primo che la cambia (freeze del watch).
 *
 * Con `mountInvalidateFuzz({ asyncHooks: true })` ogni repeat e invalidate ha un `beforeUpdate` asincrono (attese
 * diverse a rotazione: microtask, task, frame, 12ms) e un `afterUpdate`. Con `runInvalidateFuzz(…, { late: true })`
 * in circa un passo su tre arriva un secondo aggiornamento, su una prop non toccata dal primo, un task dopo, mentre i
 * moduli aspettano. Dopo ogni passo nessun `beforeUpdate` deve essere ancora in attesa.
 *
 * Con `mountInvalidateFuzz({ asyncComponents: true })` anche le funzioni-componente attendono (metà delle chiamate, a
 * rotazione): il parse si ferma dentro i moduli. Con `runInvalidateFuzz(…, { storm: true })` in circa due passi su tre
 * arrivano da uno a tre aggiornamenti successivi su prop qualsiasi, a distanze casuali (`repeat-invalidate-async-fuzz-*`).
 *
 * Spec: docs/data/mob-js/{repeat,invalidate,invalidate-vs-repeater}.json; test/docs/MOB-JS.md §5.
 */
import { MobJs, htmlObject } from '@mobJs';
import { test, eq } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import {
    assertModulesConsistent,
    PROXI_TOKEN_ATTR,
    takeProxiCheckCount,
    trackRepeatProxi,
} from '../../infra/mob-js-modules-check.js';
import {
    createRng,
    entry,
    OPS,
    rendered,
    shuffle,
} from './repeat-matrix.shared.js';

/** @typedef {import('./repeat-matrix.shared.js').Entry} Entry */
/** @typedef {import('./repeat-matrix.shared.js').Group} Group */
/** @typedef {{ items: Entry[]; groups: Group[]; mode: string }} State */

const ROWS = [
    { name: 'keyed-inv', key: true },
    { name: 'unkeyed-inv', key: false },
];

const SLOT_ROWS = [
    { name: 'keyed-slot', key: true },
    { name: 'unkeyed-slot', key: false },
];

/* ---------------------------------------------------------------- componenti asincroni */

/** Componenti creati con attesa (`asyncComponents`). */
export const componentStats = { waited: 0, pending: 0 };

let asyncComponents = false;
let componentCalls = 0;

/**
 * Attese della funzione-componente, a rotazione. Metà delle chiamate resta sincrona: nello stesso parse convivono
 * componenti pronti subito e componenti che fermano il parse (microtask, task, 4ms).
 *
 * @type {((() => Promise<any>) | undefined)[]}
 */
const COMPONENT_WAITS = [
    undefined,
    () => Promise.resolve(),
    undefined,
    () => new Promise((resolve) => setTimeout(resolve, 0)),
    undefined,
    () => new Promise((resolve) => setTimeout(resolve, 4)),
];

/**
 * Con `mountInvalidateFuzz({ asyncComponents: true })` la funzione-componente attende prima di costruire il markup
 * (punto di await A del parse, ARCHITETTURA §3.2): durante l'attesa altri moduli possono aggiornare o distruggere il
 * nodo in cui il componente sta nascendo.
 *
 * @template {(params: any) => string} T
 * @param {T} build
 * @returns {(params: any) => string | Promise<string>}
 */
const withWait = (build) => (params) => {
    if (!asyncComponents) return build(params);
    const wait = COMPONENT_WAITS[componentCalls++ % COMPONENT_WAITS.length];
    if (!wait) return build(params);

    componentStats.waited++;
    componentStats.pending++;
    return wait().then(() => {
        componentStats.pending--;
        return build(params);
    });
};

/* ---------------------------------------------------------------- app */

const Item = MobJs.createComponent({
    tag: 'test-inv-fuzz-item',
    component: withWait(({ bindText }) =>
        htmlObject({ className: 'item', content: bindText`${'label'}` })
    ),
    props: {
        label: { __value: '', __type: String },
        proxiToken: { __value: '', __type: String },
    },
});

/** @type {Record<string, any>} */
let p = {};

/* ---------------------------------------------------------------- beforeUpdate / afterUpdate */

/**
 * Contatori dei callback asincroni: `pending` = `beforeUpdate` ancora in attesa, `before`/`after` = chiamate.
 */
export const hookStats = { before: 0, after: 0, pending: 0 };

/** Attese diverse a rotazione: moduli aggiornati nello stesso tick escono da `beforeUpdate` in ordine diverso. */
const WAITS = [
    () => Promise.resolve(),
    () => new Promise((resolve) => setTimeout(resolve, 0)),
    () =>
        new Promise((resolve) =>
            requestAnimationFrame(() => resolve(undefined))
        ),
    () => new Promise((resolve) => setTimeout(resolve, 12)),
];

let asyncHooks = false;

/**
 * `beforeUpdate` asincrono e `afterUpdate` per ogni repeat/invalidate, solo con `mountInvalidateFuzz({ asyncHooks:
 * true })`. Durante l'attesa il modulo può essere distrutto da un altro (gruppo rimosso, invalidate padre
 * ricostruito).
 *
 * @returns {{ beforeUpdate?: () => Promise<void>; afterUpdate?: () => void }}
 */
const hooks = () =>
    asyncHooks
        ? {
              beforeUpdate: async () => {
                  const wait = WAITS[hookStats.before++ % WAITS.length];
                  hookStats.pending++;
                  await wait();
                  hookStats.pending--;
              },
              afterUpdate: () => {
                  hookStats.after++;
              },
          }
        : {};

/** @type {string[]} */
const propsMismatches = [];

/** @type {((record: Record<string, any>) => void) | null} */
let pendingClick = null;

/** @param {any} value */
const clone = (value) =>
    value === undefined ? undefined : JSON.parse(JSON.stringify(value));

/**
 * BindProps che confronta argomenti `value`/`index` (currentRepeaterState) e proxi a ogni chiamata.
 *
 * @param {(definition: any) => any} bindProps - bindProps del componente che dichiara il modulo.
 */
const checkedPropsFor =
    (bindProps) =>
    (
        /** @type {string} */ name,
        /** @type {Record<string, any>} */ current,
        /** @type {() => Record<string, any>} */ getProps = () => ({
            label: current.value.label,
        })
    ) =>
        bindProps(
            (
                /** @type {Record<string, any>} */ state,
                /** @type {any} */ value,
                /** @type {number} */ index
            ) => {
                if (Object.keys(state).length > 0) {
                    const fromState = JSON.stringify({ value, index });
                    const fromProxi = JSON.stringify({
                        value: current.value,
                        index: current.index,
                    });
                    if (fromState !== fromProxi)
                        propsMismatches.push(
                            `${name}: argomenti ${fromState} ≠ proxi ${fromProxi}`
                        );
                }
                return getProps();
            }
        );

/**
 * Callback di click per `bindEvents`: registra value/index ricevuti e il proxi al momento del click.
 *
 * @param {Record<string, any>} current
 */
const clickHandler =
    (current) =>
    (
        /** @type {Event} */ _event,
        /** @type {any} */ value,
        /** @type {number} */ index
    ) => {
        const resolve = pendingClick;
        pendingClick = null;
        resolve?.({
            value: clone(value),
            index,
            proxiValue: clone(current.value),
            proxiIndex: current.index,
        });
    };

/** Componente con slot con nome (`main`) e senza nome, radice dell'item di `slot-rows`. */
const Layout = MobJs.createComponent({
    tag: 'test-inv-fuzz-layout',
    component: withWait(({ bindText }) =>
        htmlObject({
            className: 'layout',
            content: [
                {
                    tag: 'b',
                    className: 'layout-title',
                    content: bindText`${'title'}`,
                },
                {
                    className: 'layout-main',
                    content: {
                        tag: 'mobjs-slot',
                        attributes: { name: 'main' },
                    },
                },
                { className: 'layout-rest', content: { tag: 'mobjs-slot' } },
            ],
        })
    ),
    props: {
        title: { __value: '', __type: String },
        proxiToken: { __value: '', __type: String },
    },
});

/** Figlio che riceve la lista via bindProps e la ripete con i propri repeat (cascata bindProps → repeat). */
const ChildList = MobJs.createComponent({
    tag: 'test-inv-fuzz-child-list',
    component: withWait(
        ({ repeat, bindText, bindObject, bindProps, staticProps }) => {
            const checkedProps = checkedPropsFor(bindProps);
            return htmlObject({
                className: 'child-list',
                content: [
                    {
                        tag: 'span',
                        className: 'child-mode',
                        content: bindText`${'mode'}`,
                    },
                    {
                        className: 'tracked child-keyed',
                        content: repeat({
                            ...hooks(),
                            observe: 'entries',
                            key: 'id',
                            render: ({ current }) =>
                                htmlObject({
                                    component: Item,
                                    modules: [
                                        staticProps({
                                            proxiToken:
                                                trackRepeatProxi(current),
                                        }),
                                        checkedProps('child-keyed', current),
                                    ],
                                }),
                        }),
                    },
                    {
                        className: 'tracked child-unkeyed',
                        content: repeat({
                            ...hooks(),
                            observe: 'entries',
                            render: ({ current }) =>
                                htmlObject({
                                    tag: 'span',
                                    attributes: {
                                        [PROXI_TOKEN_ATTR]:
                                            trackRepeatProxi(current),
                                    },
                                    content: bindObject`${() => current.value.label}:${() => current.index}`,
                                }),
                        }),
                    },
                ],
            });
        }
    ),
    props: {
        entries: { __value: [], __type: Array },
        mode: { __value: '', __type: String },
    },
});

const Host = MobJs.createComponent({
    tag: 'test-inv-fuzz-host',
    component: (params) => {
        p = params;
        const {
            repeat,
            invalidate,
            bindProps,
            bindObject,
            bindEvents,
            staticProps,
            getState,
            getProxi,
        } = params;
        const proxi = getProxi();
        const checkedProps = checkedPropsFor(bindProps);

        /** @param {Record<string, any>} current */
        const nativeLabel = (current) => ({
            tag: 'span',
            className: 'native',
            content: bindObject`${() => current.value.label}:${() => current.index}`,
        });

        /** Radice nativa di un repeat interno. */
        const nativeRoot = (/** @type {any} */ { current }) =>
            htmlObject({
                ...nativeLabel(current),
                attributes: { [PROXI_TOKEN_ATTR]: trackRepeatProxi(current) },
            });

        /**
         * Radice componente di un repeat interno.
         *
         * @param {string} name
         */
        const componentRoot =
            (name) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    component: Item,
                    modules: [
                        staticProps({ proxiToken: trackRepeatProxi(current) }),
                        checkedProps(name, current),
                    ],
                });

        /**
         * Item di `keyed-inv` / `unkeyed-inv`: due invalidate, ognuno nel suo contenitore.
         *
         * @param {string} name
         */
        const row =
            (name) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    className: 'row',
                    attributes: {
                        [PROXI_TOKEN_ATTR]: trackRepeatProxi(current),
                    },
                    content: [
                        {
                            className: 'slot-mode',
                            content: invalidate({
                                ...hooks(),
                                observe: ['mode'],
                                render: () =>
                                    htmlObject({
                                        className: 'inv-mode',
                                        content: [
                                            {
                                                tag: 'span',
                                                className: 'mode',
                                                content: getState().mode,
                                            },
                                            {
                                                component: Item,
                                                modules: [
                                                    checkedProps(
                                                        `${name} inv-mode`,
                                                        current
                                                    ),
                                                    bindEvents({
                                                        click: clickHandler(
                                                            current
                                                        ),
                                                    }),
                                                ],
                                            },
                                            nativeLabel(current),
                                            {
                                                className: 'slot-deep',
                                                content: invalidate({
                                                    ...hooks(),
                                                    observe: ['groups'],
                                                    render: () =>
                                                        htmlObject({
                                                            className:
                                                                'inv-deep',
                                                            content: {
                                                                component: Item,
                                                                modules:
                                                                    checkedProps(
                                                                        `${name} inv-deep`,
                                                                        current
                                                                    ),
                                                            },
                                                        }),
                                                }),
                                            },
                                        ],
                                    }),
                            }),
                        },
                        {
                            className: 'slot-items',
                            content: invalidate({
                                ...hooks(),
                                observe: ['items'],
                                render: () =>
                                    htmlObject({
                                        className: 'inv-items',
                                        content: `${current.value.label}:${current.index}`,
                                    }),
                            }),
                        },
                    ],
                });

        /**
         * Blocco con due repeat interni su `items`, dentro un invalidate su `mode`.
         *
         * @param {string} className
         * @param {string} name
         */
        const repeatsBlock = (className, name) =>
            invalidate({
                ...hooks(),
                observe: ['mode'],
                render: () =>
                    htmlObject({
                        className,
                        content: [
                            {
                                tag: 'span',
                                className: 'mode',
                                content: getState().mode,
                            },
                            {
                                className: 'tracked inner-keyed',
                                content: repeat({
                                    ...hooks(),
                                    observe: 'items',
                                    key: 'id',
                                    render: nativeRoot,
                                }),
                            },
                            {
                                className: 'tracked inner-unkeyed',
                                content: repeat({
                                    ...hooks(),
                                    observe: 'items',
                                    render: componentRoot(
                                        `${name} inner-unkeyed`
                                    ),
                                }),
                            },
                        ],
                    }),
            });

        /**
         * Item con radice componente a slot: bindProps al layout, componente nello slot con nome, nodo nativo e
         * invalidate su `mode` nello slot senza nome. Tutti i moduli sono dichiarati dall'host.
         *
         * @param {string} name
         */
        const slotRow =
            (name) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    component: Layout,
                    modules: [
                        staticProps({ proxiToken: trackRepeatProxi(current) }),
                        checkedProps(`${name} layout`, current, () => ({
                            title: current.value.label,
                        })),
                    ],
                    content: [
                        {
                            component: Item,
                            slotPosition: 'main',
                            modules: [
                                checkedProps(`${name} slot-main`, current),
                                bindEvents({ click: clickHandler(current) }),
                            ],
                        },
                        nativeLabel(current),
                        {
                            className: 'slot-inv',
                            content: invalidate({
                                ...hooks(),
                                observe: ['mode'],
                                render: () =>
                                    htmlObject({
                                        className: 'slot-inv-block',
                                        content: [
                                            {
                                                tag: 'span',
                                                className: 'mode',
                                                content: getState().mode,
                                            },
                                            {
                                                component: Item,
                                                modules: checkedProps(
                                                    `${name} slot-inv`,
                                                    current
                                                ),
                                            },
                                        ],
                                    }),
                            }),
                        },
                    ],
                });

        /** Figlio con la lista e il modo via bindProps. */
        const childList = () => ({
            component: ChildList,
            modules: bindProps(() => ({
                entries: proxi.items,
                mode: proxi.mode,
            })),
        });

        return htmlObject({
            className: 'host',
            content: [
                ...SLOT_ROWS.map(({ name, key }) => ({
                    className: `tracked ${name}`,
                    content: repeat({
                        ...hooks(),
                        observe: 'items',
                        ...(key ? { key: 'id' } : {}),
                        render: slotRow(name),
                    }),
                })),
                { className: 'child-top', content: childList() },
                ...ROWS.map(({ name, key }) => ({
                    className: `tracked ${name}`,
                    content: repeat({
                        ...hooks(),
                        observe: 'items',
                        ...(key ? { key: 'id' } : {}),
                        render: row(name),
                    }),
                })),
                {
                    className: 'inv-repeat',
                    content: repeatsBlock('inv-repeat-block', 'inv-repeat'),
                },
                {
                    className: 'tracked nested',
                    content: repeat({
                        ...hooks(),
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
                                        className: 'group-inv',
                                        content: repeatsBlock(
                                            'group-block',
                                            `nested ${current.value.id}`
                                        ),
                                    },
                                    {
                                        className: 'group-child',
                                        content: childList(),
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
        mode: { __value: 'm1', __type: String },
    },
});

/**
 * @param {object} [options]
 * @param {boolean} [options.asyncHooks] - `beforeUpdate` asincrono e `afterUpdate` su ogni repeat/invalidate.
 * @param {boolean} [options.asyncComponents] - Funzione-componente asincrona (attese a rotazione) per `Item`, `Layout`
 *   e `ChildList`.
 */
export const mountInvalidateFuzz = ({
    asyncHooks: withHooks = false,
    asyncComponents: withAsyncComponents = false,
} = {}) => {
    asyncHooks = withHooks;
    asyncComponents = withAsyncComponents;
    return mountApp({
        components: [Host],
        layout: () => htmlObject({ component: Host }),
    });
};

/* ---------------------------------------------------------------- controlli */

/** @type {State} */
const current = { items: [], groups: [{ id: 'g1' }, { id: 'g2' }], mode: 'm1' };

/** @param {Element | null | undefined} element */
const roots = (element) =>
    /** @type {HTMLElement[]} */ ([...(element?.children ?? [])]);

/** @param {string} name */
const container = (name) => document.querySelector(`.host > .${name}`);

/**
 * @param {Element | null | undefined} element
 * @param {string} selector
 */
const one = (element, selector) => element?.querySelector(selector) ?? null;

/** @param {Element | null | undefined} element */
const text = (element) => element?.textContent ?? '∅';

/**
 * Nodi da confrontare dopo il passo: radici dei repeat e blocchi degli invalidate.
 *
 * @typedef {{
 *     rows: Map<string, Map<string | number, { row: HTMLElement; invMode: Element | null; invItems: Element | null; invDeep: Element | null }>>;
 *     invRepeat: Element | null;
 *     groups: Map<string, { group: HTMLElement; block: Element | null; child: Element | null }>;
 *     slotRows: Map<string, Map<string | number, { row: HTMLElement; invBlock: Element | null }>>;
 *     childTop: Element | null;
 * }} Snapshot
 * @returns {Snapshot}
 */
const snapshot = () => ({
    rows: new Map(
        ROWS.map(({ name, key }) => {
            const items = rendered(current.items, key);
            return [
                name,
                new Map(
                    roots(container(name)).map((row, i) => [
                        key ? (items[i]?.id ?? `?${i}`) : i,
                        {
                            row,
                            invMode: one(
                                row,
                                ':scope > .slot-mode > .inv-mode'
                            ),
                            invItems: one(
                                row,
                                ':scope > .slot-items > .inv-items'
                            ),
                            invDeep: one(row, '.slot-deep > .inv-deep'),
                        },
                    ])
                ),
            ];
        })
    ),
    invRepeat: one(container('inv-repeat'), ':scope > .inv-repeat-block'),
    groups: new Map(
        roots(container('nested')).map((group) => [
            group.getAttribute('data-group') ?? '',
            {
                group,
                block: one(group, ':scope > .group-inv > .group-block'),
                child: one(group, ':scope > .group-child > .child-list'),
            },
        ])
    ),
    slotRows: new Map(
        SLOT_ROWS.map(({ name, key }) => {
            const items = rendered(current.items, key);
            return [
                name,
                new Map(
                    roots(container(name)).map((row, i) => [
                        key ? (items[i]?.id ?? `?${i}`) : i,
                        {
                            row,
                            invBlock: one(row, '.slot-inv > .slot-inv-block'),
                        },
                    ])
                ),
            ];
        })
    ),
    childTop: one(container('child-top'), ':scope > .child-list'),
});

/**
 * Contenuto di un `ChildList` (lista e modo ricevuti via bindProps).
 *
 * @param {string} label
 * @param {Element | null} child
 * @param {string[]} problems
 */
const checkChildList = (label, child, problems) => {
    if (!child) {
        problems.push(`${label}: figlio mancante`);
        return;
    }
    const actual = [
        text(one(child, ':scope > .child-mode')),
        roots(one(child, ':scope > .child-keyed')).map(text).join(','),
        roots(one(child, ':scope > .child-unkeyed')).map(text).join(','),
    ].join(' | ');
    const expected = [
        current.mode,
        rendered(current.items, true)
            .map(({ label }) => label)
            .join(','),
        current.items.map(({ label }, i) => `${label}:${i}`).join(','),
    ].join(' | ');
    if (actual !== expected)
        problems.push(`${label}: [${actual}] ≠ atteso [${expected}]`);
};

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
 * Contenuto di un blocco con i due repeat interni.
 *
 * @param {string} label
 * @param {Element | null} block
 * @param {string[]} problems
 */
const checkRepeatsBlock = (label, block, problems) => {
    if (!block) {
        problems.push(`${label}: blocco dell'invalidate mancante`);
        return;
    }
    const mode = text(one(block, ':scope > .mode'));
    if (mode !== current.mode)
        problems.push(`${label}: modo ${mode} ≠ atteso ${current.mode}`);

    const keyed = roots(one(block, ':scope > .inner-keyed'))
        .map(text)
        .join(',');
    const expectedKeyed = rendered(current.items, true)
        .map((item, i) => `${item.label}:${i}`)
        .join(',');
    if (keyed !== expectedKeyed)
        problems.push(
            `${label} inner-keyed: [${keyed}] ≠ atteso [${expectedKeyed}]`
        );

    const unkeyed = roots(one(block, ':scope > .inner-unkeyed'))
        .map(text)
        .join(',');
    const expectedUnkeyed = current.items.map(({ label }) => label).join(',');
    if (unkeyed !== expectedUnkeyed)
        problems.push(
            `${label} inner-unkeyed: [${unkeyed}] ≠ atteso [${expectedUnkeyed}]`
        );
};

/**
 * Nodo dell'invalidate conservato se la prop osservata non è cambiata, nuovo se è cambiata.
 *
 * @param {string} label
 * @param {Element | null} before
 * @param {Element | null} after
 * @param {boolean} changed
 * @param {string[]} problems
 */
const checkRebuilt = (label, before, after, changed, problems) => {
    if (!before || !after) return;
    if (changed && before === after)
        problems.push(`${label}: prop osservata cambiata ma non ricostruito`);
    if (!changed && before !== after)
        problems.push(`${label}: ricostruito senza cambi della prop osservata`);
};

/**
 * @param {string} step
 * @param {Snapshot} before
 * @param {State} previous
 */
const checkState = async (step, before, previous) => {
    /** @type {string[]} */
    const problems = [];

    takeProxiCheckCount();
    await assertModulesConsistent();
    const tracked = document.querySelectorAll('.tracked > *').length;
    eq(takeProxiCheckCount(), tracked, `${step}: proxi confrontati`);
    problems.push(...propsMismatches.splice(0));

    const itemsChanged =
        JSON.stringify(previous.items) !== JSON.stringify(current.items);
    const modeChanged = previous.mode !== current.mode;
    const groupsChanged =
        JSON.stringify(previous.groups) !== JSON.stringify(current.groups);

    // Item con due invalidate.
    for (const { name, key } of ROWS) {
        const items = rendered(current.items, key);
        const rows = roots(container(name));
        const actual = rows
            .map((row) =>
                [
                    text(one(row, '.inv-mode > .mode')),
                    text(one(row, '.inv-mode > .item')),
                    text(one(row, '.inv-mode > .native')),
                    text(one(row, '.inv-deep > .item')),
                    text(one(row, '.inv-items')),
                ].join('/')
            )
            .join(',');
        const expected = items
            .map(
                ({ label }, i) =>
                    `${current.mode}/${label}/${label}:${i}/${label}/${label}:${i}`
            )
            .join(',');
        if (actual !== expected)
            problems.push(`${name}: [${actual}] ≠ atteso [${expected}]`);

        const old = before.rows.get(name) ?? new Map();
        rows.forEach((row, i) => {
            const id = key ? items[i]?.id : i;
            const prev = old.get(id);
            if (!prev) return;
            if (prev.row !== row) {
                problems.push(
                    `${name}: ${key ? `key ${id}` : `posizione ${i}`} ricreata invece di essere conservata`
                );
                return;
            }
            checkRebuilt(
                `${name}[${i}] invalidate mode`,
                prev.invMode,
                one(row, ':scope > .slot-mode > .inv-mode'),
                modeChanged,
                problems
            );
            // Annidato nell'invalidate su `mode`: ricostruito anche quando si ricostruisce il padre.
            checkRebuilt(
                `${name}[${i}] invalidate annidato (groups)`,
                prev.invDeep,
                one(row, '.slot-deep > .inv-deep'),
                groupsChanged || modeChanged,
                problems
            );
            checkRebuilt(
                `${name}[${i}] invalidate items`,
                prev.invItems,
                one(row, ':scope > .slot-items > .inv-items'),
                itemsChanged,
                problems
            );
        });
    }

    // Item con radice a slot.
    for (const { name, key } of SLOT_ROWS) {
        const items = rendered(current.items, key);
        const rows = roots(container(name));
        const actual = rows
            .map((row) =>
                [
                    text(one(row, '.layout-title')),
                    text(one(row, '.layout-main .item')),
                    text(one(row, '.layout-rest .native')),
                    text(one(row, '.slot-inv-block > .mode')),
                    text(one(row, '.slot-inv-block > .item')),
                ].join('/')
            )
            .join(',');
        const expected = items
            .map(
                ({ label }, i) =>
                    `${label}/${label}/${label}:${i}/${current.mode}/${label}`
            )
            .join(',');
        if (actual !== expected)
            problems.push(`${name}: [${actual}] ≠ atteso [${expected}]`);

        const old = before.slotRows.get(name) ?? new Map();
        rows.forEach((row, i) => {
            const id = key ? items[i]?.id : i;
            const prev = old.get(id);
            if (!prev) return;
            if (prev.row !== row) {
                problems.push(
                    `${name}: ${key ? `key ${id}` : `posizione ${i}`} ricreata invece di essere conservata`
                );
                return;
            }
            checkRebuilt(
                `${name}[${i}] invalidate nello slot`,
                prev.invBlock,
                one(row, '.slot-inv > .slot-inv-block'),
                modeChanged,
                problems
            );
        });
    }

    // Figlio con la lista via bindProps.
    const childTop = one(container('child-top'), ':scope > .child-list');
    checkChildList('child-top', childTop, problems);
    if (before.childTop && before.childTop !== childTop)
        problems.push('child-top: figlio ricreato');

    // Invalidate con repeat.
    const invRepeat = one(
        container('inv-repeat'),
        ':scope > .inv-repeat-block'
    );
    checkRepeatsBlock('inv-repeat', invRepeat, problems);
    checkRebuilt(
        'inv-repeat',
        before.invRepeat,
        invRepeat,
        modeChanged,
        problems
    );

    // Repeat → invalidate → repeat.
    const groups = rendered(current.groups, true);
    const groupNodes = roots(container('nested'));
    const groupIds = groupNodes
        .map((group) => group.getAttribute('data-group'))
        .join(',');
    const expectedGroupIds = groups.map(({ id }) => id).join(',');
    if (groupIds !== expectedGroupIds)
        problems.push(
            `nested: gruppi [${groupIds}] ≠ attesi [${expectedGroupIds}]`
        );
    for (const group of groupNodes) {
        const id = group.getAttribute('data-group') ?? '';
        const block = one(group, ':scope > .group-inv > .group-block');
        checkRepeatsBlock(`nested ${id}`, block, problems);
        const child = one(group, ':scope > .group-child > .child-list');
        checkChildList(`nested ${id} child`, child, problems);
        const prev = before.groups.get(id);
        if (!prev) continue;
        if (prev.group !== group)
            problems.push(`nested: gruppo ${id} ricreato`);
        else if (prev.child && prev.child !== child)
            problems.push(`nested: figlio del gruppo ${id} ricreato`);
        else
            checkRebuilt(
                `nested ${id} invalidate`,
                prev.block,
                block,
                modeChanged,
                problems
            );
    }

    // Eventi: componente dentro l'invalidate dell'item, componente nello slot con nome.
    const clickable = [
        ...ROWS.map((row) => ({ ...row, selector: '.inv-mode > .item' })),
        ...SLOT_ROWS.map((row) => ({ ...row, selector: '.layout-main .item' })),
    ];
    for (const { name, key, selector } of clickable) {
        const items = rendered(current.items, key);
        for (const [i, row] of roots(container(name)).entries()) {
            const target = /** @type {HTMLElement | null} */ (
                one(row, selector)
            );
            if (!target) continue;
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
            const fromState = JSON.stringify({
                value: record.value,
                index: record.index,
            });
            if (fromProxi !== expected)
                problems.push(
                    `${name}[${i}] click: proxi ${fromProxi} ≠ atteso ${expected}`
                );
            if (fromState !== expected)
                problems.push(
                    `${name}[${i}] click: value/index ${fromState} ≠ atteso ${expected}`
                );
        }
    }

    if (problems.length > 0)
        throw new Error(
            `${step}\nprima: ${JSON.stringify(previous)}\ndopo:  ${JSON.stringify(current)}\n${problems.join('\n')}`
        );
};

/**
 * Valore che resta nello store dopo più `setState` della stessa prop nello stesso tick: il primo che la cambia
 * (freeze del watch).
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
 * Applica uno o più aggiornamenti nello stesso tick e controlla tutto.
 *
 * @param {string} step
 * @param {Partial<State>[]} updates
 * @param {Partial<State>} [late] - Solo con `asyncHooks`: aggiornamento di prop NON toccate da `updates` (quindi non
 *   congelate), applicato un task dopo, mentre i moduli del primo aggiornamento aspettano in `beforeUpdate`.
 * @param {{ wait: () => Promise<any>; update: Partial<State> }[]} [storm] - Aggiornamenti successivi su prop
 *   qualsiasi, ognuno dopo la propria attesa, mentre i moduli lavorano (attese di `beforeUpdate`, del parse, dei
 *   componenti asincroni). L'esito di ogni `setState` dipende dal momento (prop congelata o no): lo stato atteso si
 *   legge dallo store dopo la scrittura. Senza i controlli sui nodi conservati/ricostruiti: tra due controlli una prop
 *   può cambiare e tornare al valore di partenza.
 */
export const apply = async (step, updates, late, storm = []) => {
    const taken = snapshot();

    /** @type {Snapshot} */
    const before =
        storm.length > 0
            ? {
                  rows: new Map(),
                  invRepeat: null,
                  groups: new Map(),
                  slotRows: new Map(),
                  childTop: taken.childTop,
              }
            : taken;
    const previous = { ...current };

    for (const update of updates)
        for (const [prop, value] of Object.entries(update))
            p.setState(prop, value);

    if (late) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        for (const [prop, value] of Object.entries(late))
            p.setState(prop, value);
    }

    /** @type {(keyof State)[]} */
    const props = ['items', 'groups', 'mode'];
    for (const prop of props)
        /** @type {any} */ (current)[prop] = firstChange(
            current[prop],
            [...updates, late ?? {}].flatMap((update) =>
                prop in update ? [update[prop]] : []
            )
        );

    const stored = JSON.stringify(
        Object.fromEntries(props.map((prop) => [prop, p.getState()[prop]]))
    );
    const expected = JSON.stringify(current);
    if (stored !== expected)
        throw new Error(
            `${step}: store ${stored} ≠ atteso (primo aggiornamento che cambia la prop) ${expected}`
        );

    for (const { wait, update } of storm) {
        await wait();
        for (const [prop, value] of Object.entries(update)) {
            p.setState(prop, value);
            const now = JSON.stringify(p.getState()[prop]);
            const kept = JSON.stringify(/** @type {any} */ (current)[prop]);
            if (now !== kept && now !== JSON.stringify(value))
                throw new Error(
                    `${step}: ${prop} nello store ${now}, né il valore precedente ${kept} né quello scritto ${JSON.stringify(value)}`
                );
            /** @type {any} */ (current)[prop] = clone(p.getState()[prop]);
        }
    }

    await checkState(step, before, previous);

    // `settle` (MobJs.tick) deve aver atteso ogni `beforeUpdate`. `afterUpdate` parte anche alla creazione di ogni
    // modulo, quindi non si confronta con il numero di `beforeUpdate`.
    if (hookStats.pending !== 0)
        throw new Error(
            `${step}: ${hookStats.pending} beforeUpdate ancora in attesa dopo il tick`
        );
    if (componentStats.pending !== 0)
        throw new Error(
            `${step}: ${componentStats.pending} componenti asincroni ancora in attesa dopo il tick`
        );
};

/* ---------------------------------------------------------------- fuzz */

const KEYS = ['a', 'b', 'c', 'd', 'e', 'f'];
const GROUP_KEYS = ['g1', 'g2', 'g3'];
const MODES = ['m1', 'm2', 'm3'];

/**
 * Sequenza casuale deterministica: operazioni di `OPS` su `items`, mutazioni dei gruppi, cambi di modo, e più
 * `setState` di prop diverse nello stesso tick in ordine casuale.
 *
 * @param {number} seed
 * @param {number} steps
 * @param {object} [options]
 * @param {boolean} [options.late] - Con `asyncHooks`: in circa un passo su tre un secondo aggiornamento, su una prop
 *   non toccata dal primo, arriva mentre i moduli aspettano in `beforeUpdate`.
 * @param {boolean} [options.storm] - In circa due passi su tre, da uno a tre aggiornamenti successivi su prop
 *   qualsiasi (anche quelle del primo), ognuno dopo un'attesa casuale tra microtask e 45ms: cadono durante
 *   `beforeUpdate`, durante il parse, tra la fine del parse e `afterUpdate`, o a modulo fermo. La sequenza è
 *   deterministica per seed, il momento esatto in cui cade ogni scrittura no.
 */
export const runInvalidateFuzz = async (
    seed,
    steps,
    { late = false, storm = false } = {}
) => {
    const rng = createRng(seed);
    const pick = (/** @type {string[]} */ array) =>
        array[Math.floor(rng() * array.length)];
    const ctx = { rng, newKey: () => pick(KEYS) };
    const opNames = Object.keys(OPS);

    /** @param {Group[]} groups */
    const mutateGroups = (groups) => {
        const roll = rng();
        if (roll < 0.3) return shuffle(rng, groups);
        if (roll < 0.6) return [...groups, { id: pick(GROUP_KEYS) }];
        return groups.filter(() => rng() < 0.6);
    };

    /**
     * Un aggiornamento casuale, con il nome per il titolo del test.
     *
     * @param {Entry[]} items - Lista di partenza per le operazioni su `items`.
     * @returns {[string, Partial<State>]}
     */
    const randomUpdate = (items) => {
        const roll = rng();
        if (roll < 0.5) {
            const opName = pick(opNames);
            return [opName, { items: OPS[opName](items, ctx) }];
        }
        if (roll < 0.7)
            return ['gruppi', { groups: mutateGroups(current.groups) }];
        const mode = pick(MODES);
        return [`modo ${mode}`, { mode }];
    };

    /** @type {[string, () => Promise<any>][]} */
    const STORM_WAITS = [
        ['microtask', () => Promise.resolve()],
        ['task', () => new Promise((resolve) => setTimeout(resolve, 0))],
        [
            'frame',
            () => new Promise((resolve) => requestAnimationFrame(resolve)),
        ],
        ...[3, 8, 20, 45].map(
            (ms) =>
                /** @type {[string, () => Promise<any>]} */ ([
                    `${ms}ms`,
                    () => new Promise((resolve) => setTimeout(resolve, ms)),
                ])
        ),
    ];

    /**
     * Aggiornamenti successivi del passo: ognuno parte dalla lista scritta dal precedente (che lo store può aver
     * scartato: resta comunque un valore valido).
     *
     * @returns {{ label: string; wait: () => Promise<any>; update: Partial<State> }[]}
     */
    const randomStorm = () => {
        if (!storm || rng() > 0.65) return [];
        const count = 1 + Math.floor(rng() * 3);
        return Array.from({ length: count }).reduce(
            (
                /** @type {{ label: string; wait: () => Promise<any>; update: Partial<State> }[]} */ acc
            ) => {
                const [waitLabel, wait] =
                    STORM_WAITS[Math.floor(rng() * STORM_WAITS.length)];
                const lastItems = acc.findLast(({ update }) => update.items)
                    ?.update.items;
                const [label, update] = randomUpdate(
                    lastItems ?? current.items
                );
                return [
                    ...acc,
                    { label: `${waitLabel}: ${label}`, wait, update },
                ];
            },
            []
        );
    };

    await test(`seed ${seed}: partenza`, () =>
        apply('partenza', [{ items: KEYS.slice(0, 3).map(entry) }]));

    for (let step = 1; step <= steps; step++) {
        const count = rng() < 0.3 ? 2 + Math.floor(rng() * 2) : 1;
        const updates = Array.from({ length: count }).reduce(
            (/** @type {[string, Partial<State>][]} */ acc) => {
                const lastItems = acc.findLast(
                    ([, update]) => update.items
                )?.[1].items;
                return [...acc, randomUpdate(lastItems ?? current.items)];
            },
            []
        );
        const touched = new Set(
            updates.flatMap(([, update]) => Object.keys(update))
        );
        const candidate =
            late && rng() < 0.35 ? randomUpdate(current.items) : undefined;
        const lateUpdate =
            candidate &&
            !Object.keys(candidate[1]).some((prop) => touched.has(prop))
                ? candidate
                : undefined;
        const stormUpdates = randomStorm();
        const name = `seed ${seed} #${step} ${count > 1 ? 'stesso tick: ' : ''}${updates.map(([label]) => label).join(' + ')}${lateUpdate ? ` · durante l'attesa: ${lateUpdate[0]}` : ''}${stormUpdates.length > 0 ? ` · poi ${stormUpdates.map(({ label }) => label).join(' → ')}` : ''}`;
        await test(name, () =>
            apply(
                name,
                updates.map(([, update]) => update),
                lateUpdate?.[1],
                stormUpdates
            )
        );
    }
};
