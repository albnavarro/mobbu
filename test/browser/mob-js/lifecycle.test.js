/**
 * Ciclo di vita: onMount (ordine, element, scoped, async, errori), funzione di cleanup, remove, refs. Gira NEL
 * BROWSER.
 *
 * Spec: docs/data/mob-js/{on-mount,refs,component,remove}.json,
 * docs/snippets/mob-js/{on-mount,on-mount-async,refs,component-base,defaults}.js;
 * src/js/todo/test-concept/MOB-JS.md §7 "Base".
 */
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

/** @type {string[]} */
const log = [];

/** Stato osservato dentro gli onMount, letto dai test. */
/** @type {Record<string, any>} */
const seen = {};

/** Funzioni dei componenti esposte ai test. */
/** @type {Record<string, any>} */
const api = {};

const Leaf = MobJs.createComponent({
    tag: 'test-leaf',
    component: ({ onMount, getState }) => {
        const { name } = getState();
        onMount(({ element }) => {
            log.push(`mount:${name}`);
            seen[`leaf-${name}-connected`] = element.isConnected;
            return () => log.push(`destroy:${name}`);
        });
        return htmlObject({ className: `leaf leaf-${name}`, content: name });
    },
    props: { name: { __value: '', __type: String } },
});

const Tree = MobJs.createComponent({
    tag: 'test-tree',
    component: ({ onMount, staticProps, remove }) => {
        api.removeTree = remove;
        onMount(({ element }) => {
            log.push('mount:tree');
            seen.treeElement = element;
            seen.treeSeesLeaf = !!element.querySelector('.leaf-a');
            return () => log.push('destroy:tree');
        });
        return htmlObject({
            className: 'tree',
            content: [
                { component: Leaf, modules: staticProps({ name: 'a' }) },
                { component: Leaf, modules: staticProps({ name: 'b' }) },
            ],
        });
    },
});

const ScopedTree = MobJs.createComponent({
    tag: 'test-scoped-tree',
    scoped: true,
    component: ({ onMount, staticProps }) => {
        onMount(({ element }) => {
            log.push('mount:scoped');
            seen.scopedSeesLeaf = !!element.querySelector('.leaf-s');
        });
        return htmlObject({
            className: 'scoped-tree',
            content: { component: Leaf, modules: staticProps({ name: 's' }) },
        });
    },
});

const AsyncMount = MobJs.createComponent({
    tag: 'test-async-mount',
    component: ({ onMount }) => {
        onMount(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            log.push('mount:async');
            return () => log.push('destroy:async');
        });
        return htmlObject({ className: 'async-mount' });
    },
});

const Refs = MobJs.createComponent({
    tag: 'test-refs',
    component: ({ onMount, setRef, getRef, getRefs, staticProps }) => {
        api.getRef = getRef;
        api.getRefs = getRefs;
        onMount(() => {
            seen.refsInMount = getRef();
            seen.refsArrayInMount = getRefs();
        });
        return htmlObject({
            className: 'refs',
            content: [
                {
                    tag: 'ul',
                    modules: setRef('list'),
                    content: [1, 2, 3].map((i) => ({
                        tag: 'li',
                        className: `item-${i}`,
                        modules: setRef('item'),
                        content: String(i),
                    })),
                },
                {
                    component: Leaf,
                    modules: [setRef('leaf'), staticProps({ name: 'ref' })],
                },
            ],
        });
    },
});

/** Componente con errore nell'onMount: gli altri devono montare comunque. */
const Failing = MobJs.createComponent({
    tag: 'test-failing',
    component: ({ onMount }) => {
        onMount(() => {
            throw new Error('boom');
        });
        return htmlObject({ className: 'failing' });
    },
});

/** @type {{ warn: string[]; error: string[] }} */
let mountConsole = { warn: [], error: [] };

mountConsole = await captureConsole(() =>
    mountApp({
        components: [Tree, ScopedTree, AsyncMount, Refs, Failing],
        layout: () =>
            htmlObject({
                className: 'layout',
                content: [
                    { component: Tree },
                    { component: ScopedTree },
                    { component: AsyncMount },
                    { component: Refs },
                    { component: Failing },
                ],
            }),
    })
);

await test('onMount riceve il root del componente, già nel DOM', () => {
    eq(seen.treeElement, $('.tree'));
    eq(seen['leaf-a-connected'], true);
});

await test('onMount: ogni istanza una volta', () => {
    for (const name of ['tree', 'a', 'b', 'scoped', 's', 'ref']) {
        eq(log.filter((entry) => entry === `mount:${name}`).length, 1, name);
    }
});

await test('onMount (non scoped): i componenti figli sono già renderizzati', () => {
    eq(seen.treeSeesLeaf, true);
});

await test('onMount (non scoped): i figli prima del padre', () => {
    ok(log.indexOf('mount:a') < log.indexOf('mount:tree'), log.join());
    ok(log.indexOf('mount:b') < log.indexOf('mount:tree'), log.join());
});

await test('scoped: onMount prima che i figli siano creati', () => {
    eq(seen.scopedSeesLeaf, false);
    ok(log.indexOf('mount:scoped') < log.indexOf('mount:s'), log.join());
    ok($('.scoped-tree .leaf-s'), 'figlio renderizzato dopo');
});

await test('onMount async: completato prima di afterInit', () => {
    ok(log.includes('mount:async'), log.join());
});

await test('errore in onMount: console.error, il resto dell’app monta', () => {
    ok(
        mountConsole.error.some((text) => text.includes('onMount error')),
        mountConsole.error.join('\n')
    );
    ok($('.failing'), 'componente renderizzato');
    ok($('.refs'), 'componenti successivi renderizzati');
});

await test('getRef: il primo nodo per nome; ref su componente = root del componente', () => {
    const refs = seen.refsInMount;
    eq(refs.list, $('.refs ul'));
    eq(refs.leaf, $('.refs .leaf-ref'));
    eq(refs.item, $('.refs .item-1'), 'il primo in ordine di documento');
});

await test('getRefs: tutti i nodi per nome, in ordine di documento', () => {
    const refs = seen.refsArrayInMount;
    eq(refs.item.length, 3);
    eq(
        refs.item.map((/** @type {HTMLElement} */ el) => el.textContent).join(),
        '1,2,3'
    );
    eq(refs.list.length, 1);
    eq(refs.leaf[0], $('.refs .leaf-ref'));
});

await test('getRef dopo il mount: nodi aggiornati se rimossi dal DOM', () => {
    $('.refs .item-2').remove();
    eq(
        api
            .getRefs()
            .item.map((/** @type {HTMLElement} */ el) => el.textContent)
            .join(),
        '1,3'
    );
});

await test('remove(): DOM rimosso, cleanup del componente e dei figli', async () => {
    log.length = 0;
    api.removeTree();
    await settle();
    eq($('.tree'), null);
    eq($('.leaf-a'), null);
    ok(log.includes('destroy:tree'), log.join());
    ok(log.includes('destroy:a'), log.join());
    ok(log.includes('destroy:b'), log.join());
    eq(log.includes('destroy:s'), false, 'altri componenti intatti');
});

done();
