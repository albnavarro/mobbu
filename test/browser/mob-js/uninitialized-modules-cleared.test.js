/**
 * Moduli (repeat/invalidate) non ancora inizializzati dentro un nodo che viene svuotato. Gira NEL BROWSER.
 *
 * `clearNodeById` e `destroyNested*` distruggevano solo i moduli con `initialized: true`. Un modulo creato dal render
 * ma non ancora inizializzato (finestra tra fase A e fase B) sopravviveva allo svuotamento del nodo e veniva
 * inizializzato dopo, su un contenitore svuotato o staccato (INCOERENZE 77, 78). Ora la distruzione prende anche i
 * moduli non inizializzati, l'inizializzazione passa dall'istanza (per id), repeat e invalidate ricontrollano
 * l'esistenza dopo il parse (I15).
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { done, test, eq } from '../../infra/browser-harness.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';

/** @type {Record<string, any>} */
let hostA = {};
/** @type {Record<string, any>} */
let hostB = {};
/** @type {Record<string, any>} */
let hostC = {};
/** @type {Record<string, any>} */
let hostD = {};
let repeatAfterUpdate = 0;
let destroyedAfterUpdate = 0;

const wait = (/** @type {number} */ ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

const Slow = MobJs.createComponent({
    tag: 'test-uninit-slow',
    component: async () => {
        await wait(60);
        return htmlObject({ className: 'slow', content: 'slow' });
    },
});

/**
 * `onMount` gira prima di `initializeModule`: l'invalidate nel nodo non è ancora inizializzato.
 */
const HostA = MobJs.createComponent({
    tag: 'test-uninit-host-a',
    component: (params) => {
        hostA = params;
        const { invalidate, getState, onMount, removeDOM } = params;

        onMount(({ element }) => {
            removeDOM(element.querySelector('.a-container'));
        });

        return htmlObject({
            content: {
                className: 'a-container',
                content: invalidate({
                    observe: ['a'],
                    afterUpdate: () => {
                        destroyedAfterUpdate += 1;
                    },
                    render: () =>
                        htmlObject({
                            tag: 'span',
                            className: 'a',
                            content: `${getState().a}`,
                        }),
                }),
            },
        });
    },
    state: { a: { __value: 0, __type: Number } },
});

/**
 * Invalidate su `o` → invalidate su `m` → [componente async, invalidate su `n`].
 */
const HostB = MobJs.createComponent({
    tag: 'test-uninit-host-b',
    component: (params) => {
        hostB = params;
        const { invalidate, getState } = params;

        return htmlObject({
            content: {
                className: 'o-container',
                content: invalidate({
                    observe: ['o'],
                    render: () =>
                        htmlObject({
                            className: 'm-container',
                            content: invalidate({
                                observe: ['m'],
                                render: () =>
                                    htmlObject({
                                        className: 'm-item',
                                        content: [
                                            { component: Slow },
                                            {
                                                className: 'n-container',
                                                content: invalidate({
                                                    observe: ['n'],
                                                    render: () =>
                                                        htmlObject({
                                                            tag: 'span',
                                                            className: 'n',
                                                            content: `${getState().n}`,
                                                        }),
                                                }),
                                            },
                                        ],
                                    }),
                            }),
                        }),
                }),
            },
        });
    },
    state: {
        o: { __value: 0, __type: Number },
        m: { __value: 0, __type: Number },
        n: { __value: 0, __type: Number },
    },
});

/**
 * Invalidate su `o` → repeat su `list` (componenti async) con un invalidate su `n` in ogni item.
 */
const HostC = MobJs.createComponent({
    tag: 'test-uninit-host-c',
    component: (params) => {
        hostC = params;
        const { invalidate, repeat, getState } = params;

        return htmlObject({
            content: {
                className: 'c-o-container',
                content: invalidate({
                    observe: ['o'],
                    render: () =>
                        htmlObject({
                            className: 'c-list',
                            content: repeat({
                                observe: 'list',
                                key: 'id',
                                afterUpdate: () => {
                                    repeatAfterUpdate += 1;
                                },
                                render: () =>
                                    htmlObject({
                                        className: 'c-item',
                                        content: [
                                            { component: Slow },
                                            {
                                                className: 'c-n-container',
                                                content: invalidate({
                                                    observe: ['n'],
                                                    render: () =>
                                                        htmlObject({
                                                            tag: 'span',
                                                            content: `${getState().n}`,
                                                        }),
                                                }),
                                            },
                                        ],
                                    }),
                            }),
                        }),
                }),
            },
        });
    },
    state: {
        o: { __value: 0, __type: Number },
        n: { __value: 0, __type: Number },
        list: { __value: [{ id: 'r1' }], __type: Array },
    },
});

/**
 * `removeDOM` in `onMount` sul contenitore di un repeat non ancora inizializzato.
 */
const HostD = MobJs.createComponent({
    tag: 'test-uninit-host-d',
    component: (params) => {
        hostD = params;
        const { repeat, onMount, removeDOM } = params;

        onMount(({ element }) => {
            removeDOM(element.querySelector('.d-container'));
        });

        return htmlObject({
            content: {
                className: 'd-container',
                content: repeat({
                    observe: 'list',
                    afterUpdate: () => {
                        destroyedAfterUpdate += 1;
                    },
                    render: ({ current }) =>
                        htmlObject({
                            tag: 'span',
                            content: `${current.value.id}`,
                        }),
                }),
            },
        });
    },
    state: { list: { __value: [{ id: 'r1' }], __type: Array } },
});

await mountApp({
    components: [HostA, HostB, HostC, HostD, Slow],
    layout: () =>
        htmlObject({
            content: [
                { component: HostA },
                { component: HostB },
                { component: HostC },
                { component: HostD },
            ],
        }),
});

/**
 * @param {string} id
 */
const instancesOf = (id) =>
    [...MobJsInternal.invalidateInstancesMap.values()].filter(
        (item) => item.scopeId === id
    );

await test('removeDOM in onMount sul contenitore di un invalidate non ancora inizializzato: il modulo è distrutto, il nodo resta vuoto', async () => {
    hostA.setState('a', 1);
    await settleQueues();

    eq(document.querySelector('.a-container')?.innerHTML, '');
    eq(instancesOf(hostA.id).length, 0, 'modulo distrutto');
});

await test('invalidate esterno ricostruito mentre il parse di quello interno attende: nessun modulo su un contenitore staccato', async () => {
    eq(instancesOf(hostB.id).length, 3, 'o, m, n iniziali');

    // Il rebuild di `m` crea un nuovo invalidate su `n` e attende il componente async.
    hostB.setState('m', 1);
    await wait(20);

    // Il rebuild di `o` svuota il contenitore durante quell'attesa.
    hostB.setState('o', 1);
    await settleQueues();
    await wait(300);
    await settleQueues();

    const instances = instancesOf(hostB.id);
    const detached = instances.filter((item) => !item.element?.isConnected);
    eq(detached.length, 0, 'moduli con il contenitore staccato');
    eq(instances.length, 3, 'o, m, n dopo il rebuild');
    await assertModulesConsistent();
});

await test('removeDOM in onMount sul contenitore di un repeat non ancora inizializzato: il modulo è distrutto, il nodo resta vuoto', async () => {
    hostD.setState('list', [{ id: 'r1' }, { id: 'r2' }]);
    await settleQueues();

    eq(document.querySelector('.d-container')?.innerHTML, '');
    eq(
        [...MobJsInternal.repeatInstancesMap.values()].filter(
            (item) => item.scopeId === hostD.id
        ).length,
        0,
        'modulo distrutto'
    );
    eq(
        destroyedAfterUpdate,
        0,
        'afterUpdate dei moduli distrutti prima di essere inizializzati'
    );
});

await test('invalidate esterno ricostruito mentre il parse del repeat interno attende: nessun modulo staccato, niente afterUpdate sul repeat distrutto', async () => {
    eq(instancesOf(hostC.id).length, 2, 'o e n della riga iniziale');

    // Il repeat aggiunge una riga: nuovo invalidate su `n`, parse in attesa del componente async.
    hostC.setState('list', [{ id: 'r1' }, { id: 'r2' }]);
    await wait(20);
    const afterUpdateBefore = repeatAfterUpdate;

    // Il rebuild di `o` distrugge il repeat durante quell'attesa e ne crea uno nuovo.
    hostC.setState('o', 1);
    await settleQueues();
    await wait(300);
    await settleQueues();

    const instances = instancesOf(hostC.id);
    eq(
        instances.filter((item) => !item.element?.isConnected).length,
        0,
        'moduli con il contenitore staccato'
    );
    eq(instances.length, 3, 'o e un n per riga');
    eq(
        repeatAfterUpdate - afterUpdateBefore,
        1,
        'afterUpdate: solo il primo del repeat nuovo'
    );
    eq(hostC.getState().list.length, 2);
    hostC.setState('list', [{ id: 'r2' }]);
    await settleQueues();
    await wait(100);
    await settleQueues();
    eq(document.querySelectorAll('.c-item').length, 1, 'repeat nuovo attivo');
    await assertModulesConsistent();
});

done();
