/**
 * Componente con un custom element come radice: `connectedCallback` e `disconnectedCallback` seguono la vita del
 * componente, non quella del nodo. Gira NEL BROWSER.
 *
 * Per il browser spostare un nodo vuol dire staccarlo e riattaccarlo. Il callback nativo quindi scatta anche con il
 * componente vivo: quello dell'utente deve scattare una volta sola, alla distruzione (INCOERENZA 107).
 *
 * Spec: src/js/mob/mob-js/doc/ARCHITETTURA.md §13 V10, docs/data/mob-js/web-component.json.
 */
import { MobJs, htmlObject } from '@mobJs';
import { MobScroll } from '@mobMotion';
import { afterEach, done, test, eq, ok } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {string[]} */
const log = [];

/** @type {Record<string, any>} */
let host = {};

/** @type {(params: { context: any; params: any }) => void} */
let onDisconnect = () => {};

const Element = MobJs.createComponent({
    tag: 'test-callbacks-item',
    component: ({ getState }) =>
        htmlObject({
            tag: 'test-callbacks-item',
            dataAttributes: { label: getState().label },
            content: 'item',
        }),
    props: { label: { __value: '', __type: String } },
    attributeToObserve: ['data-x'],
    connectedCallback: ({ context }) =>
        log.push(`connected:${context.dataset.label}`),
    disconnectedCallback: ({ context, params }) => {
        log.push(`disconnected:${context.dataset.label}`);
        onDisconnect({ context, params });
    },
    attributeChangedCallback: ({ newValue }) => log.push(`attr:${newValue}`),
});

/** Il custom element è dentro la radice dell'item, non è la radice. */
const Host = MobJs.createComponent({
    tag: 'test-callbacks-host',
    component: (params) => {
        host = params;
        const { repeat, staticProps } = params;

        return htmlObject({
            className: 'list',
            content: repeat({
                observe: 'items',
                key: 'id',
                render: ({ initialValue }) =>
                    htmlObject({
                        className: 'item',
                        dataAttributes: { id: initialValue.id },
                        content: {
                            component: Element,
                            modules: staticProps({ label: initialValue.id }),
                        },
                    }),
            }),
        });
    },
    state: { items: { __value: [], __type: Array, __skipEqual: false } },
});

/** @param {string} ids - Una lettera per item. */
const set = async (ids) => {
    host.setState(
        'items',
        [...ids].map((id) => ({ id }))
    );
    await settleQueues();
};

/**
 * Lista ricreata da zero, log vuoto.
 *
 * @param {string} ids
 */
const reset = async (ids) => {
    onDisconnect = () => {};
    await set('');
    await set(ids);
    log.length = 0;
};

/** @param {string} label @returns {any} */
const element = (label) => document.querySelector(`[data-label="${label}"]`);

/**
 * Il componente risponde ancora: stesso id, `attributeChangedCallback` attivo, nessun callback di troppo.
 *
 * @param {any} node
 * @param {string} id
 * @param {string} label
 */
const assertAlive = (node, id, label) => {
    eq(log.join(' '), '', `${label}: nessun callback`);
    eq(node.getId(), id, `${label}: id`);
    node.dataset.x = '1';
    eq(log.join(' '), 'attr:1', `${label}: attributeChangedCallback`);
    log.length = 0;
};

await mountApp({
    components: [Host, Element],
    layout: () => htmlObject({ component: Host }),
});

afterEach(assertModulesConsistent);

await test('item spostato da un repeat con key: il custom element che contiene resta attivo', async () => {
    await reset('abc');
    const nodes = [...'abc'].map((label) => element(label));
    const ids = nodes.map((node) => node.getId());

    // Quali nodi si muovono lo decide il repeat: si controllano sempre tutti.
    for (const order of ['cab', 'bca', 'acb']) {
        await set(order);
        for (const [index, node] of nodes.entries()) {
            assertAlive(node, ids[index], order);
        }
    }
});

await test('nodo spostato a mano: il componente resta attivo', async () => {
    await reset('ab');
    const node = element('a');
    const id = node.getId();

    node.closest('.item').append(document.createElement('hr'), node);
    assertAlive(node, id, 'nello stesso genitore');

    const parent = node.parentNode;
    node.remove();
    parent.append(node);
    assertAlive(node, id, 'staccato e riattaccato');
});

await test('pin di MobMotion: il componente resta attivo', async () => {
    await reset('a');
    const node = element('a');
    const id = node.getId();

    const scroller = MobScroll.createScrollTrigger({
        item: node,
        start: 'bottom +50vh',
        end: 'top',
        pin: true,
    });
    scroller.init();
    await settleQueues();
    ok(node.parentElement.classList.contains('pin'), 'nodo dentro .pin');
    assertAlive(node, id, 'pin creato');

    scroller.destroy();
    await settleQueues();
    eq(node.closest('.pin'), null, 'pin tolto');
    assertAlive(node, id, 'pin distrutto');
});

await test('distruzione: disconnectedCallback una volta sola, anche dopo uno spostamento', async () => {
    await reset('abc');
    await set('cab');

    /** @type {any[]} */
    const seen = [];
    const ids = new Map(
        [...'abc'].map((label) => [label, element(label).getId()])
    );
    onDisconnect = ({ context, params }) =>
        seen.push({
            id: context.getId(),
            paramsId: params.id,
            isConnected: context.isConnected,
        });

    await set('c');
    eq(log.toSorted().join(' '), 'disconnected:a disconnected:b');
    ok(
        seen.every(({ isConnected }) => !isConnected),
        'nodo già staccato'
    );
    eq(
        seen
            .map(({ id }) => id)
            .toSorted()
            .join(),
        [ids.get('a'), ids.get('b')].toSorted().join(),
        'id ancora leggibile nel callback'
    );
    ok(
        seen.every(({ id, paramsId }) => id === paramsId),
        'params del componente'
    );

    await set('');
    eq(log.length, 3, 'c distrutto');
});

await test('nodo tolto a mano: il callback scatta quando MobJs distrugge il componente', async () => {
    await reset('ab');
    element('a').remove();
    eq(log.join(' '), '', 'solo staccato');

    await set('b');
    eq(log.join(' '), 'disconnected:a', 'distrutto');
});

await test('errore nel disconnectedCallback: segnalato, la distruzione continua', async () => {
    await reset('abc');
    onDisconnect = () => {
        throw new Error('errore del test');
    };

    const { error } = console;
    /** @type {string[]} */
    const errors = [];
    console.error = (message) => errors.push(String(message));
    try {
        await set('');
    } finally {
        console.error = error;
    }

    eq(log.length, 3, 'tutti i callback');
    eq(errors.length, 3, 'un errore per componente');
    ok(
        errors[0].includes(
            'disconnectedCallback error for test-callbacks-item'
        ),
        errors[0]
    );
    eq(document.querySelectorAll('.item').length, 0, 'DOM vuoto');

    await reset('d');
    ok(element('d'), 'la lista funziona ancora');
});

await test('disconnectedCallback che rimuove il proprio componente: scatta una volta sola', async () => {
    await reset('ab');
    onDisconnect = ({ context }) => context.removeCustomComponent();
    await set('b');
    eq(log.join(' '), 'disconnected:a');
    onDisconnect = () => {};
});

done();
