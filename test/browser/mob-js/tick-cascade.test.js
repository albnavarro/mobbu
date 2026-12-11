/**
 * `MobJs.tick()` attende tutta la cascata: bindProps verso il figlio → repeat/invalidate del figlio → bindProps dei
 * nipoti. Gira NEL BROWSER.
 *
 * INCOERENZA 30 (corretta): il watcher di `bindProps` attendeva `repeaterTick()`/`invalidateTick()` prima di
 * registrarsi nella coda principale; in quell'intervallo la coda era vuota e `tick()` si risolveva a cascata in corso.
 *
 * Qui si usa SOLO `await MobJs.tick()`, senza i frame di `settle()`: i controlli leggono lo stato dei componenti e il
 * numero di nodi (creati in modo sincrono a fine repeat/invalidate), non classi o testo applicati nel frame.
 *
 * Spec: docs/data/mob-js/tick.json ("awaits full computation of bindProps, repeaters, invalidate"),
 * mob-js/queque/readme.md; test/docs/MOB-JS.md §3.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { test, eq, frames, done } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

/** @type {Record<string, any>} */
let root = {};

/**
 * Parametri delle foglie montate, per id dell'item.
 *
 * @type {Map<string, Record<string, any>>}
 */
const leaves = new Map();

const Leaf = MobJs.createComponent({
    tag: 'test-tick-leaf',
    component: (params) => {
        const { getState, onMount } = params;
        const { itemId, zone } = getState();
        const key = `${zone}:${itemId}`;
        leaves.set(key, params);
        onMount(() => () => {
            if (leaves.get(key) === params) leaves.delete(key);
        });
        return htmlObject({ className: 'leaf' });
    },
    props: {
        itemId: { __value: '', __type: String },
        zone: { __value: '', __type: String },
        label: { __value: '', __type: String },
        active: { __value: false, __type: Boolean },
    },
});

const Group = MobJs.createComponent({
    tag: 'test-tick-group',
    component: ({
        repeat,
        invalidate,
        bindProps,
        staticProps,
        getProxi,
        getState,
    }) => {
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
                                component: Leaf,
                                modules: [
                                    staticProps({
                                        itemId: current.value.id,
                                        zone: 'repeat',
                                    }),
                                    bindProps(() => ({
                                        label: current.value.label,
                                        active: proxi.active,
                                    })),
                                ],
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
                                            component: Leaf,
                                            modules: [
                                                staticProps({
                                                    itemId: child.id,
                                                    zone: 'invalidate',
                                                    label: child.label,
                                                }),
                                                bindProps(() => ({
                                                    active: proxi.active,
                                                })),
                                            ],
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

const Root = MobJs.createComponent({
    tag: 'test-tick-root',
    component: (params) => {
        root = params;
        const { repeat, bindProps, getProxi } = params;
        const proxi = getProxi();
        return htmlObject({
            className: 'root',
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
        });
    },
    state: {
        groups: {
            __value: [{ id: 'g1', children: [{ id: 'a', label: 'A' }] }],
            __type: Array,
        },
        active: { __value: false, __type: Boolean },
    },
});

await mountApp({
    components: [Root],
    layout: () => htmlObject({ component: Root }),
});

/** @param {string} selector */
const count = (selector) => document.querySelectorAll(selector).length;

const busy = () =>
    MobJsInternal.queque.size +
    MobJsInternal.repeaterQueque.size +
    MobJsInternal.invalidateQueque.size;

/**
 * Dopo `tick()` nessuna operazione deve più entrare nelle code: massimo osservato nei frame successivi.
 *
 * @param {number} [n]
 * @returns {Promise<number>}
 */
const lateActivity = async (n = 10) => {
    let max = 0;
    for (let i = 0; i < n; i++) {
        await frames(1);
        max = Math.max(max, busy());
    }
    return max;
};

/**
 * Stato `prop` di tutte le foglie montate, ordinato per chiave.
 *
 * @param {string} prop
 */
const leafStates = (prop) =>
    [...leaves.entries()]
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([key, params]) => `${key}=${params.getState()[prop]}`)
        .join();

await test('stato iniziale', () => {
    eq(count('.group'), 1);
    eq(count('.group-repeat .leaf'), 1);
    eq(count('.group-invalidate .leaf'), 1);
});

await test('bindProps → repeat/invalidate del figlio: nodi creati al termine di tick()', async () => {
    for (let n = 2; n <= 5; n++) {
        root.setState('groups', [
            {
                id: 'g1',
                children: Array.from({ length: n }, (_, k) => ({
                    id: `n${n}k${k}`,
                    label: `L${n}`,
                })),
            },
        ]);
        await MobJs.tick();
        eq(busy(), 0, `n=${n}: code vuote`);
        eq(count('.group-repeat .leaf'), n, `n=${n}: foglie del repeat`);
        eq(
            count('.group-invalidate .leaf'),
            n,
            `n=${n}: foglie dell'invalidate`
        );
        eq(await lateActivity(), 0, `n=${n}: nessuna attività dopo tick()`);
    }
});

await test('bindProps → repeat con key → bindProps dei nipoti: stato dei nipoti aggiornato al termine di tick()', async () => {
    root.setState('groups', [
        {
            id: 'g1',
            children: [
                { id: 'x', label: 'X1' },
                { id: 'y', label: 'Y1' },
            ],
        },
    ]);
    await MobJs.tick();
    eq(
        leafStates('label'),
        'invalidate:x=X1,invalidate:y=Y1,repeat:x=X1,repeat:y=Y1'
    );

    // Stesse key, label diversa: il repeat non ricrea le foglie, la label arriva dal bindProps del nipote.
    const kept = leaves.get('repeat:x');
    root.setState('groups', [
        {
            id: 'g1',
            children: [
                { id: 'x', label: 'X2' },
                { id: 'y', label: 'Y2' },
            ],
        },
    ]);
    await MobJs.tick();
    eq(leaves.get('repeat:x'), kept, 'foglia con key conservata');
    eq(
        leafStates('label'),
        'invalidate:x=X2,invalidate:y=Y2,repeat:x=X2,repeat:y=Y2'
    );
    eq(await lateActivity(), 0, 'nessuna attività dopo tick()');
});

await test('bindProps su due livelli (root → group → leaf): stato dei nipoti aggiornato al termine di tick()', async () => {
    for (const active of [true, false, true]) {
        root.setState('active', active);
        await MobJs.tick();
        eq(
            leafStates('active'),
            `invalidate:x=${active},invalidate:y=${active},repeat:x=${active},repeat:y=${active}`
        );
        eq(
            await lateActivity(),
            0,
            `active=${active}: nessuna attività dopo tick()`
        );
    }
});

await test('repeat esterno + figli nuovi nello stesso aggiornamento: tutto montato al termine di tick()', async () => {
    root.setState('groups', [
        { id: 'g1', children: [{ id: 'x', label: 'X3' }] },
        {
            id: 'g2',
            children: [
                { id: 'p', label: 'P' },
                { id: 'q', label: 'Q' },
            ],
        },
    ]);
    await MobJs.tick();
    eq(count('.group'), 2);
    eq(count('.group-repeat .leaf'), 3);
    eq(count('.group-invalidate .leaf'), 3);
    eq(
        leafStates('label'),
        'invalidate:p=P,invalidate:q=Q,invalidate:x=X3,repeat:p=P,repeat:q=Q,repeat:x=X3'
    );
    eq(await lateActivity(), 0, 'nessuna attività dopo tick()');
});

done();
