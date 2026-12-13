/**
 * repeat: senza key, con key (riordino, inserimento, rimozione, stato dei componenti preservato), nodi nativi,
 * `clean`, beforeUpdate/afterUpdate, repeat annidati, eventi dentro il repeat (`current`, value/index). Gira NEL
 * BROWSER.
 *
 * Spec: docs/data/mob-js/{repeat,invalidate-vs-repeater,bind-events,delegate-events}.json,
 * docs/snippets/mob-js/{repeat-proxi,repeat-native-dom,repeat-multiple-element,bind-props-extra}.js;
 * test/docs/MOB-JS.md §3, §7 "Struttura".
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
import { mountApp } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @param {string} selector */
const $$ = (selector) =>
    /** @type {HTMLElement[]} */ ([...document.querySelectorAll(selector)]);

/** Testo degli elementi, unito da virgola. */
/** @param {string} selector */
const texts = (selector) =>
    $$(selector)
        .map((el) => el.textContent)
        .join();

/** @type {Record<string, any>} */
let p = {};

/** @type {string[]} */
const log = [];

/** @type {any[]} */
const eventArgs = [];

const Item = MobJs.createComponent({
    tag: 'test-repeat-item',
    component: ({ bindText, onMount, getState }) => {
        const { label } = getState();
        onMount(() => {
            log.push(`mount:${label}`);
            return () => log.push(`destroy:${label}`);
        });
        return htmlObject({
            className: 'item',
            content: bindText`${'label'}`,
        });
    },
    props: { label: { __value: '', __type: String } },
});

const List = MobJs.createComponent({
    tag: 'test-repeat-list',
    component: (params) => {
        p = params;
        const {
            repeat,
            bindProps,
            bindObject,
            bindEvents,
            delegateEvents,
            getProxi,
        } = params;
        const proxi = getProxi();

        return htmlObject({
            className: 'list',
            content: [
                {
                    className: 'keyed',
                    content: repeat({
                        observe: () => proxi.items,
                        key: 'id',
                        beforeUpdate: () => log.push('before:keyed'),
                        afterUpdate: () => log.push('after:keyed'),
                        render: ({ current }) =>
                            htmlObject({
                                component: Item,
                                modules: [
                                    bindProps(() => ({
                                        label: current.value.label,
                                    })),
                                    bindEvents({
                                        click: (
                                            /** @type {Event} */ _event,
                                            /** @type {any} */ value,
                                            /** @type {number} */ index
                                        ) =>
                                            eventArgs.push([
                                                'keyed',
                                                value?.label,
                                                index,
                                            ]),
                                    }),
                                ],
                            }),
                    }),
                },
                {
                    className: 'unkeyed',
                    content: repeat({
                        observe: 'items',
                        render: ({ current }) =>
                            htmlObject({
                                component: Item,
                                modules: bindProps(() => ({
                                    label: current.value.label,
                                })),
                            }),
                    }),
                },
                {
                    className: 'native',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                tag: 'button',
                                className: 'native-item',
                                modules: delegateEvents({
                                    click: (
                                        /** @type {Event} */ _event,
                                        /** @type {any} */ value,
                                        /** @type {number} */ index
                                    ) =>
                                        eventArgs.push([
                                            current.value.label,
                                            current.index,
                                            value?.label,
                                            index,
                                        ]),
                                }),
                                content: bindObject`${() => current.value.label}:${() => current.index}`,
                            }),
                    }),
                },
                {
                    className: 'cleaned',
                    content: repeat({
                        observe: 'items',
                        clean: true,
                        render: ({ current }) =>
                            htmlObject({
                                className: 'cleaned-item',
                                content: current.value.label,
                            }),
                    }),
                },
                {
                    className: 'nested',
                    content: repeat({
                        observe: 'groups',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                className: 'group',
                                attributes: { 'data-group': current.value.id },
                                content: {
                                    className: 'children',
                                    content: repeat({
                                        observe: 'children',
                                        render: ({ current: child }) =>
                                            htmlObject({
                                                tag: 'span',
                                                className: 'child',
                                                content: bindObject`${() => current.value.id}-${() => child.value}`,
                                            }),
                                    }),
                                },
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
        groups: {
            __value: [{ id: 'g1' }, { id: 'g2' }],
            __type: Array,
        },
        children: { __value: ['x', 'y'], __type: Array },
    },
});

await mountApp({
    components: [List],
    layout: () => htmlObject({ component: List }),
});

afterEach(assertModulesConsistent);

/** @param {{ id: string; label: string }[]} items */
const setItems = async (items) => {
    log.length = 0;
    p.setState('items', items);
    await settle();
};

await test('render iniziale: un elemento per voce, in ordine (con e senza key, nativo, clean)', () => {
    eq(texts('.keyed .item'), 'A,B,C');
    eq(texts('.unkeyed .item'), 'A,B,C');
    eq(texts('.native-item'), 'A:0,B:1,C:2');
    eq(texts('.cleaned-item'), 'A,B,C');
});

await test('il contenitore del repeat contiene solo gli elementi renderizzati', () => {
    eq($$('.keyed > *').length, 3);
    eq($$('.keyed > .item').length, 3);
});

const keyedNodes = () =>
    new Map($$('.keyed .item').map((el) => [el.textContent, el]));

await test('con key: riordino, stessi nodi spostati, nessun componente distrutto', async () => {
    const before = keyedNodes();
    await setItems([
        { id: 'c', label: 'C' },
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
    ]);
    eq(texts('.keyed .item'), 'C,A,B');
    const after = keyedNodes();
    for (const label of ['A', 'B', 'C'])
        eq(after.get(label), before.get(label), label);
    eq(
        log.filter(
            (entry) => entry.startsWith('destroy') && entry.endsWith('A')
        ).length,
        0,
        log.join()
    );
});

await test('con key: inserimento in mezzo, solo il nuovo componente montato', async () => {
    const before = keyedNodes();
    await setItems([
        { id: 'c', label: 'C' },
        { id: 'x', label: 'X' },
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
    ]);
    eq(texts('.keyed .item'), 'C,X,A,B');
    const after = keyedNodes();
    for (const label of ['A', 'B', 'C'])
        eq(after.get(label), before.get(label), label);
});

await test('con key: rimozione in mezzo, cleanup del solo componente rimosso', async () => {
    const before = keyedNodes();
    await setItems([
        { id: 'c', label: 'C' },
        { id: 'b', label: 'B' },
    ]);
    eq(texts('.keyed .item'), 'C,B');
    eq(keyedNodes().get('C'), before.get('C'));
    eq(keyedNodes().get('B'), before.get('B'));
    ok(log.includes('destroy:X'), log.join());
    ok(log.includes('destroy:A'), log.join());
});

await test('con key: valore cambiato per la stessa key aggiorna le props (bindProps)', async () => {
    const before = keyedNodes();
    await setItems([
        { id: 'c', label: 'C2' },
        { id: 'b', label: 'B' },
    ]);
    eq(texts('.keyed .item'), 'C2,B');
    eq(keyedNodes().get('C2'), before.get('C'), 'stesso nodo');
});

await test('senza key: aggiornamento per posizione via bindProps', () => {
    eq(texts('.unkeyed .item'), 'C2,B');
});

await test('beforeUpdate prima e afterUpdate dopo ogni aggiornamento', () => {
    ok(log.indexOf('before:keyed') >= 0, log.join());
    ok(log.indexOf('before:keyed') < log.indexOf('after:keyed'), log.join());
});

await test('nodi nativi con key: bindObject legge current aggiornato (valore e indice)', () => {
    eq(texts('.native-item'), 'C2:0,B:1');
});

await test('clean: true: ricrea tutti gli elementi', async () => {
    const before = $$('.cleaned-item');
    await setItems([
        { id: 'c', label: 'C2' },
        { id: 'b', label: 'B' },
        { id: 'd', label: 'D' },
    ]);
    eq(texts('.cleaned-item'), 'C2,B,D');
    const after = $$('.cleaned-item');
    ok(
        after.every((el) => !before.includes(el)),
        'nessun nodo riusato'
    );
});

await test('delegateEvents su nodo nativo nel repeat: current corretto; value/index solo per componenti', async () => {
    eventArgs.length = 0;
    $$('.native-item')[1].click();
    await settle();
    eq(JSON.stringify(eventArgs), JSON.stringify([['B', 1, null, -1]]));
});

await test('bindEvents su componente nel repeat: value e index della voce', async () => {
    eventArgs.length = 0;
    $$('.keyed .item')[1].click();
    await settle();
    eq(JSON.stringify(eventArgs), JSON.stringify([['keyed', 'B', 1]]));
});

await test('repeat annidati: render iniziale', () => {
    eq(texts('.group[data-group="g1"] .child'), 'g1-x,g1-y');
    eq(texts('.group[data-group="g2"] .child'), 'g2-x,g2-y');
});

await test('repeat annidati: l’interno segue il proprio stato in ogni gruppo', async () => {
    p.setState('children', ['x', 'y', 'z']);
    await settle();
    eq(texts('.group[data-group="g1"] .child'), 'g1-x,g1-y,g1-z');
    eq(texts('.group[data-group="g2"] .child'), 'g2-x,g2-y,g2-z');
});

await test('repeat annidati: l’esterno aggiunge un gruppo con l’interno già popolato', async () => {
    p.setState('groups', [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }]);
    await settle();
    eq(texts('.group[data-group="g3"] .child'), 'g3-x,g3-y,g3-z');
    p.setState('groups', [{ id: 'g3' }]);
    await settle();
    eq($$('.group').length, 1);
    eq(texts('.child'), 'g3-x,g3-y,g3-z');
});

await test('lista vuota e ripopolata', async () => {
    await setItems([]);
    eq($$('.keyed .item').length, 0);
    eq($$('.unkeyed .item').length, 0);
    eq($$('.native-item').length, 0);
    await setItems([{ id: 'z', label: 'Z' }]);
    eq(texts('.keyed .item'), 'Z');
    eq(texts('.unkeyed .item'), 'Z');
    eq(texts('.native-item'), 'Z:0');
});

/**
 * INCOERENZA 62 (corretta): `nativeDOMChildren` prendeva i valori dallo stato grezzo, non da `currentData`
 * deduplicato per key. Con key duplicate il nodo di `s` era associato alla key `r` e al riordino `s` spariva.
 */
await test('nodi nativi con key: dopo una lista con key duplicate il riordino conserva tutti gli item', async () => {
    await setItems([
        { id: 'r', label: 'R' },
        { id: 's', label: 'S' },
    ]);
    await setItems([
        { id: 'r', label: 'R' },
        { id: 'r', label: 'R2' },
        { id: 's', label: 'S' },
    ]);
    eq(texts('.native-item'), 'R:0,S:1', 'duplicata scartata');
    // Il controllo di coerenza vede il disallineamento già qui, prima di qualsiasi effetto sul DOM.
    await assertModulesConsistent();
    const nodeS = $$('.native-item')[1];
    await setItems([
        { id: 's', label: 'S' },
        { id: 'r', label: 'R' },
    ]);
    eq(texts('.keyed .item'), 'S,R', 'repeat con componenti');
    eq(texts('.native-item'), 'S:0,R:1', 'repeat nativo');
    eq($$('.native-item')[0], nodeS, 'stesso nodo di S');
});

done();
