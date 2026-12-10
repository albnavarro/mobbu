/**
 * inizializeApp: wrapper con componenti (staticProps), rotta index nel contentId, afterInit una sola volta,
 * componentDefaultProps.scoped globale con override per componente. Gira NEL BROWSER.
 *
 * Il router (pageNotFound, loadUrl, redirect, transizioni) è nello step 7.
 *
 * Spec: docs/data/mob-js/{initialization,component,on-mount}.json,
 * docs/snippets/mob-js/{initialization,defaults,wrapper,definition}.js; src/js/todo/test-concept/MOB-JS.md §4, §7.
 */
import { MobJs, htmlObject } from '@mobJs';
import { test, eq, ok, settle, done } from '../../infra/browser-harness.js';

/** @param {string} selector */
const $ = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

/** @type {Record<string, boolean>} */
const seesChild = {};

let afterInitCalls = 0;

const Leaf = MobJs.createComponent({
    tag: 'test-init-leaf',
    component: ({ getState }) =>
        htmlObject({ className: `leaf-${getState().name}` }),
    props: { name: { __value: '', __type: String } },
});

/** @param {string} name @param {boolean | undefined} scoped */
const makeHost = (name, scoped) =>
    MobJs.createComponent({
        tag: `test-init-${name}`,
        scoped,
        component: ({ onMount, staticProps }) => {
            onMount(({ element }) => {
                seesChild[name] = !!element.querySelector(`.leaf-${name}`);
            });
            return htmlObject({
                className: name,
                content: { component: Leaf, modules: staticProps({ name }) },
            });
        },
    });

const ScopedByDefault = makeHost('default', undefined);
const NotScoped = makeHost('not-scoped', false);

const Header = MobJs.createComponent({
    tag: 'test-init-header',
    component: ({ getState }) =>
        htmlObject({
            tag: 'header',
            className: 'header',
            content: getState().title,
        }),
    props: { title: { __value: '', __type: String } },
});

await new Promise((resolve, reject) => {
    MobJs.inizializeApp({
        rootId: '#root',
        contentId: '#content',
        wrapper: async () => {
            MobJs.useComponent([ScopedByDefault, NotScoped, Header]);
            return htmlObject({
                className: 'wrapper',
                content: [
                    {
                        component: Header,
                        modules: MobJs.staticProps({ title: 'site' }),
                    },
                    { tag: 'main', attributes: { id: 'content' } },
                ],
            });
        },
        routes: [
            {
                hash: 'home',
                layout: () =>
                    htmlObject({
                        className: 'home',
                        content: [
                            { component: ScopedByDefault },
                            { component: NotScoped },
                        ],
                    }),
                props: {},
            },
            { hash: 'pageNotFound', layout: () => '404', props: {} },
        ],
        index: 'home',
        pageNotFound: 'pageNotFound',
        restoreScroll: false,
        componentDefaultProps: { scoped: true },
        afterInit: () => {
            afterInitCalls++;
            resolve(undefined);
        },
    }).catch(reject);
});

await settle();

await test('wrapper: renderizzato in rootId, componenti del wrapper con staticProps', () => {
    eq($('#root > .wrapper')?.tagName, 'DIV');
    eq($('.wrapper .header').textContent, 'site');
});

await test('rotta index renderizzata dentro contentId', () => {
    ok($('#content .home'), 'layout home in #content');
});

await test('afterInit chiamato una volta', () => {
    eq(afterInitCalls, 1);
});

await test('componentDefaultProps.scoped: true vale per i componenti senza scoped', () => {
    eq(seesChild.default, false);
});

await test('scoped: false nella definizione prevale sul default globale', () => {
    eq(seesChild['not-scoped'], true);
});

done();
