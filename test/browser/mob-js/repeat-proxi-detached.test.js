/**
 * repeat: il proxi `current` letto dopo che il suo item (o l'intero repeat) è stato rimosso non genera errori. Gira NEL
 * BROWSER.
 *
 * Il proxi è una closure del `render` e può essere letto dopo la rimozione dell'item: bindObject/bindText che scattano
 * ancora una volta (nodo raccolto via WeakRef), callback utente differite, cleanup. Protezioni in
 * `src/js/mob/mob-js/modules/repeater/update/get-proxi.js` (comportamento non documentato, fissato dal codice):
 *
 * - **repeat distrutto** (istanza tolta da `repeatInstancesMap`: scope rimosso, item esterno rimosso, re-render
 *   dell'invalidate che lo contiene): `value` e `index` valgono `REPEAT_PROXI_FAIL`. Proxi creato a repeat già
 *   distrutto: stessa risposta per ogni prop;
 * - **repeat vivo, item rimosso** (con o senza key): `value` è un valore qualsiasi della lista o l'ultimo letto,
 *   `index` è limitato a `[0, lunghezza - 1]`.
 *
 * È solo una misura di sicurezza contro i crash (decisione dell'utente, 2026-12-13): a repeat vivo il valore restituito
 * è indifferente, il test richiede solo che sia un oggetto (accesso di primo livello sicuro) e un indice nell'intervallo.
 * `REPEAT_PROXI_FAIL` invece è fissato: la libreria lo usa per saltare il render di item di un repeat distrutto
 * (`update/utils.js`). In tutti i casi `current.value.label` (accesso di primo livello) non lancia; un accesso più
 * profondo su `REPEAT_PROXI_FAIL` lancerebbe, i moduli bind controllano `isConnected` prima di leggere il proxi. Le letture non lasciano effetti: dopo,
 * lo stato interno resta coerente (`afterEach(assertModulesConsistent)`) e gli aggiornamenti successivi funzionano.
 *
 * Spec: comportamento interno; test/docs/MOB-JS.md §5.
 */
import { MobJs, htmlObject } from '@mobJs';
import {
    afterEach,
    test,
    eq,
    ok,
    settle,
    done,
} from '../../infra/browser-harness.js';
import { mountApp, navigate } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { REPEAT_PROXI_FAIL } from '../../../src/js/mob/mob-js/modules/repeater/update/constant.js';
import { getRepeatProxi } from '../../../src/js/mob/mob-js/modules/repeater/update/get-proxi.js';

/**
 * Proxi registrati dai render: chiave `<repeat>:<label iniziale>`, ultimo proxi creato per quell'item.
 *
 * @type {Map<string, Record<string, any>>}
 */
const proxies = new Map();

/**
 * @param {string} name
 * @param {Record<string, any>} current
 */
const track = (name, current) => {
    proxies.set(`${name}:${current.value.label}`, current);
};

/**
 * @param {string} key
 * @returns {Record<string, any>}
 */
const proxiOf = (key) => {
    const proxi = proxies.get(key);
    ok(proxi, `proxi ${key} registrato`);
    return /** @type {Record<string, any>} */ (proxi);
};

/**
 * Letture tipiche di un render (`current.value`, `current.index`, `current.value.label`): non devono lanciare.
 *
 * @param {string} key
 * @returns {{ value: any; index: any; label: any }}
 */
const read = (key) => {
    const proxi = proxiOf(key);
    try {
        return {
            value: proxi.value,
            index: proxi.index,
            label: proxi.value.label,
        };
    } catch (error) {
        throw new Error(`lettura del proxi ${key}: ${error}`);
    }
};

const Item = MobJs.createComponent({
    tag: 'test-detached-item',
    component: ({ bindText }) =>
        htmlObject({ className: 'item', content: bindText`${'label'}` }),
    props: { label: { __value: '', __type: String } },
});

/** @type {Record<string, any>} */
let p = {};

const Host = MobJs.createComponent({
    tag: 'test-detached-host',
    component: (params) => {
        p = params;
        const { repeat, invalidate, bindProps, bindObject } = params;

        /**
         * @param {string} name
         * @returns {(args: { current: any }) => string}
         */
        const component =
            (name) =>
            ({ current }) => {
                track(name, current);
                return htmlObject({
                    component: Item,
                    modules: bindProps(() => ({ label: current.value.label })),
                });
            };

        /**
         * @param {string} name
         * @returns {(args: { current: any }) => string}
         */
        const native =
            (name) =>
            ({ current }) => {
                track(name, current);
                return htmlObject({
                    tag: 'span',
                    content: bindObject`${() => current.value.label}`,
                });
            };

        return htmlObject({
            className: 'host',
            content: [
                {
                    className: 'keyed-component',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: component('keyed-component'),
                    }),
                },
                {
                    className: 'keyed-native',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: native('keyed-native'),
                    }),
                },
                {
                    className: 'unkeyed-component',
                    content: repeat({
                        observe: 'items',
                        render: component('unkeyed-component'),
                    }),
                },
                {
                    className: 'unkeyed-native',
                    content: repeat({
                        observe: 'items',
                        render: native('unkeyed-native'),
                    }),
                },
                {
                    className: 'nested',
                    content: repeat({
                        observe: 'groups',
                        key: 'id',
                        render: ({ current: group }) =>
                            htmlObject({
                                className: 'group',
                                attributes: { 'data-group': group.value.id },
                                content: {
                                    className: 'children',
                                    content: repeat({
                                        observe: 'children',
                                        render: ({ current }) => {
                                            track(
                                                `nested-${group.value.id}`,
                                                current
                                            );
                                            return htmlObject({
                                                tag: 'span',
                                                content: bindObject`${() => current.value.label}`,
                                            });
                                        },
                                    }),
                                },
                            }),
                    }),
                },
                {
                    className: 'invalidated',
                    content: invalidate({
                        observe: ['title'],
                        render: () =>
                            htmlObject({
                                className: 'inner',
                                content: repeat({
                                    observe: 'children',
                                    render: native(
                                        `inside-${params.getState().title}`
                                    ),
                                }),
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
        groups: { __value: [{ id: 'g1' }, { id: 'g2' }], __type: Array },
        children: {
            __value: [{ label: 'x' }, { label: 'y' }],
            __type: Array,
        },
        title: { __value: 't1', __type: String },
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

await navigate('host');

afterEach(assertModulesConsistent);

/**
 * @param {string} prop
 * @param {any} value
 */
const set = async (prop, value) => {
    p.setState(prop, value);
    await settle();
};

/**
 * Proxi di un item rimosso da un repeat ancora vivo: risponde senza errori con un oggetto e un indice nell'intervallo.
 * Il valore è indifferente.
 *
 * @param {string} key
 * @param {number} length - Lunghezza attuale della lista.
 */
const assertSafe = (key, length) => {
    const { value, index } = read(key);
    ok(value !== null && typeof value === 'object', `${key}: value oggetto`);
    ok(
        Number.isInteger(index) &&
            index >= 0 &&
            index <= Math.max(length - 1, 0),
        `${key}: index ${index} fuori da [0, ${Math.max(length - 1, 0)}]`
    );
};

const KEYED = ['keyed-component', 'keyed-native'];
const UNKEYED = ['unkeyed-component', 'unkeyed-native'];

await test('item vivi: il proxi legge valore e indice correnti (controllo che le letture misurino qualcosa)', () => {
    for (const name of [...KEYED, ...UNKEYED]) {
        eq(read(`${name}:B`).label, 'B', name);
        eq(read(`${name}:B`).index, 1, name);
    }
});

await test('lettura subito dopo setState, prima dell’aggiornamento del repeat: nessun errore', async () => {
    p.setState('items', [{ id: 'a', label: 'A' }]);
    for (const name of [...KEYED, ...UNKEYED]) read(`${name}:C`);
    await settle();
});

await test('item rimosso, repeat vivo (con e senza key): nessun errore, oggetto e indice nell’intervallo', () => {
    for (const name of [...KEYED, ...UNKEYED])
        for (const label of ['B', 'C']) assertSafe(`${name}:${label}`, 1);
});

await test('lista vuota: nessun errore, oggetto e indice 0 per ogni proxi rimosso', async () => {
    await set('items', []);
    for (const name of [...KEYED, ...UNKEYED])
        for (const label of ['A', 'B', 'C']) assertSafe(`${name}:${label}`, 0);
});

await test('dopo le letture dei proxi scollegati il repeat si ripopola normalmente', async () => {
    await set('items', [
        { id: 'd', label: 'D' },
        { id: 'e', label: 'E' },
    ]);
    eq(
        [...document.querySelectorAll('.keyed-component .item')]
            .map((el) => el.textContent)
            .join(),
        'D,E'
    );
    for (const name of [...KEYED, ...UNKEYED])
        eq(read(`${name}:E`).index, 1, name);
});

await test('repeat annidato distrutto con l’item esterno: value e index valgono REPEAT_PROXI_FAIL', async () => {
    eq(read('nested-g1:x').label, 'x', 'vivo prima della rimozione');
    await set('groups', [{ id: 'g2' }]);
    for (const label of ['x', 'y']) {
        const { value, index, label: text } = read(`nested-g1:${label}`);
        eq(value, REPEAT_PROXI_FAIL, `nested-g1:${label} value`);
        eq(index, REPEAT_PROXI_FAIL, `nested-g1:${label} index`);
        eq(text, undefined, 'value.label su REPEAT_PROXI_FAIL');
    }
    eq(read('nested-g2:y').label, 'y', 'il gruppo rimasto è vivo');
});

await test('repeat dentro invalidate distrutto dal re-render: i proxi del render precedente valgono REPEAT_PROXI_FAIL', async () => {
    eq(read('inside-t1:x').label, 'x', 'vivo prima del re-render');
    await set('title', 't2');
    eq(read('inside-t1:x').value, REPEAT_PROXI_FAIL);
    eq(read('inside-t1:y').index, REPEAT_PROXI_FAIL);
    eq(read('inside-t2:x').label, 'x', 'il repeat nuovo è vivo');
});

await test('componente scope rimosso (cambio rotta): tutti i proxi valgono REPEAT_PROXI_FAIL', async () => {
    await navigate('home');
    eq(document.querySelector('.host'), null);
    for (const key of proxies.keys()) {
        const { value, index } = read(key);
        eq(value, REPEAT_PROXI_FAIL, `${key} value`);
        eq(index, REPEAT_PROXI_FAIL, `${key} index`);
    }
});

await test('proxi creato con il repeat già distrutto: REPEAT_PROXI_FAIL per ogni prop, scrittura rifiutata', () => {
    const proxi = getRepeatProxi({
        observe: 'items',
        hasKey: true,
        key: 'id',
        keyValue: 'a',
        index: 0,
        repeatId: 'repeat-mai-esistito',
    });
    eq(proxi.value, REPEAT_PROXI_FAIL);
    eq(proxi.index, REPEAT_PROXI_FAIL);
    eq(proxi.anything, REPEAT_PROXI_FAIL);
    eq(Reflect.set(proxi, 'value', 1), false, 'trap set');
});

done();
