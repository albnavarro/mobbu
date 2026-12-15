/**
 * Stato della lista cambiato mentre il parse di un invalidate attende un componente asincrono. Gira NEL BROWSER.
 *
 * Trovate dal fuzz di concorrenza (`repeat-invalidate-async-fuzz-*.test.js`), qui in forma deterministica.
 *
 * - INCOERENZA 79: invalidate che contiene un repeat. Il render dell'invalidate crea il repeat con la lista di quel
 *   momento; il watch del repeat nasce a fine parse e recupera l'aggiornamento perso (INCOERENZA 67). Gli item che
 *   restano (stessa key o stessa posizione) con valore o indice cambiato dipendono dai bind, che però avevano già
 *   confrontato il proprio valore iniziale prima che il repeat fosse inizializzato: restavano al valore vecchio.
 * - INCOERENZA 80: invalidate dentro l'item di un repeat. Il render dell'invalidate scrive valore e indice dell'item
 *   nei segnaposto dei componenti; se il repeat si aggiorna prima che il parse li raggiunga, il componente nasce con
 *   valore e indice vecchi (`bindProps`, `bindEvents`, raggruppamento al prossimo aggiornamento).
 * - INCOERENZA 81: nello stesso caso, i componenti dell'item creati prima dell'aggiornamento del repeat perdevano
 *   valore e indice nuovi, perché nell'item erano nati componenti nuovi.
 * - INCOERENZA 82: repeat con `beforeUpdate` asincrono. Durante l'attesa il proxi dell'item leggeva ancora la lista
 *   precedente: un componente creato in quel momento applicava `bindProps` con i dati vecchi e nessuno lo aggiornava.
 *
 * Spec: src/js/mob/mob-js/doc/ARCHITETTURA.md §3.2 (punti di await), §5.6, §5.7.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, eq } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @param {number} ms */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {string} selector */
const texts = (selector) =>
    [...document.querySelectorAll(selector)]
        .map((element) => element.textContent)
        .join();

/** Il parse che lo contiene resta in attesa 60ms. */
const Slow = MobJs.createComponent({
    tag: 'test-async-parse-slow',
    component: async () => {
        await wait(60);
        return htmlObject({ className: 'slow', content: 'slow' });
    },
});

const Item = MobJs.createComponent({
    tag: 'test-async-parse-item',
    component: ({ bindText }) =>
        htmlObject({
            tag: 'span',
            className: 'item',
            content: bindText`${'label'}`,
        }),
    props: { label: { __value: '', __type: String } },
});

/**
 * `bindProps` con valore e indice ricevuti come argomenti (`currentRepeaterState` del componente). La lettura del
 * proxi serve solo a dichiarare la dipendenza dalla lista.
 *
 * @param {(definition: any) => any} bindProps
 * @param {Record<string, any>} current
 */
const itemProps = (bindProps, current) =>
    bindProps(
        (
            /** @type {any} */ _state,
            /** @type {any} */ value,
            /** @type {number} */ index
        ) => {
            void current.index;
            return { label: `${value.label}:${index}` };
        }
    );

/** @type {Record<string, any>} */
let hostA = {};

/**
 * Invalidate su `mode` → componente lento + tre repeat su `items`.
 */
const HostA = MobJs.createComponent({
    tag: 'test-async-parse-host-a',
    component: (params) => {
        hostA = params;
        const { invalidate, repeat, bindObject, bindProps } = params;

        /** @param {string} className */
        const native =
            (className) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    tag: 'span',
                    className,
                    content: bindObject`${() => current.value.label}:${() => current.index}`,
                });

        return htmlObject({
            content: invalidate({
                observe: ['mode'],
                render: () =>
                    htmlObject({
                        className: 'a-block',
                        content: [
                            { component: Slow },
                            {
                                className: 'a-keyed',
                                content: repeat({
                                    observe: 'items',
                                    key: 'id',
                                    render: native('a-keyed-item'),
                                }),
                            },
                            {
                                className: 'a-unkeyed',
                                content: repeat({
                                    observe: 'items',
                                    render: native('a-unkeyed-item'),
                                }),
                            },
                            {
                                className: 'a-component',
                                content: repeat({
                                    observe: 'items',
                                    key: 'id',
                                    render: ({ current }) =>
                                        htmlObject({
                                            component: Item,
                                            modules: itemProps(
                                                bindProps,
                                                current
                                            ),
                                        }),
                                }),
                            },
                        ],
                    }),
            }),
        });
    },
    state: {
        mode: { __value: 'm1', __type: String },
        items: {
            __value: [
                { id: 'a', label: 'a1' },
                { id: 'b', label: 'b1' },
                { id: 'c', label: 'c1' },
            ],
            __type: Array,
        },
    },
});

/** @type {Record<string, any>} */
let hostB = {};

/**
 * Repeat su `items` → item con invalidate su `mode` → componente lento, poi un componente con `bindProps`.
 *
 * @param {boolean} hasKey
 */
const rows = (hasKey) => {
    const { repeat, invalidate, bindProps } = hostB;
    const name = hasKey ? 'b-keyed' : 'b-unkeyed';
    return {
        className: name,
        content: repeat({
            observe: 'items',
            ...(hasKey ? { key: 'id' } : {}),
            render: (/** @type {any} */ { current }) =>
                htmlObject({
                    className: `${name}-row`,
                    content: invalidate({
                        observe: ['mode'],
                        render: () =>
                            htmlObject({
                                className: `${name}-block`,
                                content: [
                                    { component: Slow },
                                    {
                                        component: Item,
                                        modules: itemProps(bindProps, current),
                                    },
                                ],
                            }),
                    }),
                }),
        }),
    };
};

const HostB = MobJs.createComponent({
    tag: 'test-async-parse-host-b',
    component: (params) => {
        hostB = params;
        return htmlObject({ content: [rows(true), rows(false)] });
    },
    state: {
        mode: { __value: 'm1', __type: String },
        items: {
            __value: [
                { id: 'a', label: 'a1' },
                { id: 'b', label: 'b1' },
            ],
            __type: Array,
        },
    },
});

/** @type {Record<string, any>} */
let hostC = {};

/**
 * Repeat senza key su `items` con `beforeUpdate` lento → item con invalidate su `mode` → componente lento, poi un
 * componente con `bindProps` che legge il proxi dell'item.
 */
const HostC = MobJs.createComponent({
    tag: 'test-async-parse-host-c',
    component: (params) => {
        hostC = params;
        const { repeat, invalidate, bindProps } = params;
        return htmlObject({
            className: 'c-list',
            content: repeat({
                observe: 'items',
                beforeUpdate: () => wait(150),
                render: (/** @type {any} */ { current }) =>
                    htmlObject({
                        className: 'c-row',
                        content: invalidate({
                            observe: ['mode'],
                            render: () =>
                                htmlObject({
                                    className: 'c-block',
                                    content: [
                                        { component: Slow },
                                        {
                                            component: Item,
                                            modules: bindProps(() => ({
                                                label: `${current.value.label}:${current.index}`,
                                            })),
                                        },
                                    ],
                                }),
                        }),
                    }),
            }),
        });
    },
    state: {
        mode: { __value: 'm1', __type: String },
        items: {
            __value: [
                { id: 'a', label: 'a1' },
                { id: 'b', label: 'b1' },
            ],
            __type: Array,
        },
    },
});

await mountApp({
    components: [HostA, HostB, HostC, Slow, Item],
    layout: () =>
        htmlObject({
            content: [
                { component: HostA },
                { component: HostB },
                { component: HostC },
            ],
        }),
});

// `afterInit` non attende i componenti asincroni della rotta: si parte a parse concluso (un `Slow` in `HostA`, uno per
// riga in `HostB` e in `HostC`).
for (let i = 0; i < 100 && document.querySelectorAll('.slow').length < 7; i++)
    await wait(20);
await settleQueues();

await test('INCOERENZA 79 (test/docs/INCOERENZE.md): lista cambiata durante il parse dell’invalidate, gli item che restano mostrano i dati nuovi', async () => {
    eq(texts('.a-keyed-item'), 'a1:0,b1:1,c1:2', 'partenza');

    // L'invalidate si ricostruisce: i repeat nuovi nascono con [a1, b1, c1], il parse attende `Slow`.
    hostA.setState('mode', 'm2');
    await wait(20);

    // Stesse key e stessa lunghezza: nessun item aggiunto o tolto, cambiano ordine e valori.
    hostA.setState('items', [
        { id: 'c', label: 'c2' },
        { id: 'a', label: 'a2' },
        { id: 'b', label: 'b2' },
    ]);
    await settleQueues();

    eq(texts('.a-keyed-item'), 'c2:0,a2:1,b2:2', 'repeat con key, nodi nativi');
    eq(texts('.a-unkeyed-item'), 'c2:0,a2:1,b2:2', 'repeat senza key');
    eq(
        texts('.a-component .item'),
        'c2:0,a2:1,b2:2',
        'repeat con key, componenti (bindProps)'
    );
    await assertModulesConsistent();
});

await test('INCOERENZE 80, 81 (test/docs/INCOERENZE.md): repeat aggiornato mentre l’invalidate del suo item attende, il componente nuovo riceve valore e indice attuali', async () => {
    eq(texts('.b-keyed .item'), 'a1:0,b1:1', 'partenza');

    // Gli invalidate degli item si ricostruiscono: i segnaposto di `Item` restano in attesa dietro `Slow`.
    hostB.setState('mode', 'm2');
    await wait(20);

    hostB.setState('items', [
        { id: 'b', label: 'b2' },
        { id: 'a', label: 'a2' },
    ]);
    await settleQueues();

    eq(texts('.b-keyed .item'), 'b2:0,a2:1', 'repeat con key');
    eq(texts('.b-unkeyed .item'), 'b2:0,a2:1', 'repeat senza key');

    // INCOERENZA 81: i componenti `Slow`, già creati quando il repeat si aggiorna, restano allineati anche se nello
    // stesso item nascono componenti nuovi (`currentRepeaterState` = proxi, controllato qui).
    await assertModulesConsistent();
});

await test('INCOERENZA 82 (test/docs/INCOERENZE.md): componente creato mentre il repeat attende beforeUpdate, bindProps legge i dati attuali', async () => {
    eq(texts('.c-list .item'), 'a1:0,b1:1', 'partenza');

    // Gli invalidate degli item si ricostruiscono e attendono `Slow` (60ms).
    hostC.setState('mode', 'm2');
    await wait(20);

    // Il repeat attende `beforeUpdate` (150ms): `Item` nasce prima che il repeat tocchi il DOM.
    hostC.setState('items', [
        { id: 'a', label: 'a2' },
        { id: 'b', label: 'b2' },
    ]);
    await settleQueues();

    eq(texts('.c-list .item'), 'a2:0,b2:1');
    await assertModulesConsistent();
});

done();
