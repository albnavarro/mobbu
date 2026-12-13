/**
 * Rimozione di un item di repeat che contiene un componente proprio e moduli annidati (repeat o invalidate) con
 * componenti. Gira NEL BROWSER.
 *
 * INCOERENZA 65 (test/docs/INCOERENZE.md), trovata da `repeat-invalidate-fuzz-*.test.js`: con un componente nell'item
 * il repeat traccia l'item per componenti e alla rimozione distruggeva solo quelli (`removeAndDestroyById`). I
 * componenti di un repeat o invalidate annidato non sono figli dei componenti dell'item: restavano in `componentMap`
 * con l'elemento staccato dal DOM (con `clean: true` anche un figlio in più nel contenitore). Senza componenti nell'item
 * (percorso nativo) erano già distrutti da `destroyComponentInsideNodeById`.
 *
 * Varianti: repeat esterno con key, senza key, con `clean`; nell'item un repeat di componenti o un invalidate con un
 * componente, più un componente proprio. Ogni passo: coerenza dello stato interno, testo atteso, nessun componente
 * con l'elemento staccato.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, eq, settle } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {Record<string, any>} */
let p = {};

const Item = MobJs.createComponent({
    tag: 'test-nested-destroy-item',
    component: ({ bindText }) =>
        htmlObject({ className: 'item', content: bindText`${'label'}` }),
    props: { label: { __value: '', __type: String } },
});

const Own = MobJs.createComponent({
    tag: 'test-nested-destroy-own',
    component: () => htmlObject({ className: 'own', content: 'own' }),
});

const VARIANTS = [
    { name: 'keyed', options: { key: 'id' } },
    { name: 'unkeyed', options: {} },
    { name: 'clean', options: { key: 'id', clean: true } },
];

const Host = MobJs.createComponent({
    tag: 'test-nested-destroy-host',
    component: (params) => {
        p = params;
        const { repeat, invalidate, bindProps, getProxi } = params;
        const proxi = getProxi();

        const nestedRepeat = () => ({
            className: 'nested-repeat',
            content: repeat({
                observe: 'items',
                render: ({ current }) =>
                    htmlObject({
                        component: Item,
                        modules: bindProps(() => ({
                            label: current.value,
                        })),
                    }),
            }),
        });

        const nestedInvalidate = () => ({
            className: 'nested-invalidate',
            content: invalidate({
                observe: ['mode'],
                render: () =>
                    htmlObject({
                        component: Item,
                        modules: bindProps(() => ({ label: proxi.mode })),
                    }),
            }),
        });

        return htmlObject({
            className: 'host',
            content: VARIANTS.flatMap(({ name, options }) =>
                [
                    ['repeat', nestedRepeat],
                    ['invalidate', nestedInvalidate],
                ].map(([kind, nested]) => ({
                    className: `${name}-${kind}`,
                    content: repeat({
                        observe: 'groups',
                        ...options,
                        render: ({ current }) =>
                            htmlObject({
                                className: 'group',
                                attributes: { 'data-group': current.value.id },
                                content: [
                                    /** @type {() => any} */ (nested)(),
                                    { component: Own },
                                ],
                            }),
                    }),
                }))
            ),
        });
    },
    state: {
        groups: {
            __value: [{ id: 'g1' }, { id: 'g2' }, { id: 'g3' }],
            __type: Array,
        },
        items: { __value: ['x', 'y'], __type: Array },
        mode: { __value: 'm1', __type: String },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

/**
 * Stato atteso in ogni contenitore: un gruppo per voce, ognuno con il componente proprio e i figli del modulo annidato.
 *
 * @param {string} step
 */
const check = async (step) => {
    await assertModulesConsistent();
    const { groups, items, mode } = p.getState();
    const expectedIds = groups.map((/** @type {any} */ { id }) => id).join();
    for (const { name } of VARIANTS) {
        for (const kind of ['repeat', 'invalidate']) {
            const nodes = [
                ...document.querySelectorAll(`.${name}-${kind} > .group`),
            ];
            // Senza key i nodi restano per posizione e `data-group` è quello della creazione: si confronta il numero.
            eq(
                name === 'unkeyed'
                    ? String(nodes.length)
                    : nodes
                          .map((node) => node.getAttribute('data-group'))
                          .join(),
                name === 'unkeyed' ? String(groups.length) : expectedIds,
                `${step} ${name}-${kind}: gruppi`
            );
            const expected = kind === 'repeat' ? items.join() : mode;
            for (const node of nodes)
                eq(
                    [...node.querySelectorAll('.item')]
                        .map((item) => item.textContent)
                        .join(),
                    expected,
                    `${step} ${name}-${kind} ${node.getAttribute('data-group')}: figli del modulo annidato`
                );
        }
    }
};

/**
 * @param {string} step
 * @param {Record<string, any>} state
 */
const set = async (step, state) => {
    for (const [prop, value] of Object.entries(state)) p.setState(prop, value);
    await settle();
    await check(step);
};

await test('render iniziale', () => check('iniziale'));

await test('rimozione in mezzo', () =>
    set('rimozione in mezzo', { groups: [{ id: 'g1' }, { id: 'g3' }] }));

await test('rimozione in coda', () =>
    set('rimozione in coda', { groups: [{ id: 'g1' }] }));

await test('sostituzione completa', () =>
    set('sostituzione', { groups: [{ id: 'g4' }, { id: 'g5' }] }));

await test('moduli annidati aggiornati, poi rimozione', async () => {
    await set('annidati aggiornati', { items: ['x', 'y', 'z'], mode: 'm2' });
    await set('rimozione dopo aggiornamento', { groups: [{ id: 'g5' }] });
});

await test('svuota e ripopola', async () => {
    await set('svuota', { groups: [] });
    await set('ripopola', { groups: [{ id: 'g6' }, { id: 'g7' }] });
});

done();
