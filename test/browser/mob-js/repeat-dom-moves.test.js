/**
 * Repeat con key: un aggiornamento tocca solo i nodi nuovi, rimossi o fuori ordine. Gira NEL BROWSER.
 *
 * Un nodo già al posto giusto non si stacca mai dal DOM: staccarlo perde focus e scroll, chiama il
 * `disconnectedCallback` di un custom element vivo e costa stile e layout dell'intero item. Le mosse si contano con un
 * MutationObserver sul contenitore, i tempi non si misurano.
 *
 * Spec: src/js/mob/mob-js/doc/ARCHITETTURA.md §5.4.
 */
import { MobJs, htmlObject } from '@mobJs';
import { afterEach, done, test, eq, ok } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {string[]} */
const log = [];

/** @type {Record<string, any>} */
let host = {};

/** Componente la cui radice è un custom element: i suoi callback dicono se il nodo è uscito dal DOM. */
const Item = MobJs.createComponent({
    tag: 'test-moves-item',
    component: ({ getState }) =>
        htmlObject({
            tag: 'test-moves-item',
            dataAttributes: { label: getState().label },
            content: [
                { tag: 'input', attributes: { type: 'text' } },
                {
                    className: 'scroll',
                    style: { height: '20px', overflow: 'auto' },
                    content: '<p style="height:200px">x</p>',
                },
            ],
        }),
    props: { label: { __value: '', __type: String } },
    attributeToObserve: ['data-x'],
    connectedCallback: ({ context }) =>
        log.push(`connected:${context.dataset.label}`),
    disconnectedCallback: ({ context }) =>
        log.push(`disconnected:${context.dataset.label}`),
    attributeChangedCallback: ({ newValue }) => log.push(`attr:${newValue}`),
});

const Host = MobJs.createComponent({
    tag: 'test-moves-host',
    component: (params) => {
        host = params;
        const { repeat, staticProps } = params;

        return htmlObject({
            content: [
                {
                    className: 'elements',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: ({ initialValue }) =>
                            htmlObject({
                                component: Item,
                                modules: staticProps({
                                    label: String(initialValue.id),
                                }),
                            }),
                    }),
                },
                {
                    className: 'native',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: ({ initialValue }) =>
                            htmlObject({
                                dataAttributes: { label: initialValue.id },
                            }),
                    }),
                },
            ],
        });
    },
    state: {
        items: { __value: [], __type: Array, __skipEqual: false },
    },
});

/** @param {string} selector */
const $ = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

/** @param {string} name */
const labels = (name) =>
    [...$(`.${name}`).children]
        .map((node) => /** @type {HTMLElement} */ (node).dataset.label)
        .join('');

/** @param {string} name @param {string} label */
const item = (name, label) => $(`.${name} [data-label="${label}"]`);

/** @param {string} ids - Una lettera per item. */
const set = async (ids) => {
    host.setState(
        'items',
        [...ids].map((id) => ({ id }))
    );
    await settleQueues();
};

/**
 * Item staccati dal contenitore durante `fn`, rimossi o spostati. Contano solo quelli già presenti prima: il segnaposto
 * di un componente nuovo e la sua sostituzione sono esclusi.
 *
 * @param {string} name
 * @param {() => Promise<void>} fn
 * @returns {Promise<string[]>} Label degli item staccati.
 */
const detached = async (name, fn) => {
    const container = $(`.${name}`);
    const before = new Set(container.children);
    /** @type {MutationRecord[]} */
    const records = [];
    const observer = new MutationObserver((list) => records.push(...list));
    observer.observe(container, { childList: true });
    await fn();
    records.push(...observer.takeRecords());
    observer.disconnect();
    return records
        .flatMap(({ removedNodes }) => [...removedNodes])
        .filter((node) => before.has(/** @type {Element} */ (node)))
        .map((node) => /** @type {HTMLElement} */ (node).dataset.label ?? '');
};

/** @param {number[]} values - Lunghezza della sottosequenza crescente più lunga, in modo diretto (O(n²)). */
const longestIncreasing = (values) => {
    /** @type {number[]} */
    const lengths = [];
    for (const [i, value] of values.entries()) {
        const best = lengths.filter((_, j) => values[j] < value);
        lengths[i] = Math.max(0, ...best) + 1;
    }
    return Math.max(0, ...lengths);
};

await mountApp({
    components: [Host, Item],
    layout: () => htmlObject({ component: Host }),
});

afterEach(assertModulesConsistent);

await test('aggiunta in coda, in testa e nel mezzo: nessun item presente si stacca', async () => {
    await set('bd');
    for (const ids of ['bdf', 'abdf', 'abcdf', 'abcdef']) {
        const native = await detached('native', () => set(ids));
        eq(native.join(''), '', `nativi ${ids}`);
        eq(labels('native'), ids);
        eq(labels('elements'), ids);
    }
    for (const name of ['elements', 'native']) {
        const moved = await detached(name, () => set('xabcdefy'));
        eq(moved.join(''), '', name);
        await set('abcdef');
    }
});

await test('rimozione: si stacca solo il nodo rimosso', async () => {
    await set('abcde');
    eq((await detached('native', () => set('abde'))).join(''), 'c');
    eq((await detached('elements', () => set('abe'))).join(''), 'd');
    eq(labels('native'), 'abe');
    eq(labels('elements'), 'abe');
});

await test('stessa lista: il DOM non cambia', async () => {
    await set('abc');
    eq((await detached('native', () => set('abc'))).length, 0);
    eq((await detached('elements', () => set('abc'))).length, 0);
});

await test('un item spostato: si muove solo lui', async () => {
    await set('abcdef');
    eq((await detached('native', () => set('bcdefa'))).join(''), 'a');
    eq((await detached('elements', () => set('abcdef'))).join(''), 'a');
    eq(labels('native'), 'abcdef');
    eq(labels('elements'), 'abcdef');
});

await test('sequenza casuale: ordine giusto, stessi nodi, numero minimo di mosse', async () => {
    let seed = 7;
    const random = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
    };

    await set('abcdefgh');
    for (let step = 0; step < 40; step++) {
        const previous = labels('native');
        const next = [...'abcdefghijkl']
            .filter(() => random() > 0.35)
            .map((id) => ({ id, order: random() }))
            .toSorted((a, b) => a.order - b.order)
            .map(({ id }) => id)
            .join('');
        const persistent = [...next].filter((id) => previous.includes(id));
        const nodes = persistent.map((id) => item('native', id));

        const touched = await detached('native', () => set(next));
        const moved = touched.filter((id) => next.includes(id));

        eq(labels('native'), next, `passo ${step}: nativi`);
        eq(labels('elements'), next, `passo ${step}: componenti`);
        ok(
            persistent.every((id, i) => item('native', id) === nodes[i]),
            `passo ${step}: stessi nodi`
        );
        eq(
            moved.length,
            persistent.length -
                longestIncreasing(persistent.map((id) => previous.indexOf(id))),
            `passo ${step}: ${previous} → ${next}, mosse`
        );
    }
});

await test('focus, testo digitato e scroll di un item che resta al suo posto', async () => {
    await set('abc');
    const input = /** @type {HTMLInputElement} */ (
        item('elements', 'b').querySelector('input')
    );
    const scroll = /** @type {HTMLElement} */ (
        item('elements', 'b').querySelector('.scroll')
    );
    input.focus();
    input.value = 'testo';
    scroll.scrollTop = 50;

    for (const ids of [
        'abcd',
        'xabcd',
        'abd',
        'bd',
        'db'.split('').toSorted().join(''),
    ]) {
        await set(ids);
        eq(document.activeElement, input, `${ids}: focus`);
        eq(input.value, 'testo', `${ids}: testo`);
        eq(scroll.scrollTop, 50, `${ids}: scroll`);
    }
});

await test('custom element che resta al suo posto: nessun callback in più, resta attivo fino alla distruzione', async () => {
    await set('');
    log.length = 0;
    await set('ab');
    eq(log.join(' '), 'connected:a connected:b');

    const element = /** @type {any} */ (item('elements', 'a'));
    const id = element.getId();
    log.length = 0;

    await set('abc');
    await set('ac');
    eq(log.join(' '), 'connected:c disconnected:b');
    eq(element.getId(), id, 'id');

    log.length = 0;
    element.dataset.x = '1';
    eq(log.join(' '), 'attr:1', 'attributeChangedCallback');

    log.length = 0;
    await set('c');
    eq(log.join(' '), 'disconnected:a', 'distruzione');
});

await test(
    'custom element che cambia posizione: resta attivo',
    async () => {
        await set('ab');
        const element = /** @type {any} */ (item('elements', 'a'));
        const id = element.getId();

        // Uno dei due deve muoversi: si controllano entrambi.
        await set('ba');
        log.length = 0;
        item('elements', 'a').dataset.x = '1';
        item('elements', 'b').dataset.x = '2';
        eq(element.getId(), id, 'id');
        eq(log.join(' '), 'attr:1 attr:2', 'attributeChangedCallback');
    },
    {
        todo: 'INCOERENZA 107 (test/docs/INCOERENZE.md): custom element spostato da un repeat con key, id vuoto e callback spenti',
    }
);

await test('nodi estranei nel contenitore: tolti al primo aggiornamento', async () => {
    await set('ab');
    $('.native').prepend('testo', document.createElement('hr'));
    await set('abc');
    eq(labels('native'), 'abc');
    eq($('.native').childNodes.length, 3);
});

await test('key uguali come stringa (limite noto): un aggiornamento non lancia', async () => {
    await set('');
    host.setState('items', [{ id: 1 }, { id: '1' }]);
    await settleQueues();
    host.setState('items', [{ id: 1 }, { id: '1' }, { id: 2 }]);
    await settleQueues();
    ok(item('elements', '2'), 'item nuovo presente');
    host.setState('items', []);
    await settleQueues();
    $('.elements').replaceChildren();
});

done();
