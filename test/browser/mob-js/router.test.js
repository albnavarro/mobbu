/**
 * Router: rotta index, loadUrl (stringa, parametri da stringa e da oggetto), dati/params/props passati al layout,
 * layout async, pageNotFound, redirect, titolo (basePageName + pageName), eventi (beforeRouteChange,
 * afterRouteChange, onRouteLoading), transizioni (beforePageTransition, pageTransition, skipTransition), link `<a>`,
 * getActiveRoute/getActiveParams, getPagePath/getPageTree/getPageTreeFromPath, componenti della rotta precedente
 * distrutti. Gira NEL BROWSER.
 *
 * Spec: docs/data/mob-js/{routing,initialization}.json, docs/snippets/mob-js/{route-*,routing-*,redirect,
 * before-page-transition,page-transition,before-route-change,after-route-change,active-*,get-page-*}.js;
 * src/js/todo/test-concept/MOB-JS.md §7 "Router".
 */
import { MobJs, htmlObject } from '@mobJs';
import { test, eq, ok, settle, done } from '../../infra/browser-harness.js';
import { mountApp, navigate, routeLoaded } from '../../infra/mob-js-app.js';

/** @param {string} selector */
const $ = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

/** @type {string[]} */
const log = [];

/** Argomenti dell'ultima chiamata di ogni layout. */
/** @type {Record<string, any>} */
const layoutArgs = {};

/** @type {any[]} */
const redirectArgs = [];

/** @type {any[]} */
const transitions = [];

const Page = MobJs.createComponent({
    tag: 'test-router-page',
    component: ({ getState, onMount }) => {
        const { name } = getState();
        onMount(() => {
            log.push(`mount:${name}`);
            return () => log.push(`destroy:${name}`);
        });
        return htmlObject({
            className: `page page-${name}`,
            content: [
                { tag: 'span', content: name },
                {
                    tag: 'a',
                    className: 'link-about',
                    attributes: { href: '#about' },
                },
                {
                    tag: 'a',
                    className: 'link-params',
                    attributes: { href: '#about?x=1&y=two' },
                },
            ],
        });
    },
    props: { name: { __value: '', __type: String } },
});

/** @param {string} name */
const layout = (name) => (/** @type {any} */ args) => {
    layoutArgs[name] = args;
    log.push(`layout:${name}`);
    return htmlObject({
        component: Page,
        modules: MobJs.staticProps({ name }),
    });
};

const routes = [
    { hash: 'home', layout: layout('home'), props: {} },
    {
        hash: 'about',
        pageName: 'About',
        templateName: 'tpl-a',
        layout: layout('about'),
        props: { p: 1 },
    },
    {
        hash: 'about-sub',
        pageName: 'Sub',
        parent: 'about',
        layout: layout('about-sub'),
        props: {},
    },
    {
        hash: 'async',
        pageName: 'Async',
        layout: async (/** @type {any} */ args) => {
            await new Promise((resolve) => setTimeout(resolve, 30));
            return layout('async')(args);
        },
        props: {},
    },
    {
        hash: 'no-transition',
        skipTransition: true,
        layout: layout('no-transition'),
        props: {},
    },
    { hash: 'pageNotFound', layout: layout('404'), props: {} },
];

const unsubscribeBefore = MobJs.beforeRouteChange((/** @type {any} */ data) =>
    log.push(`before:${data.currentRoute}>${data.nextRoute}`)
);
const unsubscribeAfter = MobJs.afterRouteChange((/** @type {any} */ data) =>
    log.push(`after:${data.previousRoute}>${data.currentRoute}`)
);
const unsubscribeLoading = MobJs.onRouteLoading(
    (/** @type {boolean} */ value) => log.push(`loading:${value}`)
);

await mountApp({
    components: [Page],
    routes,
    options: {
        pageNotFound: 'pageNotFound',
        basePageName: 'Site',
        redirect: (/** @type {{ route: string }} */ { route }) => {
            redirectArgs.push(route);
            return route.replace('old-about', 'about');
        },
        beforePageTransition: async (/** @type {any} */ args) => {
            transitions.push([
                'before',
                args.oldRoute,
                args.newRoute,
                args.oldNode.isConnected,
            ]);
        },
        pageTransition: async (/** @type {any} */ args) => {
            transitions.push([
                'page',
                args.oldRoute,
                args.newRoute,
                // Il clone della pagina vecchia ha anche lui id="content": si confronta il contenuto.
                !!args.newNode.querySelector(`.page-${args.newRoute}`),
                !!args.oldNode.querySelector(`.page-${args.oldRoute}`),
            ]);
        },
    },
});

await test('avvio: rotta index, getActiveRoute, titolo senza pageName = basePageName', () => {
    ok($('#content .page-home'), 'home');
    eq(MobJs.getActiveRoute().route, 'home');
    eq(document.title, 'Site');
    eq(document.body.dataset.route, 'home');
});

await test('loadUrl: layout con data, params, props; titolo, dataset del body, activeRoute', async () => {
    log.length = 0;
    await navigate('about');
    ok($('#content .page-about'), 'about');
    eq($('#content .page-home'), null);
    const { data, params, props } = layoutArgs.about;
    eq(
        JSON.stringify(data),
        JSON.stringify({
            hash: 'about',
            pageName: 'About',
            templateName: 'tpl-a',
        })
    );
    eq(JSON.stringify(params), '{}');
    eq(props.p, 1);
    eq(document.title, 'Site - About');
    eq(document.body.dataset.route, 'about');
    eq(document.body.dataset.template, 'tpl-a');
    eq(
        JSON.stringify(MobJs.getActiveRoute()),
        JSON.stringify({ route: 'about', templateName: 'tpl-a' })
    );
});

await test('ordine: loading true, beforeRouteChange, layout, afterRouteChange, loading false', () => {
    eq(
        log
            .filter((e) => !e.startsWith('mount') && !e.startsWith('destroy'))
            .join(),
        [
            'loading:true',
            'before:home>about',
            'layout:about',
            'after:home>about',
            'loading:false',
        ].join()
    );
});

await test('componenti della rotta precedente distrutti, nuovi montati', () => {
    ok(log.includes('destroy:home'), log.join());
    ok(log.includes('mount:about'), log.join());
});

await test('transizioni: beforePageTransition (clone non ancora nel DOM) e pageTransition', () => {
    eq(
        JSON.stringify(transitions.at(-2)),
        JSON.stringify(['before', 'home', 'about', false])
    );
    eq(
        JSON.stringify(transitions.at(-1)),
        JSON.stringify(['page', 'home', 'about', true, true])
    );
});

await test('parametri da stringa: getActiveParams, params del layout (valori stringa)', async () => {
    await navigate('about?a=1&b=x');
    eq(
        JSON.stringify(MobJs.getActiveParams()),
        JSON.stringify({ a: '1', b: 'x' })
    );
    eq(
        JSON.stringify(layoutArgs.about.params),
        JSON.stringify({ a: '1', b: 'x' })
    );
    eq(location.hash, '#about?a=1&b=x');
});

await test('parametri da oggetto', async () => {
    await navigate('about', { params: { c: 2, d: 'y' } });
    eq(
        JSON.stringify(MobJs.getActiveParams()),
        JSON.stringify({ c: '2', d: 'y' })
    );
    eq(location.hash, '#about?c=2&d=y');
});

await test('stessa rotta con parametri diversi: ricaricata', async () => {
    log.length = 0;
    await navigate('about?c=3');
    ok(log.includes('layout:about'), log.join());
});

await test('skipTransition (loadUrl e rotta): nessuna transizione', async () => {
    const count = transitions.length;
    await navigate('home', { skipTransition: true });
    eq(transitions.length, count, 'loadUrl skipTransition');
    await navigate('no-transition');
    eq(transitions.length, count, 'route.skipTransition');
});

await test('layout async: attesa prima di sostituire la pagina', async () => {
    await navigate('async');
    ok($('#content .page-async'), 'async');
    eq(document.title, 'Site - Async');
});

await test('hash sconosciuto: pageNotFound', async () => {
    await navigate('does-not-exist');
    ok($('#content .page-404'), '404');
    eq(MobJs.getActiveRoute().route, 'pageNotFound');
});

await test('redirect: riceve l’hash completo (con # e parametri), la rotta restituita viene caricata', async () => {
    redirectArgs.length = 0;
    await navigate('old-about?z=1');
    ok($('#content .page-about'), 'about');
    eq(redirectArgs.at(-1), '#old-about?z=1');
    eq(JSON.stringify(MobJs.getActiveParams()), JSON.stringify({ z: '1' }));
});

await test('link <a href="#…">: navigazione, anche con parametri', async () => {
    await navigate('home');
    let loaded = routeLoaded('click about');
    $('.link-about').click();
    await loaded;
    ok($('#content .page-about'), 'about');
    loaded = routeLoaded('click params');
    $('.link-params').click();
    await loaded;
    eq(
        JSON.stringify(MobJs.getActiveParams()),
        JSON.stringify({ x: '1', y: 'two' })
    );
});

await test('loadUrl durante un caricamento: ignorato', async () => {
    await navigate('home');
    const loaded = routeLoaded('async');
    const started = new Promise((resolve) => {
        const unsubscribe = MobJs.onRouteLoading(
            (/** @type {boolean} */ value) => {
                if (!value) return;
                unsubscribe();
                resolve(undefined);
            }
        );
    });
    MobJs.loadUrl({ url: 'async' });
    await started;
    MobJs.loadUrl({ url: 'about' });
    await loaded;
    await settle();
    ok($('#content .page-async'), 'resta async');
    eq(location.hash, '#async');
});

// INCOERENZA 16 (corretta): loadUrl verso l'hash corrente non genera hashchange; parametri e skipTransition della
// chiamata non devono restare alla navigazione successiva (link o storia).

await test('loadUrl verso la rotta corrente: nessuna navigazione', async () => {
    await navigate('home');
    log.length = 0;
    MobJs.loadUrl({ url: 'home' });
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 50));
    eq(log.length, 0, log.join());
    ok($('#content .page-home'), 'home');
});

await test('loadUrl verso la rotta corrente non lascia parametri/skipTransition al link successivo', async () => {
    MobJs.loadUrl({ url: 'home', skipTransition: true });
    const count = transitions.length;
    const loaded = routeLoaded('link');
    $('.link-params').click();
    await loaded;
    eq(
        JSON.stringify(MobJs.getActiveParams()),
        JSON.stringify({ x: '1', y: 'two' }),
        'params del link'
    );
    ok(transitions.length > count, 'transizione eseguita');
});

await test('loadUrl verso la rotta corrente non lascia parametri alla navigazione storica (indietro)', async () => {
    await navigate('about?k=5');
    await navigate('home');
    MobJs.loadUrl({ url: 'home' });
    const loaded = routeLoaded('history.back');
    history.back();
    await loaded;
    eq(location.hash, '#about?k=5');
    eq(JSON.stringify(MobJs.getActiveParams()), JSON.stringify({ k: '5' }));
});

await test('getPagePath: percorso dalla radice, con hash e name', () => {
    eq(
        JSON.stringify(MobJs.getPagePath({ hash: 'about-sub' })),
        JSON.stringify([
            { name: 'About', hash: 'about' },
            { name: 'Sub', hash: 'about-sub' },
        ])
    );
    eq(JSON.stringify(MobJs.getPagePath({ hash: 'missing' })), '[]');
});

await test('getPageTree e getPageTreeFromPath', () => {
    const about = MobJs.getPageTree().find(
        (/** @type {any} */ node) => node.hash === 'about'
    );
    eq(
        JSON.stringify(about?.children),
        JSON.stringify([{ hash: 'about-sub', name: 'Sub', children: [] }])
    );
    eq(
        JSON.stringify(MobJs.getPageTreeFromPath({ hash: 'about' })),
        JSON.stringify([{ hash: 'about-sub', name: 'Sub', children: [] }])
    );
    ok(
        !MobJs.getPageTree().some(
            (/** @type {any} */ node) => node.hash === 'about-sub'
        ),
        'figlio non al primo livello'
    );
});

await test('unsubscribe degli eventi di rotta', async () => {
    unsubscribeBefore();
    unsubscribeAfter();
    unsubscribeLoading();
    log.length = 0;
    await navigate('about-sub');
    eq(
        log.filter((e) => /^(before|after|loading):/.test(e)).length,
        0,
        log.join()
    );
});

done();
