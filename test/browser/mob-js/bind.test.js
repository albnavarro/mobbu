/**
 * Binding: bindText, bindObject, bindEffect, bindProps (padre → figlio), unBind, bindStore/getBoundedProxi. Gira NEL
 * BROWSER.
 *
 * Spec: docs/data/mob-js/{bind-text,bind-object,bind-effect,bind-props,unbind,bind-store,get-proxi}.json,
 * docs/snippets/mob-js/{bind-text,bind-object*,bind-effect-*,bind-props*,un-bind,bind-store,definition-bind-store}.js;
 * src/js/todo/test-concept/MOB-JS.md §3 (quando il DOM è aggiornato), §7 "Binding".
 */
import { MobCore } from '@mobCore';
import { MobJs, htmlObject } from '@mobJs';
import {
    test,
    eq,
    ok,
    settle,
    captureConsole,
    done,
} from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

/** @param {string} selector */
const $ = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));
/** @param {string} selector */
const text = (selector) => $(selector).textContent;

/** @type {Record<string, any>} */
let p = {};

/** @type {Record<string, any>} */
let s = {};

/** Conteggio dei render del figlio: bindProps non deve ricreare il componente. */
let childRenders = 0;

/** Parametri dei figli per `tag`. */
/** @type {Record<string, any>} */
const children = {};

/** Argomenti ricevuti da `props` di bindProps con observe esplicito. */
/** @type {any[]} */
const explicitPropsArgs = [];

const externalStore = MobCore.createStore({
    externalCount: { __value: 0, __type: Number },
});

const Child = MobJs.createComponent({
    tag: 'test-bind-child',
    component: function ({ bindText, getState }) {
        childRenders++;
        const { tag } = getState();
        children[tag] = arguments[0];
        return htmlObject({
            className: `bind-child bind-child-${tag}`,
            content: bindText`${'label'}:${'count'}`,
        });
    },
    props: {
        tag: { __value: '', __type: String },
        label: { __value: '', __type: String },
        count: { __value: 0, __type: Number },
    },
});

const Binder = MobJs.createComponent({
    tag: 'test-binder',
    component: (params) => {
        p = params;
        const {
            bindText,
            bindObject,
            bindEffect,
            bindProps,
            staticProps,
            getProxi,
        } = params;
        const proxi = getProxi();

        return htmlObject({
            className: 'binder',
            content: [
                {
                    className: 'text-simple',
                    content: bindText`count: ${'count'}`,
                },
                {
                    className: 'text-multi',
                    content: bindText`<b>${'label'}</b> / ${'count'}`,
                },
                {
                    className: 'text-path',
                    content: bindText`${'obj.a.b'}-${'list[1]'}`,
                },
                {
                    className: 'object-auto',
                    content: bindObject`value: ${() => proxi.count * 2} ${() => proxi.label}`,
                },
                {
                    className: 'object-explicit',
                    content: bindObject`value: ${{
                        observe: 'label',
                        value: () => `${proxi.label}-${proxi.count}`,
                    }}`,
                },
                {
                    className: 'effect-auto',
                    modules: bindEffect({
                        toggleClass: {
                            active: () => proxi.active,
                            white: () => proxi.color === 'white',
                        },
                        toggleStyle: {
                            paddingTop: () => (proxi.active ? '30px' : ''),
                        },
                        toggleAttribute: { href: () => proxi.href },
                    }),
                },
                {
                    className: 'effect-explicit',
                    modules: bindEffect({
                        observe: ['color'],
                        toggleClass: { active: () => proxi.active },
                    }),
                },
                {
                    className: 'effect-array',
                    modules: bindEffect([
                        { toggleClass: { active: () => proxi.active } },
                        {
                            toggleClass: {
                                'fill-white': () => proxi.color === 'white',
                                'fill-black': () => proxi.color === 'black',
                            },
                        },
                    ]),
                },
                {
                    component: Child,
                    modules: [
                        staticProps({ tag: 'auto' }),
                        bindProps(() => ({
                            label: proxi.label,
                            count: proxi.count,
                        })),
                        bindEffect({
                            toggleClass: { active: () => proxi.active },
                        }),
                    ],
                },
                {
                    component: Child,
                    modules: [
                        staticProps({ tag: 'explicit' }),
                        bindProps({
                            observe: ['label'],
                            props: (/** @type {any} */ values) => {
                                explicitPropsArgs.push(values);
                                return { label: values.label };
                            },
                        }),
                    ],
                },
            ],
        });
    },
    state: {
        count: { __value: 0, __type: Number },
        label: { __value: 'a', __type: String },
        obj: { __value: { a: { b: 'x' } }, __type: 'any' },
        list: { __value: [1, 2], __type: Array },
        active: { __value: false, __type: Boolean },
        color: { __value: 'black', __type: String },
        href: { __value: '#a', __type: String },
    },
});

const StoreReader = MobJs.createComponent({
    tag: 'test-store-reader',
    bindStore: [externalStore, MobJs.mainStore],
    component: (params) => {
        s = params;
        const { bindObject, bindText, getBoundedProxi } = params;
        const bounded = getBoundedProxi();
        return htmlObject({
            className: 'store-reader',
            content: [
                {
                    className: 'store-object',
                    content: bindObject`${() => bounded.externalCount}`,
                },
                {
                    className: 'store-text',
                    content: bindText`${'externalCount'}/${'own'}`,
                },
                {
                    className: 'store-route',
                    content: bindObject`${() => bounded.afterRouteChange.currentRoute}`,
                },
            ],
        });
    },
    state: { own: { __value: 'own', __type: String } },
});

await mountApp({
    components: [Binder, StoreReader],
    layout: () =>
        htmlObject({
            content: [{ component: Binder }, { component: StoreReader }],
        }),
});

const renders = childRenders;

await test('bindText: render iniziale (chiave semplice, più chiavi con HTML, path)', () => {
    eq(text('.text-simple'), 'count: 0');
    eq($('.text-multi').innerHTML, '<b>a</b> / 0');
    eq(text('.text-path'), 'x-2');
});

await test('bindText: aggiornato al cambio di stato', async () => {
    p.setState('count', 1);
    p.setState('obj', { a: { b: 'y' } });
    p.setState('list', [1, 3]);
    await settle();
    eq(text('.text-simple'), 'count: 1');
    eq($('.text-multi').innerHTML, '<b>a</b> / 1');
    eq(text('.text-path'), 'y-3');
});

await test('bindObject con proxi: dipendenze rilevate', async () => {
    eq(text('.object-auto'), 'value: 2 a');
    p.getProxi().label = 'b';
    await settle();
    eq(text('.object-auto'), 'value: 2 b');
});

await test('bindObject con observe esplicito: aggiornato solo dalle prop osservate', async () => {
    eq(text('.object-explicit'), 'value: b-1');
    p.getProxi().count = 5;
    await settle();
    eq(text('.object-explicit'), 'value: b-1', 'count non osservato');
    p.getProxi().label = 'c';
    await settle();
    eq(text('.object-explicit'), 'value: c-5');
});

await test('bindEffect: render iniziale di classi, stili, attributi', () => {
    const el = $('.effect-auto');
    eq(el.classList.contains('active'), false);
    eq(el.classList.contains('white'), false);
    eq(el.style.paddingTop, '');
    eq(el.getAttribute('href'), '#a');
});

await test('bindEffect con proxi: toggleClass, toggleStyle, toggleAttribute', async () => {
    const proxi = p.getProxi();
    proxi.active = true;
    proxi.color = 'white';
    proxi.href = '#b';
    await settle();
    const el = $('.effect-auto');
    eq(el.classList.contains('active'), true);
    eq(el.classList.contains('white'), true);
    eq(el.style.paddingTop, '30px');
    eq(el.getAttribute('href'), '#b');
    eq(el.classList.contains('effect-auto'), true, 'classi statiche intatte');
});

await test('bindEffect con observe esplicito: ricalcolato solo dalle prop osservate', async () => {
    const proxi = p.getProxi();
    // active è cambiato nel test precedente insieme a color (osservato): la classe è già aggiornata.
    eq($('.effect-explicit').classList.contains('active'), true);
    proxi.active = false;
    await settle();
    eq(
        $('.effect-explicit').classList.contains('active'),
        true,
        'active non osservato'
    );
    proxi.color = 'black';
    await settle();
    eq($('.effect-explicit').classList.contains('active'), false);
});

await test('bindEffect array: ogni oggetto ricalcolato per conto suo', async () => {
    const el = $('.effect-array');
    eq(el.classList.contains('active'), false);
    eq(el.classList.contains('fill-black'), true);
    eq(el.classList.contains('fill-white'), false);
    p.getProxi().color = 'white';
    await settle();
    eq(el.classList.contains('fill-white'), true);
    eq(el.classList.contains('fill-black'), false);
});

await test('bindEffect su un nodo componente: applicato al root del componente', async () => {
    eq($('.bind-child-auto').classList.contains('active'), false);
    p.getProxi().active = true;
    await settle();
    eq($('.bind-child-auto').classList.contains('active'), true);
});

await test('bindProps con proxi: props del figlio aggiornate, componente non ricreato', async () => {
    eq(text('.bind-child-auto'), 'c:5');
    p.getProxi().count = 6;
    await settle();
    eq(text('.bind-child-auto'), 'c:6');
    eq(childRenders, renders);
});

await test('bindProps con observe esplicito: props riceve solo gli stati osservati', () => {
    ok(explicitPropsArgs.length > 0, 'chiamato');
    for (const values of explicitPropsArgs) {
        eq(Object.keys(values).join(), 'label');
    }
    eq(text('.bind-child-explicit'), 'c:0');
});

await test('bindProps con observe esplicito: aggiornato solo dalle prop osservate', async () => {
    const calls = explicitPropsArgs.length;
    p.getProxi().count = 7;
    await settle();
    eq(explicitPropsArgs.length, calls, 'count non osservato');
    p.getProxi().label = 'd';
    await settle();
    eq(text('.bind-child-explicit'), 'd:0');
    eq(explicitPropsArgs.at(-1).label, 'd');
});

await test('unBind (dal figlio): le sue props non seguono più il padre, gli altri figli sì', async () => {
    children.auto.unBind();
    p.getProxi().label = 'e';
    p.getProxi().count = 8;
    await settle();
    eq(text('.bind-child-auto'), 'd:7');
    eq(text('.bind-child-explicit'), 'e:0');
    eq(text('.text-simple'), 'count: 8', 'i binding del padre restano attivi');
});

await test('unBind dal padre: nessun effetto sui bindProps verso i figli', async () => {
    p.unBind();
    p.getProxi().label = 'f';
    await settle();
    eq(text('.bind-child-explicit'), 'f:0');
});

await test('bindStore: lettura dello store esterno (bindObject, bindText, getProxi)', async () => {
    eq(text('.store-object'), '0');
    eq(text('.store-text'), '0/own');
    externalStore.set('externalCount', 3);
    await settle();
    eq(text('.store-object'), '3');
    eq(text('.store-text'), '3/own');
    eq(s.getProxi().externalCount, 3);
    eq(s.getState().externalCount, 3);
});

await test('bindStore: MobJs.mainStore (rotta corrente)', () => {
    eq(text('.store-route'), 'home');
});

await test('bindStore: lo store esterno è in sola lettura dal componente', async () => {
    let threw = false;
    const { warn } = await captureConsole(() => {
        try {
            s.getBoundedProxi().externalCount = 10;
        } catch {
            threw = true;
        }
        s.setState('externalCount', 11);
    });
    eq(externalStore.getProp('externalCount'), 3);
    ok(threw, 'TypeError in strict mode dal proxi');
    ok(warn.length > 0, 'warning da setState');
});

done();
