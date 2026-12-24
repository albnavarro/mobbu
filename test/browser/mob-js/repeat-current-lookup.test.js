/**
 * Repeat con key: il proxi `current` trova il proprio item con una mappa key → posizione (`indexByKey`), non scorrendo
 * la lista a ogni lettura. Gira NEL BROWSER.
 *
 * Ogni bind dell'item legge il proxi: una ricerca per lettura costa il quadrato della lunghezza della lista. Si contano
 * le letture della key degli item (getter), non i tempi.
 *
 * Spec: src/js/mob/mob-js/doc/ARCHITETTURA.md §5.6.
 */
import { MobJs, htmlObject } from '@mobJs';
import { afterEach, done, test, eq } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {Record<string, any>} */
let host = {};

/** Proxi `current` di ogni render, per label iniziale. @type {Map<string, any>} */
const proxies = new Map();

const Host = MobJs.createComponent({
    tag: 'test-lookup-host',
    component: (params) => {
        host = params;
        const { repeat, bindText, bindObject } = params;

        return htmlObject({
            className: 'list',
            content: repeat({
                observe: 'items',
                key: 'id',
                render: ({ initialValue, current }) => {
                    proxies.set(initialValue.label, current);

                    return htmlObject({
                        content: [
                            { content: bindText`${'counter'}` },
                            {
                                className: 'label',
                                content: bindObject`${() => current.index}:${() => current.value.label}`,
                            },
                        ],
                    });
                },
            }),
        });
    },
    state: {
        items: { __value: [], __type: Array, __skipEqual: false },
        counter: { __value: 0, __type: Number },
    },
});

let keyReads = 0;

/**
 * Item la cui key conta le proprie letture.
 *
 * @param {number} id
 */
const item = (id) => ({
    get id() {
        keyReads++;
        return id;
    },
    label: `item-${id}`,
});

/** @param {any[]} items */
const set = async (items) => {
    host.setState('items', items);
    await settleQueues();
};

const labels = () =>
    [...document.querySelectorAll('.label')].map((node) => node.textContent);

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

afterEach(assertModulesConsistent);

await test('leggere current.value e current.index non legge la key di nessun item', async () => {
    const ids = Array.from({ length: 100 }, (_, index) => index);
    await set(ids.map((id) => item(id)));
    await set(ids.toReversed().map((id) => item(id)));

    keyReads = 0;
    for (const id of ids) {
        const current = proxies.get(`item-${id}`);
        eq(current.value.label, `item-${id}`, 'value');
        eq(current.index, 99 - id, 'index');
    }
    eq(keyReads, 0);
});

await test('aggiornamento: letture della key proporzionali alla lista', async () => {
    /** @param {number} length */
    const readsFor = async (length) => {
        await set([]);
        const ids = Array.from({ length }, (_, index) => index);
        await set(ids.map((id) => item(id)));
        keyReads = 0;
        await set(ids.toReversed().map((id) => item(id)));
        eq(labels()[0], `0:item-${length - 1}`, 'riordino');
        return keyReads;
    };

    // Lista doppia, letture doppie: con una ricerca per lettura sarebbero circa quattro volte tante.
    eq(await readsFor(200), 2 * (await readsFor(100)));
});

await test('lista con un item senza key e key ripetuta: vale la prima occorrenza', async () => {
    await set([]);
    await set([{ id: 'a', label: 'prima' }]);
    const current = proxies.get('prima');

    host.setState('items', [
        { label: 'senza key' },
        { id: 'a', label: 'seconda' },
        { id: 'a', label: 'terza' },
    ]);
    eq(current.value.label, 'seconda', 'value');
    eq(current.index, 1, 'index');
    await settleQueues();
    await set([]);
});

done();
