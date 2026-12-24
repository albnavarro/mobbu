/**
 * Cosa osservano bindText/bindObject/bindEffect e quando si scollegano. Gira NEL BROWSER.
 *
 * Un bind osserva gli `observe` espliciti, le prop lette a ogni disegno e le prop delle sole liste (repeat/invalidate)
 * dello scope che contengono il suo nodo: sono le uniche che possono toglierlo. La pulizia per tutti i tipi di lista è in
 * `bind-cleanup.test.js`, gli aggiornamenti in `bind-update.test.js`.
 *
 * I watcher si contano in `watcherByProp` dello store del componente (come in `bind-cleanup.test.js`).
 *
 * Spec: modules/bind-watcher/index.js, modules/module-containers/index.js; doc/ARCHITETTURA.md I14.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { storeMap } from '../../../src/js/mob/mob-core/store/store-map.js';
import {
    afterEach,
    done,
    eq,
    frames,
    ok,
    test,
} from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {Record<string, any>} */
const hosts = {};

/**
 * @param {string} tag
 * @param {string} prop
 * @returns {number}
 */
const watchers = (tag, prop) => {
    const store = MobJsInternal.componentMap.get(hosts[tag].id)?.state;
    return storeMap.get(store.getId()).watcherByProp.get(prop)?.size ?? 0;
};

const settle = async () => {
    await settleQueues();
    await frames(3);
};

/**
 * @param {string} tag
 * @param {string} prop
 * @param {any} value
 */
const set = async (tag, prop, value) => {
    hosts[tag].setState(prop, value);
    await settle();
};

/**
 * @param {string} selector
 * @returns {HTMLElement}
 */
const find = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

/** @param {string[]} ids */
const list = (...ids) => ids.map((id) => ({ id, name: id.toUpperCase() }));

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
            rows: { __value: [], __type: Array },
            other: { __value: list('o'), __type: Array },
            flag: { __value: false, __type: Boolean },
            label: { __value: 'L', __type: String },
            count: { __value: 0, __type: Number },
        },
    });

/** Figlio con uno slot. */
const Box = MobJs.createComponent({
    tag: 'watch-box',
    component: () =>
        htmlObject({ className: 'box', content: { tag: 'mobjs-slot' } }),
});

const Leaf = MobJs.createComponent({
    tag: 'watch-leaf',
    component: () => htmlObject({ className: 'leaf', content: 'leaf' }),
});

/** Nodo semplice che legge solo `flag`: solo la lista può scollegarlo. */
const flagNode = ({ bindEffect, getProxi }, className = 'flag-node') => {
    const proxi = getProxi();
    return htmlObject({
        className,
        modules: bindEffect({ toggleClass: { on: () => proxi.flag } }),
    });
};

/** @type {[string, string, (params: any) => any][]} */
const removable = [
    ['nodo semplice', 'watch-plain', (params) => flagNode(params)],
    [
        'nodo semplice, effetto senza letture',
        'watch-static',
        ({ bindEffect }) =>
            htmlObject({
                className: 'static-node',
                modules: bindEffect({ toggleClass: { on: () => true } }),
            }),
    ],
    [
        'bindEffect sull’istanza di un componente',
        'watch-instance',
        ({ bindEffect, getProxi }) => {
            const proxi = getProxi();
            return htmlObject({
                component: Leaf,
                modules: bindEffect({ toggleClass: { on: () => proxi.flag } }),
            });
        },
    ],
    [
        'bind nello slot di un figlio',
        'watch-slot',
        (params) => {
            const proxi = params.getProxi();
            return htmlObject({
                component: Box,
                content: [
                    flagNode(params),
                    {
                        tag: 'span',
                        content: params.bindObject`${() => proxi.label}`,
                    },
                    { tag: 'span', content: params.bindText`${'label'}` },
                ],
            });
        },
    ],
];

const Removable = removable.map(([, tag, item]) =>
    createHost(tag, (params) => ({
        content: params.repeat({
            observe: 'rows',
            key: 'id',
            render: () => htmlObject({ content: item(params) }),
        }),
    }))
);

/** Il contenitore del repeat è prima il segnaposto di Box, poi il nodo reale. */
const SlotContainer = createHost('watch-slot-container', (params) => ({
    component: Box,
    content: params.repeat({
        observe: 'rows',
        key: 'id',
        render: () => flagNode(params),
    }),
}));

const Dependencies = createHost(
    'watch-dependencies',
    ({ bindEffect, bindObject, getProxi, repeat }) => {
        const proxi = getProxi();

        return [
            {
                content: repeat({
                    observe: 'rows',
                    key: 'id',
                    render: ({ current }) =>
                        htmlObject({
                            className: 'explicit',
                            content: bindObject`${{ observe: 'flag', value: () => current.value.name }}`,
                        }),
                }),
            },
            {
                content: repeat({
                    observe: 'other',
                    render: () => htmlObject({ className: 'other' }),
                }),
            },
            {
                className: 'mixed',
                content: bindObject`${() => proxi.count}|${{ observe: 'flag', value: () => proxi.label }}|${{ value: () => proxi.other.length }}`,
            },
            {
                className: 'outside',
                modules: bindEffect({ toggleClass: { on: () => proxi.flag } }),
            },
        ];
    }
);

const ByHand = createHost('watch-by-hand', (params) => [
    flagNode(params, 'by-hand'),
]);

const components = [...Removable, SlotContainer, Dependencies, ByHand];

await mountApp({
    components: [...components, Box, Leaf],
    layout: () =>
        htmlObject({ content: components.map((component) => ({ component })) }),
});
await settle();

afterEach(() => assertModulesConsistent());

const props = ['rows', 'other', 'flag', 'label', 'count'];

/** @param {string} tag */
const snapshot = (tag) =>
    props.map((prop) => `${prop} ${watchers(tag, prop)}`).join(', ');

for (const [name, tag] of [
    ...removable,
    ['repeat direttamente nello slot di un figlio', 'watch-slot-container'],
]) {
    await test(`${name}: la riga tolta scollega i suoi watcher`, async () => {
        const empty = snapshot(tag);

        await set(tag, 'rows', list('a', 'b', 'c'));
        ok(
            watchers(tag, 'rows') > 1,
            'la lista che contiene il nodo è osservata'
        );

        await set(tag, 'rows', list('b'));
        await set(tag, 'rows', []);
        eq(snapshot(tag), empty);
    });
}

/**
 * Il primo disegno di bindEffect è in un frame. Con `requestAnimationFrame` fermo (tab in background, frame lungo) la
 * lista può togliere la riga prima: il disegno arriva a bind già scollegato e non deve ricollegarlo.
 */
await test('riga tolta prima del primo disegno: nessun watcher residuo', async () => {
    const tag = 'watch-plain';
    const empty = snapshot(tag);
    const native = globalThis.requestAnimationFrame;
    /** @type {FrameRequestCallback[]} */
    const waiting = [];
    await frames(2);

    globalThis.requestAnimationFrame = (fn) => waiting.push(fn);
    try {
        hosts[tag].setState('rows', list('a', 'b'));
        await MobJs.tick();
        hosts[tag].setState('rows', []);
        await MobJs.tick();
        await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
        globalThis.requestAnimationFrame = native;
        for (const fn of waiting) native(fn);
    }

    await settle();
    eq(snapshot(tag), empty);
});

await test('observe esplicito in un repeat: legge `current` aggiornato quando cambia la lista', async () => {
    const tag = 'watch-dependencies';
    await set(tag, 'rows', [{ id: 'a', name: 'uno' }]);
    eq(find('.explicit').textContent, 'uno');

    await set(tag, 'rows', [{ id: 'a', name: 'due' }]);
    eq(find('.explicit').textContent, 'due');
    await set(tag, 'rows', []);
});

await test('bindObject con valori misti: automatici tracciati, `observe` esplicito no', async () => {
    const tag = 'watch-dependencies';
    eq(find('.mixed').textContent, '0|L|1');

    await set(tag, 'label', 'M');
    eq(find('.mixed').textContent, '0|L|1', 'label non è una dipendenza');

    await set(tag, 'flag', true);
    eq(find('.mixed').textContent, '0|M|1', 'observe esplicito');

    await set(tag, 'count', 1);
    eq(find('.mixed').textContent, '1|M|1', 'funzione');

    await set(tag, 'other', list('o', 'p'));
    eq(find('.mixed').textContent, '1|M|2', 'value senza observe');
});

await test('bind fuori dalle liste: non osserva le loro prop', async () => {
    const tag = 'watch-dependencies';

    /**
     * `rows`: solo il suo repeat. `other`: il suo repeat e `.mixed`, che la legge.
     */
    eq(watchers(tag, 'rows'), 1);
    eq(watchers(tag, 'other'), 2);
});

await test('nodo tolto a mano: si scollega al primo cambio di una sua dipendenza', async () => {
    const tag = 'watch-by-hand';
    eq(watchers(tag, 'flag'), 1);

    find('.by-hand').remove();
    await set(tag, 'rows', list('a'));
    eq(watchers(tag, 'flag'), 1, 'nessuna lista contiene il nodo');

    await set(tag, 'flag', true);
    eq(watchers(tag, 'flag'), 0);
});

done();
