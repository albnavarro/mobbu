/**
 * `renderComponent` nella coda di `MobJs.tick()`: un componente renderizzato a runtime, anche senza `await`, è
 * montato al termine di `tick()`, con la sua cascata (repeat del figlio, bindProps dei nipoti). Gira NEL BROWSER.
 *
 * Il parse del runtime è reso lento in modo deterministico: il componente renderizzato contiene un repeat con un
 * componente figlio async (la funzione componente attende alcuni giri di `useNextLoop`), così il parse dura più del
 * giro minimo che `tick()` attende comunque. Senza la coda il test è rosso per costruzione, non per carico.
 *
 * Spec: docs/data/mob-js/tick.json ("runtime components"), docs/data/mob-js/runtime.json; test/docs/MOB-JS.md §3.
 */
import { MobCore } from '@mobCore';
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { test, eq, frames, done } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

/** @param {number} n */
const loops = async (n) => {
    for (let i = 0; i < n; i++)
        await new Promise((resolve) =>
            MobCore.useNextLoop(() => resolve(undefined))
        );
};

/** @type {Record<string, any>} */
let host = {};

/** @type {string[]} */
const log = [];

const Slow = MobJs.createComponent({
    tag: 'test-trc-slow',
    component: async ({ getState }) => {
        await loops(5);
        return htmlObject({ className: 'slow', content: getState().label });
    },
    props: { label: { __value: '', __type: String } },
});

const Runtime = MobJs.createComponent({
    tag: 'test-trc-runtime',
    component: ({ repeat, bindProps, getProxi }) => {
        const proxi = getProxi();
        return htmlObject({
            className: 'runtime-root',
            content: repeat({
                observe: 'list',
                key: 'id',
                render: ({ current }) =>
                    htmlObject({
                        component: Slow,
                        modules: bindProps(() => ({
                            label: `${proxi.prefix}${current.value.id}`,
                        })),
                    }),
            }),
        });
    },
    state: {
        list: {
            __value: [{ id: 'a' }, { id: 'b' }],
            __type: Array,
        },
        prefix: { __value: 'p-', __type: String },
    },
});

/**
 * Componente che nel suo `onMount` attende `MobJs.tick()`: se `renderComponent` è in coda e il parse attendesse
 * `onMount`, sarebbe un blocco reciproco.
 */
const Waiter = MobJs.createComponent({
    tag: 'test-trc-waiter',
    component: ({ onMount }) => {
        onMount(() => {
            (async () => {
                await MobJs.tick();
                log.push('waiter-tick');
            })();
        });
        return htmlObject({ className: 'waiter' });
    },
});

const Host = MobJs.createComponent({
    tag: 'test-trc-host',
    component: (params) => {
        host = params;
        return htmlObject({
            className: 'host',
            content: [
                { className: 'slot-a', modules: params.setRef('a') },
                { className: 'slot-b', modules: params.setRef('b') },
            ],
        });
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

const busy = () =>
    MobJsInternal.queque.size +
    MobJsInternal.repeaterQueque.size +
    MobJsInternal.invalidateQueque.size;

/** @param {string} selector */
const texts = (selector) =>
    [...document.querySelectorAll(selector)].map((el) => el.textContent).join();

await test('renderComponent non atteso: montato con la cascata al termine di tick()', async () => {
    host.renderComponent({
        attachTo: host.getRef().a,
        component: htmlObject({ component: Runtime }),
    });
    await MobJs.tick();
    eq(document.querySelectorAll('.slot-a .runtime-root').length, 1, 'runtime');
    eq(texts('.slot-a .slow'), 'p-a,p-b', 'figli async con le props');
    eq(busy(), 0, 'code vuote');
});

await test('due renderComponent non attesi in parallelo: entrambi montati al termine di tick()', async () => {
    host.renderComponent({
        attachTo: host.getRef().a,
        component: htmlObject({ component: Runtime }),
    });
    host.renderComponent({
        attachTo: host.getRef().b,
        component: htmlObject({ component: Runtime }),
    });
    await MobJs.tick();
    eq(texts('.slot-a .slow'), 'p-a,p-b', 'slot a (clean)');
    eq(texts('.slot-b .slow'), 'p-a,p-b', 'slot b');
});

await test('renderComponent atteso: la Promise si risolve come prima, code vuote', async () => {
    await host.renderComponent({
        attachTo: host.getRef().b,
        component: htmlObject({ component: Runtime }),
        position: 'beforeend',
        clean: false,
    });
    eq(document.querySelectorAll('.slot-b .runtime-root').length, 2);
    await MobJs.tick();
    eq(texts('.slot-b .slow'), 'p-a,p-b,p-a,p-b');
    eq(busy(), 0);
});

await test('tick() atteso dentro onMount di un componente renderizzato a runtime: nessun blocco', async () => {
    log.length = 0;
    await host.renderComponent({
        attachTo: host.getRef().a,
        component: htmlObject({ component: Waiter }),
    });
    await MobJs.tick();
    await frames(2);
    eq(document.querySelectorAll('.slot-a .waiter').length, 1);
    eq(log.join(), 'waiter-tick');
});

done();
