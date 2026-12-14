/**
 * Parse: un componente che non produce un elemento viene saltato, il parse continua. Gira NEL BROWSER.
 *
 * `parseComponentsWhile` faceva `return` se `convertToRealElement` non restituiva un nodo, saltando la fase finale
 * (§3.3) per tutti i componenti già creati e lasciando segnaposto i successivi (ARCHITETTURA §14 O8):
 *
 * - INCOERENZA 72: funzione-componente che restituisce `''` o solo testo. Ora warning e componente saltato.
 * - INCOERENZA 73: segnaposto uscito dal DOM durante l'await di una funzione-componente async (rimosso dal codice
 *   utente, o componente distrutto da un modulo esterno). Ora si salta solo quel componente; i componenti distrutti
 *   durante il parse non ricevono onMount né moduli, e non lasciano callback o host nelle mappe di passaggio.
 * - INCOERENZA 74: `repeat()`/`invalidate()` chiamati dopo l'await da un componente già distrutto: `TypeError` sullo
 *   store distrutto (il parse si fermava, code bloccate) e moduli registrati per un id morto. Ora non registrano nulla.
 *
 * Spec: src/js/mob/mob-js/doc/ARCHITETTURA.md §3.2–3.3, I14.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import {
    done,
    test,
    eq,
    ok,
    settle,
    captureConsole,
} from '../../infra/browser-harness.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp, navigate, settleQueues } from '../../infra/mob-js-app.js';

/**
 * @param {number} ms
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @type {Record<string, number>} */
const mounted = {};
/** @type {Record<string, number>} */
const cleaned = {};
/** @type {Record<string, any>} */
const params = {};

const resetCounters = () => {
    for (const key of Object.keys(mounted)) delete mounted[key];
    for (const key of Object.keys(cleaned)) delete cleaned[key];
};

/**
 * @param {string} tag
 * @param {(arg: Record<string, any>) => void} onMount
 */
const trackMount = (tag, onMount) =>
    onMount(() => {
        mounted[tag] = (mounted[tag] ?? 0) + 1;
        return () => {
            cleaned[tag] = (cleaned[tag] ?? 0) + 1;
        };
    });

/**
 * Componente sincrono con onMount e un invalidate su `n`: vivo e reattivo solo se la fase finale del parse è girata.
 *
 * @param {string} tag
 */
const createSibling = (tag) =>
    MobJs.createComponent({
        tag,
        component: (componentParams) => {
            params[tag] = componentParams;
            const { onMount, invalidate, getState } = componentParams;
            trackMount(tag, onMount);
            return htmlObject({
                className: tag,
                content: invalidate({
                    observe: ['n'],
                    render: () =>
                        htmlObject({
                            tag: 'span',
                            className: `${tag}-n`,
                            content: `${getState().n}`,
                        }),
                }),
            });
        },
        state: { n: { __value: 0, __type: Number } },
    });

const Before = createSibling('test-skip-before');
const After = createSibling('test-skip-after');

const EmptyString = MobJs.createComponent({
    tag: 'test-skip-empty',
    component: () => '',
});

const TextOnly = MobJs.createComponent({
    tag: 'test-skip-text',
    component: () => 'solo testo',
});

const RemovedWhileAwaiting = MobJs.createComponent({
    tag: 'test-skip-removed',
    component: async () => {
        setTimeout(
            () => document.querySelector('test-skip-removed')?.remove(),
            5
        );
        await wait(30);
        return htmlObject({ className: 'test-skip-removed' });
    },
});

const FastItem = MobJs.createComponent({
    tag: 'test-skip-fast-item',
    component: ({ onMount }) => {
        trackMount('fast', onMount);
        return htmlObject({ className: 'test-skip-fast-item' });
    },
});

/**
 * Item async con un invalidate e un repeat propri: se distrutto prima della fine del parse i loro host restano nelle
 * mappe di passaggio, a meno che il destroy non li tolga.
 */
const SlowItem = MobJs.createComponent({
    tag: 'test-skip-slow-item',
    component: async ({ onMount, invalidate, repeat, getState }) => {
        trackMount('slow', onMount);
        await wait(30);
        return htmlObject({
            className: 'test-skip-slow-item',
            content: [
                {
                    content: invalidate({
                        observe: ['k'],
                        render: () =>
                            htmlObject({
                                tag: 'span',
                                content: `${getState().k}`,
                            }),
                    }),
                },
                {
                    content: repeat({
                        observe: 'list',
                        render: ({ current }) =>
                            htmlObject({
                                tag: 'i',
                                content: `${current.value}`,
                            }),
                    }),
                },
            ],
        });
    },
    state: {
        k: { __value: 0, __type: Number },
        list: { __value: ['a'], __type: Array },
    },
});

/** @type {Record<string, any>} */
let outer = {};

/**
 * Invalidate esterno su `v` che contiene un repeat su `items`. Un item `slow` ha una funzione-componente async: se
 * `v` cambia durante l'await l'invalidate distrugge il repeat e i componenti creati dal suo parse.
 */
const Outer = MobJs.createComponent({
    tag: 'test-skip-outer',
    component: (componentParams) => {
        outer = componentParams;
        const { invalidate, repeat, staticProps } = componentParams;
        return htmlObject({
            content: invalidate({
                observe: ['v'],
                render: () =>
                    htmlObject({
                        content: repeat({
                            observe: 'items',
                            key: 'id',
                            render: ({ current }) =>
                                current.value.slow
                                    ? htmlObject({
                                          component: SlowItem,
                                          modules: [
                                              staticProps({
                                                  id: current.value.id,
                                              }),
                                          ],
                                      })
                                    : htmlObject({
                                          tag: 'div',
                                          content: { component: FastItem },
                                      }),
                        }),
                    }),
            }),
        });
    },
    state: {
        v: { __value: 0, __type: Number },
        items: { __value: [], __type: Array },
    },
});

/**
 * @param {any} middle
 */
const siblingsLayout = (middle) => () =>
    htmlObject({
        content: [
            { component: Before },
            { component: middle },
            { component: After },
        ],
    });

await mountApp({
    components: [
        Before,
        After,
        EmptyString,
        TextOnly,
        RemovedWhileAwaiting,
        FastItem,
        SlowItem,
        Outer,
    ],
    routes: [
        { hash: 'home', layout: () => '<div>home</div>', props: {} },
        { hash: 'empty', layout: siblingsLayout(EmptyString), props: {} },
        { hash: 'text', layout: siblingsLayout(TextOnly), props: {} },
        {
            hash: 'removed',
            layout: siblingsLayout(RemovedWhileAwaiting),
            props: {},
        },
        {
            hash: 'outer',
            layout: () => htmlObject({ component: Outer }),
            props: {},
        },
        { hash: 'pageNotFound', layout: () => '404', props: {} },
    ],
});

/**
 * Mappe di moduli per componente: a fine test devono tornare a questi valori (nessun modulo di un id morto).
 */
const baseline = {
    repeatIdsMap: MobJsInternal.repeatIdsMap.size,
    invalidateIdsMap: MobJsInternal.invalidateIdsMap.size,
};

/**
 * Le stesse di `transit-maps.test.js`: vuote a render concluso.
 */
const TRANSIT_MAPS = [
    'bindEffectMap',
    'bindEventMap',
    'bindObjectToInitializeMap',
    'bindObjectPlaceholderMap',
    'bindTextToInitializeMap',
    'bindTextPlaceholderMap',
    'bindPropsMap',
    'bindComponentTobindId',
    'staticPropsMap',
    'tempDelegateEventMap',
    'eventToAdd',
    'onMountCallbackMap',
    'slotPlaceholder',
    'userPlaceholder',
    'currentRepeaterValueMap',
    'repeatIdHostMap',
    'invalidateIdHostMap',
    'activeRepeatMap',
    'queque',
    'repeaterQueque',
    'invalidateQueque',
];

/**
 * @param {string} name
 */
const countByName = (name) =>
    [...MobJsInternal.componentMap.values()].filter(
        (item) => item.componentName === name
    ).length;

const placeholdersInDom = () =>
    [...document.querySelectorAll('#content *')]
        .filter((node) => /** @type {any} */ (node).getIsPlaceholder?.())
        .map((node) => node.tagName.toLowerCase());

/**
 * Carica la rotta, poi verifica che i fratelli siano montati e reattivi e che non resti nessun segnaposto.
 *
 * @param {string} route
 * @param {string} skippedName
 * @returns {Promise<string[]>} Warning emessi durante il caricamento.
 */
const assertSiblingsAlive = async (route, skippedName) => {
    resetCounters();
    const { warn } = await captureConsole(async () => {
        await navigate(route);
        await wait(60);
        await settleQueues();
    });

    eq(mounted['test-skip-before'], 1, 'onMount del fratello precedente');
    eq(mounted['test-skip-after'], 1, 'onMount del fratello successivo');
    eq(placeholdersInDom().join(','), '', 'segnaposto rimasti nel DOM');
    eq(countByName(skippedName), 0, `record di ${skippedName}`);

    params['test-skip-before'].setState('n', 1);
    params['test-skip-after'].setState('n', 1);
    await settleQueues();
    eq(document.querySelector('.test-skip-before-n')?.textContent, '1');
    eq(document.querySelector('.test-skip-after-n')?.textContent, '1');
    await assertModulesConsistent();
    return warn;
};

await test("72: componente che restituisce '': warning, saltato, i fratelli sono creati e montati", async () => {
    const warn = await assertSiblingsAlive('empty', 'test-skip-empty');
    eq(warn.length, 1, warn.join(' | '));
    ok(warn[0].includes('<test-skip-empty> must return an element'));
});

await test('72: componente che restituisce solo testo: warning, saltato, i fratelli sono creati e montati', async () => {
    const warn = await assertSiblingsAlive('text', 'test-skip-text');
    eq(warn.length, 1, warn.join(' | '));
    ok(warn[0].includes('<test-skip-text> must return an element'));
});

await test("73: segnaposto rimosso durante l'await: saltato senza warning, i fratelli sono creati e montati", async () => {
    const warn = await assertSiblingsAlive('removed', 'test-skip-removed');
    eq(warn.length, 0, warn.join(' | '));
});

await test("73/74: repeat di componenti async distrutto durante l'await: nessun errore, niente onMount sui distrutti", async () => {
    await navigate('outer');
    await settleQueues();
    resetCounters();

    const { warn, error } = await captureConsole(async () => {
        outer.setState('items', [
            { id: 'f1' },
            { id: 's1', slow: true },
            { id: 's2', slow: true },
        ]);
        await wait(10);
        outer.setState('v', 1);
        await wait(120);
        await settleQueues();
        await settle();
    });
    eq(warn.length + error.length, 0, [...warn, ...error].join(' | '));

    /**
     * Il parse del repeat ha creato f1 e s1 (in attesa) prima della distruzione: nessuno dei due riceve onMount. Il
     * render dell'invalidate ricrea i tre item e li monta.
     */
    eq(mounted.fast, 1, 'onMount di FastItem');
    eq(mounted.slow, 2, 'onMount di SlowItem');
    eq(countByName('test-skip-fast-item'), 1);
    eq(countByName('test-skip-slow-item'), 2);
    eq(document.querySelectorAll('.test-skip-slow-item').length, 2);
    eq(MobJsInternal.onMountCallbackMap.size, 0, 'onMountCallbackMap');
    eq(MobJsInternal.invalidateIdHostMap.size, 0, 'invalidateIdHostMap');
    eq(MobJsInternal.repeatIdHostMap.size, 0, 'repeatIdHostMap');
    await assertModulesConsistent();
});

await test('73: lasciata la rotta, ogni componente montato fa la sua cleanup e le mappe di passaggio sono vuote', async () => {
    await navigate('home');
    await settleQueues();

    eq(cleaned.fast, mounted.fast);
    eq(cleaned.slow, mounted.slow);
    eq(countByName('test-skip-fast-item'), 0);
    eq(countByName('test-skip-slow-item'), 0);
    const internal = /** @type {Record<string, any>} */ (MobJsInternal);
    const dirty = TRANSIT_MAPS.filter((name) => internal[name].size > 0).map(
        (name) => `${name}: ${internal[name].size}`
    );
    eq(dirty.join(', '), '', 'mappe di passaggio non vuote');
    eq(MobJsInternal.repeatIdsMap.size, baseline.repeatIdsMap, 'repeatIdsMap');
    eq(
        MobJsInternal.invalidateIdsMap.size,
        baseline.invalidateIdsMap,
        'invalidateIdsMap'
    );
});

done();
