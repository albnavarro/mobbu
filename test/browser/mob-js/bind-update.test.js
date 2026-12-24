/**
 * Quando un bind ridisegna: criteri di accettazione della proposta sui bind (test/docs/archivio/PROPOSTA-BIND.md). Gira
 * NEL BROWSER.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, eq, frames, ok, test } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';

/** @type {Record<string, any>} */
const api = {};
let draws = 0;

const state = () => ({
    rows: { __value: [{ id: 1 }, { id: 2 }], __type: Array },
    other: { __value: [{ id: 1 }], __type: Array },
    label: { __value: 'a', __type: String },
    flag: { __value: false, __type: Boolean },
});

/** Due liste: solo `rows` contiene il bind. */
const TwoLists = MobJs.createComponent({
    tag: 'two-lists',
    state: state(),
    component: (params) => {
        api.lists = params;
        const { bindObject, repeat } = params;

        return htmlObject({
            content: [
                {
                    content: repeat({
                        observe: 'rows',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                className: 'row',
                                content: bindObject`<input value="${() => {
                                    draws++;
                                    return current.value.id;
                                }}">`,
                            }),
                    }),
                },
                {
                    content: repeat({
                        observe: 'other',
                        key: 'id',
                        render: () => htmlObject({ className: 'other' }),
                    }),
                },
            ],
        });
    },
});

/** Nessuna lista: le dipendenze non hanno una rete di sicurezza. */
const NoLists = MobJs.createComponent({
    tag: 'no-lists',
    state: state(),
    component: (params) => {
        api.plain = params;
        const { bindEffect, bindObject, getProxi } = params;
        const proxi = getProxi();

        return htmlObject({
            content: [
                {
                    className: 'second',
                    content: bindObject`${() => `${proxi.label}-${proxi.rows.length}`}`,
                },
                {
                    className: 'conditional',
                    modules: bindEffect({
                        toggleClass: {
                            on: () => proxi.flag && proxi.rows.length > 2,
                        },
                    }),
                },
                {
                    className: 'static',
                    modules: bindEffect({ toggleClass: { on: () => true } }),
                },
            ],
        });
    },
});

const settle = async () => {
    await settleQueues();
    await frames(3);
};

/** @param {string} selector */
const find = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

await mountApp({
    components: [TwoLists, NoLists],
    layout: () =>
        htmlObject({
            content: [{ component: TwoLists }, { component: NoLists }],
        }),
});
await settle();

await test('cambia un’altra lista: nessun ridisegno, focus conservato', async () => {
    const input = find('.row input');
    input.focus();
    draws = 0;
    api.lists.setState('other', [{ id: 1 }, { id: 2 }]);
    await settle();

    eq(draws, 0);
    ok(document.activeElement === input, 'focus perso');
});

await test('cambia la propria lista, risultato uguale: stesso nodo', async () => {
    const input = find('.row input');
    api.lists.setState('rows', [{ id: 1 }, { id: 2 }, { id: 3 }]);
    await settle();

    ok(find('.row input') === input, 'nodo ricreato');
});

await test('dipendenze: seconda lettura e lettura condizionale', async () => {
    api.plain.setState('flag', true);
    await settle();
    api.plain.setState('rows', [{ id: 1 }, { id: 2 }, { id: 3 }]);
    await settle();

    eq(find('.second').textContent, 'a-3');
    ok(find('.conditional').classList.contains('on'));
});

await test('bindEffect senza letture: applicato', () => {
    ok(find('.static').classList.contains('on'));
});

done();
