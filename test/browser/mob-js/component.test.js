/**
 * Componenti: createComponent, htmlObject/htmlString, stato iniziale, props, attributi sul nodo componente,
 * componente async, componentDefaultProps.debug. Gira NEL BROWSER.
 *
 * Spec: docs/data/mob-js/{component,html-object,attributes,initialization}.json,
 * docs/snippets/mob-js/{definition,component-base,component-async,html-object-*,attributes,html-string,defaults}.js;
 * src/js/todo/test-concept/MOB-JS.md §7 "Base".
 */
import { MobJs, htmlObject, htmlString } from '@mobJs';
import { test, eq, ok, done } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

/** @param {string} selector */
const $ = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

const Child = MobJs.createComponent({
    tag: 'test-child',
    component: ({ getState }) => {
        const { label, count } = getState();
        return htmlObject({
            className: 'child',
            content: [
                { tag: 'span', className: 'child__label', content: label },
                {
                    tag: 'span',
                    className: 'child__count',
                    content: String(count),
                },
            ],
        });
    },
    props: {
        label: { __value: 'default', __type: String },
        count: { __value: 0, __type: Number },
    },
});

const Basic = MobJs.createComponent({
    tag: 'test-basic',
    component: ({ getState, id }) => {
        const { title, list } = getState();
        return htmlObject({
            tag: 'section',
            className: 'basic',
            attributes: { 'data-id': id },
            content: [
                { tag: 'h2', className: 'basic__title', content: title },
                {
                    tag: 'span',
                    className: 'basic__list',
                    content: list.join(','),
                },
            ],
        });
    },
    state: {
        title: { __value: 'hello', __type: String },
        list: { __value: [1, 2], __type: Array },
    },
});

const Markup = MobJs.createComponent({
    tag: 'test-markup',
    component: () =>
        htmlObject({
            className: 'markup',
            content: [
                { className: 'no-tag' },
                { tag: 'span', className: 'one' },
                { tag: 'span', className: 'two  three ' },
                { tag: 'span', className: ['four', 'five six'] },
                {
                    tag: 'a',
                    className: 'attrs',
                    attributes: {
                        href: '#x',
                        name: 'my-name',
                        hidden: false,
                        title: null,
                        tabindex: 0,
                    },
                    dataAttributes: { prop: 'prop-1', skip: false },
                },
                {
                    tag: 'span',
                    className: 'style',
                    style: {
                        color: 'red',
                        'padding-top': '3px',
                        '--my-var': '2',
                    },
                },
                {
                    tag: 'ul',
                    className: 'nested',
                    content: [
                        [{ tag: 'li', content: 'a' }],
                        { tag: 'li', content: 'b' },
                        '<li>c</li>',
                        htmlString('<li class="from-string">d</li>'),
                    ],
                },
            ],
        }),
});

const FromString = MobJs.createComponent({
    tag: 'test-from-string',
    component: () =>
        htmlString(
            '<p class="from-html-string"><strong>title</strong></p><p>ignored</p>'
        ),
});

const AsyncComponent = MobJs.createComponent({
    tag: 'test-async',
    component: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return htmlObject({ className: 'async', content: 'async done' });
    },
});

const Parent = MobJs.createComponent({
    tag: 'test-parent',
    component: ({ staticProps }) =>
        htmlObject({
            className: 'parent',
            content: [
                { component: Child, className: 'child-default' },
                {
                    component: Child,
                    className: ['child-static', 'extra '],
                    style: { color: 'red' },
                    attributes: { 'aria-label': 'my-label' },
                    modules: staticProps({ label: 'from parent', count: 3 }),
                },
            ],
        }),
});

await mountApp({
    components: [Basic, Markup, FromString, AsyncComponent, Parent],
    layout: () =>
        htmlObject({
            className: 'layout',
            content: [
                { component: Basic },
                { component: Markup },
                { component: FromString },
                { component: AsyncComponent },
                { component: Parent },
            ],
        }),
    options: { componentDefaultProps: { debug: true } },
});

await test('il tag del componente è sostituito dal DOM restituito', () => {
    eq(document.querySelector('test-basic'), null);
    eq($('.basic').tagName, 'SECTION');
    eq($('.basic').parentElement, $('.layout'));
});

await test('getState restituisce lo stato iniziale dichiarato', () => {
    eq($('.basic__title').textContent, 'hello');
    eq($('.basic__list').textContent, '1,2');
});

await test('id del componente: stringa non vuota, unica per istanza', () => {
    const id = $('.basic').dataset.id ?? '';
    ok(id.length > 0, 'id');
    const ids = [...document.querySelectorAll('.child')].map(
        (el) => el.getAttribute('data-mobjs') ?? ''
    );
    eq(ids.length, 2);
    ok(ids[0] && ids[1] && ids[0] !== ids[1], `id distinti ${ids}`);
});

await test('componentDefaultProps.debug: data-mobjs con l’id su ogni componente', () => {
    eq($('.basic').getAttribute('data-mobjs'), $('.basic').dataset.id);
    eq(document.querySelectorAll('.layout > [data-mobjs]').length, 5);
});

await test('htmlObject: tag di default div', () => {
    eq($('.no-tag').tagName, 'DIV');
    eq($('.markup').tagName, 'DIV');
});

await test('htmlObject: className stringa, stringa multipla, array', () => {
    eq($('.one').className, 'one');
    eq($('.two').className, 'two three');
    eq($('.four').className, 'four five six');
});

await test('htmlObject: attributes (false/null saltati) e dataAttributes', () => {
    const a = $('.attrs');
    eq(a.getAttribute('href'), '#x');
    eq(a.getAttribute('name'), 'my-name');
    eq(a.getAttribute('tabindex'), '0');
    eq(a.hasAttribute('hidden'), false);
    eq(a.hasAttribute('title'), false);
    eq(a.dataset.prop, 'prop-1');
    eq(a.hasAttribute('data-skip'), false);
});

await test('htmlObject: style con nomi CSS (kebab-case) e custom property', () => {
    eq($('.style').style.color, 'red');
    eq($('.style').style.paddingTop, '3px');
    eq($('.style').style.getPropertyValue('--my-var'), '2');
});

await test('htmlObject: content annidato (array, oggetto, stringa HTML, Element)', () => {
    eq([...$('.nested').children].map((li) => li.textContent).join(''), 'abcd');
    ok($('.nested .from-string'), 'Element da htmlString');
});

await test('htmlString: un solo nodo, il primo elemento della stringa', () => {
    eq($('.from-html-string').innerHTML, '<strong>title</strong>');
    eq(document.querySelectorAll('.layout > p').length, 1);
});

await test('componente async: renderizzato prima di afterInit', () => {
    eq($('.async').textContent, 'async done');
});

await test('props: default senza parent, staticProps dal parent', () => {
    eq($('.child-default .child__label').textContent, 'default');
    eq($('.child-default .child__count').textContent, '0');
    eq($('.child-static .child__label').textContent, 'from parent');
    eq($('.child-static .child__count').textContent, '3');
});

await test('className/style/attributes sul nodo componente passano al root del componente', () => {
    const child = $('.child-static');
    eq(child.className, 'child child-static extra');
    eq(child.style.color, 'red');
    eq(child.getAttribute('aria-label'), 'my-label');
});

done();
