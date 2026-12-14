/**
 * `removeDOM` e `renderComponent` con `clean` su un nodo che contiene repeat/invalidate del componente stesso. Gira NEL
 * BROWSER.
 *
 * Distruggevano solo i componenti nel nodo, poi svuotavano il DOM: i moduli dichiarati dal componente restavano vivi
 * (INCOERENZA 75). Un invalidate riscriveva nel nodo svuotato, un repeat con key credeva ancora esistenti gli item
 * distrutti e staccava il contenuto messo da `renderComponent`. Ora tutti i percorsi che svuotano un nodo passano da
 * `clearNodeById`: moduli, componenti, DOM (I8; ARCHITETTURA §11.1, §14 O9).
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { done, test, eq, ok } from '../../infra/browser-harness.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';

/** @type {Record<string, any>} */
let host = {};

const Item = MobJs.createComponent({
    tag: 'test-clear-node-item',
    component: ({ getProxi }) => {
        const proxi = getProxi();
        return htmlObject({ className: 'item', content: `${proxi.label}` });
    },
    props: { label: { __value: '', __type: String } },
});

const Other = MobJs.createComponent({
    tag: 'test-clear-node-other',
    component: () => htmlObject({ className: 'other', content: 'other' }),
});

const Host = MobJs.createComponent({
    tag: 'test-clear-node-host',
    component: (params) => {
        host = params;
        const { invalidate, repeat, getState, staticProps } = params;

        /**
         * @param {string} className
         */
        const renderA = (className) =>
            invalidate({
                observe: ['a'],
                render: () =>
                    htmlObject({
                        tag: 'span',
                        className,
                        content: `${getState().a}`,
                    }),
            });

        return htmlObject({
            content: [
                // Il nodo è il contenitore dell'invalidate.
                { className: 'own-container', content: renderA('a-own') },
                // Il contenitore dell'invalidate è dentro il nodo.
                {
                    className: 'inner-container',
                    content: {
                        className: 'inner',
                        content: renderA('a-inner'),
                    },
                },
                // Il nodo è il contenitore di un repeat con key di componenti.
                {
                    className: 'repeat-container',
                    content: repeat({
                        observe: 'list',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                component: Item,
                                modules: [
                                    staticProps({ label: current.value.id }),
                                ],
                            }),
                    }),
                },
                // Fuori dai nodi svuotati: deve continuare a funzionare.
                { className: 'untouched', content: renderA('a-untouched') },
            ],
        });
    },
    state: {
        a: { __value: 0, __type: Number },
        list: { __value: [{ id: 'r1' }, { id: 'r2' }], __type: Array },
    },
});

await mountApp({
    components: [Host, Item, Other],
    layout: () => htmlObject({ component: Host }),
});

/**
 * @param {string} selector
 * @returns {HTMLElement}
 */
const node = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

/**
 * @param {string} name
 */
const countByName = (name) =>
    [...MobJsInternal.componentMap.values()].filter(
        (item) => item.componentName === name
    ).length;

const initialInvalidate = MobJsInternal.invalidateInstancesMap.size;
const initialRepeat = MobJsInternal.repeatInstancesMap.size;

await test('removeDOM sul contenitore di un invalidate del componente: il modulo è distrutto, il nodo resta vuoto', async () => {
    host.removeDOM(node('.own-container'));
    eq(MobJsInternal.invalidateInstancesMap.size, initialInvalidate - 1);

    host.setState('a', 1);
    await settleQueues();
    eq(node('.own-container').innerHTML, '');
    eq(node('.a-untouched').textContent, '1', 'invalidate fuori dal nodo');
    await assertModulesConsistent();
});

await test("removeDOM su un nodo che contiene l'invalidate: il modulo è distrutto", async () => {
    host.removeDOM(node('.inner-container'));
    eq(MobJsInternal.invalidateInstancesMap.size, initialInvalidate - 2);

    host.setState('a', 2);
    await settleQueues();
    eq(node('.inner-container').innerHTML, '');
    eq(node('.a-untouched').textContent, '2', 'invalidate fuori dal nodo');
    await assertModulesConsistent();
});

await test('renderComponent sul contenitore di un repeat con key: repeat distrutto, il contenuto nuovo resta', async () => {
    eq(countByName('test-clear-node-item'), 2);
    await host.renderComponent({
        attachTo: node('.repeat-container'),
        component: '<test-clear-node-other></test-clear-node-other>',
    });
    await settleQueues();
    eq(MobJsInternal.repeatInstancesMap.size, initialRepeat - 1);
    eq(countByName('test-clear-node-item'), 0);

    host.setState('list', [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }]);
    await settleQueues();
    host.setState('list', [{ id: 'r3' }]);
    await settleQueues();

    eq(node('.repeat-container').querySelectorAll('.item').length, 0);
    eq(node('.repeat-container').querySelectorAll('.other').length, 1);
    const other = [...MobJsInternal.componentMap.values()].find(
        (item) => item.componentName === 'test-clear-node-other'
    );
    ok(other?.element?.isConnected, 'componente di renderComponent nel DOM');
    await assertModulesConsistent();
});

done();
