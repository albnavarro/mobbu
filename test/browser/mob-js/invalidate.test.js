/**
 * invalidate: render iniziale, re-render solo sulle prop osservate (stringa e proxi), componenti interni distrutti e
 * ricreati, beforeUpdate/afterUpdate, render che restituisce un array, invalidate annidati, repeat dentro
 * invalidate, getRefs aggiornati dopo il re-render. Gira NEL BROWSER.
 *
 * Spec: docs/data/mob-js/{invalidate,invalidate-vs-repeater,refs}.json,
 * docs/snippets/mob-js/{invalidate,invalidate-proxi,refs-invalidate}.js; test/docs/MOB-JS.md §3, §7.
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
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp } from '../../infra/mob-js-app.js';

/** @param {string} selector */
const $$ = (selector) =>
    /** @type {HTMLElement[]} */ ([...document.querySelectorAll(selector)]);
/** @param {string} selector */
const texts = (selector) =>
    $$(selector)
        .map((el) => el.textContent)
        .join();

/** @type {Record<string, any>} */
let p = {};

/** @type {string[]} */
const log = [];

let renders = 0;

const Card = MobJs.createComponent({
    tag: 'test-invalidate-card',
    component: ({ getState, onMount }) => {
        const { label } = getState();
        onMount(() => {
            log.push(`mount:${label}`);
            return () => log.push(`destroy:${label}`);
        });
        return htmlObject({ className: 'card', content: label });
    },
    props: { label: { __value: '', __type: String } },
});

const Host = MobJs.createComponent({
    tag: 'test-invalidate-host',
    component: (params) => {
        p = params;
        const {
            invalidate,
            repeat,
            bindObject,
            getState,
            getProxi,
            staticProps,
            setRef,
        } = params;
        const proxi = getProxi();

        return htmlObject({
            className: 'host',
            content: [
                {
                    className: 'by-string',
                    content: invalidate({
                        observe: ['items', 'title'],
                        beforeUpdate: () => log.push('before'),
                        afterUpdate: () => log.push('after'),
                        render: () => {
                            renders++;
                            const { items, title } = getState();
                            return htmlObject({
                                className: 'block',
                                content: [
                                    { tag: 'h3', content: title },
                                    ...items.map(
                                        (/** @type {string} */ item) => ({
                                            component: Card,
                                            modules: [
                                                staticProps({ label: item }),
                                                setRef('card'),
                                            ],
                                        })
                                    ),
                                ],
                            });
                        },
                    }),
                },
                {
                    className: 'by-proxi',
                    content: invalidate({
                        observe: [() => proxi.title],
                        render: () =>
                            // Più nodi radice: render può restituire un array.
                            [
                                htmlObject({
                                    tag: 'span',
                                    className: 'p1',
                                    content: proxi.title,
                                }),
                                htmlObject({
                                    tag: 'span',
                                    className: 'p2',
                                    content: proxi.title,
                                }),
                            ],
                    }),
                },
                {
                    className: 'outer',
                    content: invalidate({
                        observe: ['title'],
                        render: () =>
                            htmlObject({
                                className: 'outer-block',
                                content: [
                                    {
                                        tag: 'b',
                                        className: 'outer-title',
                                        content: proxi.title,
                                    },
                                    {
                                        className: 'inner',
                                        content: invalidate({
                                            observe: ['other'],
                                            render: () =>
                                                htmlObject({
                                                    className: 'inner-block',
                                                    content: `${proxi.title}/${proxi.other}`,
                                                }),
                                        }),
                                    },
                                    {
                                        className: 'inner-repeat',
                                        content: repeat({
                                            observe: 'items',
                                            render: ({ current }) =>
                                                htmlObject({
                                                    tag: 'i',
                                                    className: 'repeated',
                                                    content: bindObject`${() => current.value}`,
                                                }),
                                        }),
                                    },
                                ],
                            }),
                    }),
                },
            ],
        });
    },
    state: {
        items: { __value: ['a', 'b'], __type: Array },
        title: { __value: 't1', __type: String },
        other: { __value: 'o1', __type: String },
        notObserved: { __value: 0, __type: Number },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

afterEach(assertModulesConsistent);

const initialRenders = renders;

await test('render iniziale (componenti interni montati)', () => {
    eq(texts('.by-string h3'), 't1');
    eq(texts('.by-string .card'), 'a,b');
    ok(log.includes('mount:a') && log.includes('mount:b'), log.join());
    eq(initialRenders, 1);
});

await test('render iniziale: afterUpdate sì, beforeUpdate no', () => {
    eq(log.filter((e) => e === 'after').length, 1, log.join());
    eq(log.filter((e) => e === 'before').length, 0, log.join());
});

await test('prop non osservata: nessun re-render', async () => {
    p.setState('notObserved', 1);
    await settle();
    eq(renders, initialRenders);
});

await test('prop osservata: re-render, componenti vecchi distrutti e nuovi montati', async () => {
    log.length = 0;
    const before = $$('.by-string .card');
    p.setState('items', ['a', 'c']);
    await settle();
    eq(texts('.by-string .card'), 'a,c');
    eq(renders, initialRenders + 1);
    ok(log.includes('destroy:a') && log.includes('destroy:b'), log.join());
    ok(log.includes('mount:a') && log.includes('mount:c'), log.join());
    ok(
        $$('.by-string .card').every((el) => !before.includes(el)),
        'nodi nuovi'
    );
});

await test('beforeUpdate prima del render, afterUpdate dopo', () => {
    const before = log.indexOf('before');
    const after = log.indexOf('after');
    ok(before >= 0 && after > before, log.join());
    ok(
        log.indexOf('mount:c') < after,
        'afterUpdate dopo il mount dei nuovi componenti'
    );
});

await test('più prop osservate cambiate nello stesso tick: un solo re-render', async () => {
    const start = renders;
    p.setState('items', ['d']);
    p.setState('title', 't2');
    await settle();
    eq(renders, start + 1);
    eq(texts('.by-string h3'), 't2');
    eq(texts('.by-string .card'), 'd');
});

await test('observe con proxi e render che restituisce un array', () => {
    eq(texts('.by-proxi span'), 't2,t2');
    eq($$('.by-proxi > span').length, 2);
});

await test('getRefs dopo il re-render: solo i nodi nuovi', async () => {
    p.setState('items', ['e', 'f']);
    await settle();
    eq(
        p
            .getRefs()
            .card.map((/** @type {HTMLElement} */ el) => el.textContent)
            .join(),
        'e,f'
    );
    ok(
        p
            .getRefs()
            .card.every((/** @type {HTMLElement} */ el) => el.isConnected),
        'connessi'
    );
});

await test('invalidate annidato: l’interno si aggiorna da solo, l’esterno resta', async () => {
    const outerNode = $$('.outer-block')[0];
    p.setState('other', 'o2');
    await settle();
    eq(texts('.inner-block'), 't2/o2');
    eq($$('.outer-block')[0], outerNode, 'esterno non ridisegnato');
});

await test('invalidate annidato: il re-render dell’esterno ricrea l’interno, ancora reattivo', async () => {
    p.setState('title', 't3');
    await settle();
    eq(texts('.outer-title'), 't3');
    eq(texts('.inner-block'), 't3/o2');
    p.setState('other', 'o3');
    await settle();
    eq(texts('.inner-block'), 't3/o3');
});

await test('repeat dentro invalidate: aggiornato, e ricreato reattivo dopo il re-render dell’esterno', async () => {
    eq(texts('.repeated'), 'e,f');
    p.setState('items', ['g']);
    await settle();
    eq(texts('.repeated'), 'g');
    p.setState('title', 't4');
    await settle();
    p.setState('items', ['h', 'i']);
    await settle();
    eq(texts('.repeated'), 'h,i');
});

done();
