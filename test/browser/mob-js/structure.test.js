/**
 * Struttura: slot (senza nome, con nome), instanceName e utility per nome/id (stato, metodi, watch), getChildren,
 * getParentId, watchParent, getTree, renderComponent, removeDOM, removeAndDestroyById. Gira NEL BROWSER.
 *
 * Spec: docs/data/mob-js/{slot,instance-name,methods,use-method-by-name,use-method-array-by-name,
 * set-state-by-name,update-state-by-name,get-children,get-parent-id,watch-parent,render-dom,remove-dom,remove}.json e
 * snippet omonimi; src/js/todo/test-concept/MOB-JS.md §6, §7 "Struttura".
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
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
const $$ = (selector) =>
    /** @type {HTMLElement[]} */ ([...document.querySelectorAll(selector)]);

/** Parametri dei componenti per nome logico. */
/** @type {Record<string, any>} */
const c = {};

/** @type {string[]} */
const log = [];

/** @type {any[]} */
const parentWatch = [];

const Layout = MobJs.createComponent({
    tag: 'test-slot-layout',
    component: () =>
        htmlObject({
            tag: 'section',
            className: 'layout',
            content: [
                { tag: 'h1', content: 'title' },
                {
                    className: 'col-left',
                    content: {
                        tag: 'mobjs-slot',
                        attributes: { name: 'left' },
                    },
                },
                { className: 'col-default', content: { tag: 'mobjs-slot' } },
                {
                    className: 'col-right',
                    content: {
                        tag: 'mobjs-slot',
                        attributes: { name: 'right' },
                    },
                },
                {
                    className: 'col-unused',
                    content: {
                        tag: 'mobjs-slot',
                        attributes: { name: 'unused' },
                    },
                },
            ],
        }),
});

const Child = MobJs.createComponent({
    tag: 'test-structure-child',
    component: (params) => {
        const { getState, addMethod, watchParent, onMount } = params;
        const { name } = getState();
        c[name] = params;
        addMethod('hello', (/** @type {string} */ arg) => `${name}:${arg}`);
        onMount(() => {
            watchParent('parentCount', (/** @type {number} */ value) =>
                parentWatch.push([name, value])
            );
            return () => log.push(`destroy:${name}`);
        });
        return htmlObject({ className: `child child-${name}`, content: name });
    },
    props: {
        name: { __value: '', __type: String },
        count: { __value: 0, __type: Number },
    },
    state: { secret: { __value: 0, __type: Number } },
});

const Root = MobJs.createComponent({
    tag: 'test-structure-root',
    component: (params) => {
        c.root = params;
        const { staticProps, setRef, bindProps, getProxi } = params;
        const proxi = getProxi();
        /** @param {string} name */
        const child = (name, extra = {}) => ({
            component: Child,
            modules: staticProps({ name }),
            ...extra,
        });
        return htmlObject({
            className: 'root',
            content: [
                {
                    component: Layout,
                    content: [
                        child('left', {
                            slotPosition: 'left',
                            modules: [
                                staticProps({ name: 'left' }),
                                bindProps(() => ({ count: proxi.parentCount })),
                            ],
                        }),
                        child('right', { slotPosition: 'right' }),
                        {
                            tag: 'p',
                            className: 'default-content',
                            content: 'default',
                        },
                    ],
                },
                child('named', { instanceName: 'single' }),
                child('multi1', { instanceName: 'multi' }),
                child('multi2', { instanceName: 'multi' }),
                { className: 'runtime', modules: setRef('runtime') },
                {
                    className: 'removable',
                    modules: setRef('removable'),
                    content: [child('r1'), child('r2')],
                },
            ],
        });
    },
    state: { parentCount: { __value: 0, __type: Number } },
});

await mountApp({
    components: [Root],
    layout: () => htmlObject({ component: Root }),
});

await test('slot con nome: componente spostato nel slot indicato da slotPosition', () => {
    ok($('.layout .col-left > .child-left'), 'left');
    ok($('.layout .col-right > .child-right'), 'right');
});

await test('slot senza nome: riceve il resto del contenuto', () => {
    ok($('.layout .col-default > .default-content'), 'default');
});

await test('nessun mobjs-slot resta nel DOM (anche quelli non usati)', () => {
    eq(document.querySelectorAll('mobjs-slot').length, 0);
    eq($('.col-unused').children.length, 0);
});

await test('instanceName: getIdByInstanceName e getComponentNameById', () => {
    const id = MobJs.getIdByInstanceName('single');
    eq(id, c.named.id);
    eq(MobJs.getComponentNameById(id), 'test-structure-child');
});

await test('getStateByName, setStateByName, updateStateByName', async () => {
    eq(MobJs.getStateByName('single').count, 0);
    MobJs.setStateByName('single')('count', 5);
    eq(c.named.getState().count, 5);
    MobJs.updateStateByName('single')(
        'count',
        (/** @type {number} */ value) => value + 1
    );
    eq(c.named.getState().count, 6);
});

await test('setStateByName/updateStateByName su stato non esportato (state, non props): warning, valore invariato', async () => {
    const { warn } = await captureConsole(() => {
        MobJs.setStateByName('single')('secret', 1);
        MobJs.updateStateByName('single')('secret', () => 2);
    });
    eq(c.named.getState().secret, 0);
    eq(warn.length, 2, warn.join());
});

await test('setStateById, getStateById, watchById', async () => {
    /** @type {any[]} */
    const calls = [];
    const unwatch = MobJs.watchById(
        c.named.id,
        'name',
        (/** @type {any} */ value) => calls.push(value)
    );
    MobJs.setStateById(c.named.id, 'name', 'renamed');
    await new Promise((resolve) => setTimeout(resolve, 0));
    eq(MobJs.getStateById(c.named.id).name, 'renamed');
    eq(calls.join(), 'renamed');
    unwatch();
    MobJs.setStateById(c.named.id, 'name', 'named');
});

await test('useMethodByName: metodi del primo componente con quel nome', () => {
    eq(MobJs.useMethodByName('single')?.hello('x'), 'named:x');
    eq(MobJs.useMethodByName('multi')?.hello('x'), 'multi1:x');
});

await test('useMethodArrayByName: metodi di tutti i componenti con quel nome, in ordine', () => {
    eq(
        MobJs.useMethodArrayByName('multi')
            .map((/** @type {any} */ methods) => methods.hello('y'))
            .join(),
        'multi1:y,multi2:y'
    );
});

await test('addMethod con nome già usato: warning, resta il primo', async () => {
    const { warn } = await captureConsole(() =>
        c.named.addMethod('hello', () => 'other')
    );
    ok(warn.length > 0, 'warning');
    eq(MobJs.useMethodByName('single')?.hello('z'), 'named:z');
});

/** Figli dichiarati da Root fuori dagli slot. */
const DIRECT = ['named', 'multi1', 'multi2', 'r1', 'r2'];

await test('getChildren(tag): id dei figli diretti con quel componente', () => {
    const ids = c.root.getChildren('test-structure-child');
    for (const name of DIRECT) ok(ids.includes(c[name].id), name);
    eq(
        MobJs.getChildrenIdByName({
            id: c.root.id,
            componentName: 'test-structure-child',
        }).join(),
        ids.join()
    );
});

await test('getParentId / getParentIdById: id del componente padre', () => {
    eq(c.named.getParentId(), c.root.id);
    eq(MobJs.getParentIdById(c.r1.id), c.root.id);
});

await test('bindProps dal padre dichiarante verso un figlio messo in uno slot', async () => {
    c.root.setState('parentCount', 3);
    await settle();
    eq(c.left.getState().count, 3);
});

await test('watchParent: il figlio osserva lo stato del padre', async () => {
    parentWatch.length = 0;
    c.root.setState('parentCount', 1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const name of DIRECT)
        ok(
            parentWatch.some(([n, v]) => n === name && v === 1),
            name
        );
});

/**
 * Slot (INCOERENZA 15, chiusa come voluta): getParentId/getChildren/watchParent/getTree seguono il DOM, quindi il padre
 * di un figlio messo in uno slot è il componente che contiene lo slot; bindProps segue chi dichiara il figlio (test
 * sopra). La mappa `child` del contenitore serve a removeAndDestroyById (ultimo test).
 */

/** @param {any[]} nodes @param {string} id @returns {any} */
const findNode = (nodes, id) => {
    for (const node of nodes) {
        if (node.id === id) return node;
        const found = findNode(node.children, id);
        if (found) return found;
    }
};

await test('slot: il padre del figlio è il componente che contiene lo slot, figlio a sua volta del dichiarante', () => {
    const layoutId = c.left.getParentId();
    eq(MobJs.getComponentNameById(layoutId), 'test-slot-layout');
    eq(c.right.getParentId(), layoutId);
    eq(MobJs.getParentIdById(layoutId), c.root.id);
});

await test('slot: getChildren/getTree: i figli negli slot stanno sotto il contenitore, non sotto il dichiarante', () => {
    const ids = c.root.getChildren('test-structure-child');
    ok(!ids.includes(c.left.id) && !ids.includes(c.right.id), 'non sotto root');
    const layout = findNode(MobJs.getTree(), c.left.getParentId());
    const childIds = layout.children.map((/** @type {any} */ n) => n.id);
    ok(
        childIds.includes(c.left.id) && childIds.includes(c.right.id),
        'sotto layout'
    );
});

await test('slot: watchParent osserva il contenitore (qui senza la prop: nessun callback)', async () => {
    parentWatch.length = 0;
    c.root.setState('parentCount', 2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    ok(
        !parentWatch.some(([n]) => n === 'left' || n === 'right'),
        JSON.stringify(parentWatch)
    );
});

await test('getTree: albero dei componenti con id, nome, instanceName, figli', () => {
    const rootNode = findNode(MobJs.getTree(), c.root.id);
    ok(rootNode, 'root nel tree');
    eq(rootNode.componentName, 'test-structure-root');
    const single = rootNode.children.find(
        (/** @type {any} */ n) => n.id === c.named.id
    );
    eq(single?.instanceName, 'single');
    ok(
        rootNode.children.some(
            (/** @type {any} */ n) => n.componentName === 'test-slot-layout'
        ),
        'layout'
    );
});

await test('renderComponent: componente a runtime, con clean e posizione', async () => {
    const { runtime } = c.root.getRef();
    await c.root.renderComponent({
        attachTo: runtime,
        component: htmlObject({
            component: Child,
            modules: c.root.staticProps({ name: 'rt1' }),
        }),
    });
    await settle();
    eq(
        $$('.runtime .child')
            .map((el) => el.textContent)
            .join(),
        'rt1'
    );
    ok(c.rt1, 'componente inizializzato');

    await c.root.renderComponent({
        attachTo: runtime,
        component: htmlObject({
            component: Child,
            modules: c.root.staticProps({ name: 'rt2' }),
        }),
        position: 'beforeend',
        clean: false,
    });
    await settle();
    eq(
        $$('.runtime .child')
            .map((el) => el.textContent)
            .join(),
        'rt1,rt2'
    );

    log.length = 0;
    await c.root.renderComponent({
        attachTo: runtime,
        component: htmlObject({
            component: Child,
            modules: c.root.staticProps({ name: 'rt3' }),
        }),
    });
    await settle();
    eq(
        $$('.runtime .child')
            .map((el) => el.textContent)
            .join(),
        'rt3'
    );
    ok(log.includes('destroy:rt1') && log.includes('destroy:rt2'), log.join());
});

await test('removeDOM: svuota il nodo e distrugge i componenti al suo interno; il nodo resta', async () => {
    log.length = 0;
    const { removable } = c.root.getRef();
    c.root.removeDOM(removable);
    await settle();
    ok(removable.isConnected, 'il nodo resta nel DOM');
    eq(removable.children.length, 0);
    ok(log.includes('destroy:r1') && log.includes('destroy:r2'), log.join());
    eq(MobJs.getStateById(c.r1.id), undefined, 'r1 rimosso dalla mappa');
});

await test('removeAndDestroyById: rimuove nodo e componente', async () => {
    log.length = 0;
    MobJs.removeAndDestroyById({ id: c.multi2.id });
    await settle();
    eq($('.child-multi2'), null);
    ok(log.includes('destroy:multi2'), log.join());
    eq(
        MobJs.useMethodArrayByName('multi').length,
        1,
        'non più trovato per nome'
    );
});

await test('slot: distruggere il solo contenitore distrugge i figli negli slot, senza residui', async () => {
    log.length = 0;
    const layoutId = c.left.getParentId();
    const before = MobJsInternal.componentMap.size;
    MobJs.removeAndDestroyById({ id: layoutId });
    await settle();
    eq($('.layout'), null);
    ok(
        log.includes('destroy:left') && log.includes('destroy:right'),
        log.join()
    );
    eq(MobJs.getStateById(c.left.id), undefined, 'left rimosso dalla mappa');
    eq(before - MobJsInternal.componentMap.size, 3, 'layout + left + right');
    // Il bindProps del dichiarante verso left non deve più scattare.
    const { warn, error } = await captureConsole(async () => {
        c.root.setState('parentCount', 9);
        await settle();
    });
    eq(warn.length + error.length, 0, [...warn, ...error].join());
});

done();
