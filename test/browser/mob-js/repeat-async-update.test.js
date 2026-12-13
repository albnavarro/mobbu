/**
 * Repeat e invalidate annidati quando gli aggiornamenti non sono sincroni: `beforeUpdate` asincrono e stato cambiato
 * mentre un modulo appena creato aspetta ancora di attaccare il proprio watch. Gira NEL BROWSER.
 *
 * - INCOERENZA 66: invalidate dentro l'item che osserva la stessa prop del repeat. Se il repeat aspetta nel proprio
 *   `beforeUpdate`, l'invalidate si ricostruiva prima e leggeva dal proxi `current` i dati vecchi del repeat. Ora
 *   aspetta `repeaterTick()`, come i moduli bind.
 * - INCOERENZA 67: un repeat o un invalidate creato dal render di un repeat attacca il watch solo a fine parse; un
 *   cambio della prop osservata in quella finestra andava perso (riga nuova con il modo vecchio, repeat interno con la
 *   lista vecchia). Ora all'inizializzazione confronta lo stato con quello del primo render ed esegue l'aggiornamento
 *   perso.
 *
 * Trovate da `repeat-invalidate-hooks-fuzz-*.test.js`; qui i casi minimi.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, eq, settle } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {Record<string, any>} */
let p = {};

const slowBeforeUpdate = () =>
    new Promise((resolve) => setTimeout(resolve, 12));

const Host = MobJs.createComponent({
    tag: 'test-async-update-host',
    component: (params) => {
        p = params;
        const { repeat, invalidate, getState } = params;

        /** Repeat con key dentro un item: lista degli id. */
        const innerList = () => ({
            className: 'inner',
            content: repeat({
                observe: 'items',
                key: 'id',
                render: ({ current }) =>
                    htmlObject({
                        tag: 'span',
                        className: 'v',
                        content: current.value.id,
                    }),
            }),
        });

        return htmlObject({
            className: 'host',
            content: [
                // 66: repeat lento, invalidate sulla stessa prop nell'item.
                ...[true, false].map((keyed) => ({
                    className: `slow-${keyed ? 'keyed' : 'unkeyed'}`,
                    content: repeat({
                        observe: 'items',
                        ...(keyed ? { key: 'id' } : {}),
                        beforeUpdate: slowBeforeUpdate,
                        render: ({ current }) =>
                            htmlObject({
                                className: 'row',
                                content: invalidate({
                                    observe: ['items'],
                                    render: () =>
                                        htmlObject({
                                            tag: 'span',
                                            className: 'inv',
                                            content: `${current.value.id}:${current.index}`,
                                        }),
                                }),
                            }),
                    }),
                })),
                // 67: invalidate su `mode` in ogni riga.
                ...[true, false].map((keyed) => ({
                    className: `mode-${keyed ? 'keyed' : 'unkeyed'}`,
                    content: repeat({
                        observe: 'items',
                        ...(keyed ? { key: 'id' } : {}),
                        render: () =>
                            htmlObject({
                                className: 'row',
                                content: invalidate({
                                    observe: ['mode'],
                                    render: () =>
                                        htmlObject({
                                            tag: 'span',
                                            className: 'm',
                                            content: getState().mode,
                                        }),
                                }),
                            }),
                    }),
                })),
                // 67: repeat su `items` in ogni gruppo.
                {
                    className: 'groups',
                    content: repeat({
                        observe: 'groups',
                        key: 'id',
                        render: () =>
                            htmlObject({
                                className: 'group',
                                content: innerList(),
                            }),
                    }),
                },
            ],
        });
    },
    state: {
        items: { __value: [{ id: 'a' }], __type: Array },
        groups: { __value: [{ id: 'g1' }], __type: Array },
        mode: { __value: 'm1', __type: String },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

/** @param {string} selector */
const texts = (selector) =>
    [...document.querySelectorAll(selector)].map((node) => node.textContent);

/** @param {string} step */
const check = async (step) => {
    await assertModulesConsistent();
    const { items, groups, mode } = p.getState();
    const ids = items.map((/** @type {{ id: string }} */ { id }) => id);
    for (const name of ['slow-keyed', 'slow-unkeyed'])
        eq(
            texts(`.${name} .inv`).join(),
            ids.map((id, index) => `${id}:${index}`).join(),
            `${step} ${name}: invalidate nell'item`
        );
    for (const name of ['mode-keyed', 'mode-unkeyed'])
        eq(
            texts(`.${name} .m`).join(),
            ids.map(() => mode).join(),
            `${step} ${name}: modo nelle righe`
        );
    eq(
        [...document.querySelectorAll('.groups .inner')]
            .map((inner) =>
                [...inner.querySelectorAll('.v')]
                    .map((node) => node.textContent)
                    .join('')
            )
            .join('|'),
        groups.map(() => ids.join('')).join('|'),
        `${step}: repeat interno di ogni gruppo`
    );
};

const WAITS = {
    'stesso task': () => Promise.resolve(),
    'task successivo': () => new Promise((resolve) => setTimeout(resolve, 0)),
};

/** @param {string} ids */
const list = (ids) => ids.split(' ').map((id) => ({ id }));

await test('render iniziale', () => check('iniziale'));

await test('66: invalidate sulla stessa prop del repeat lento', async () => {
    for (const ids of ['a b c', 'c a b', 'c x a b', 'b', 'd e b']) {
        p.setState('items', list(ids));
        await settle();
        await check(ids);
    }
});

let modeCount = 2;
for (const [name, wait] of Object.entries(WAITS)) {
    await test(`67: righe nuove poi modo (${name})`, async () => {
        for (const ids of ['a b', 'c', 'c d e']) {
            p.setState(
                'items',
                list(`${ids}`.replaceAll(/(\w)/g, `$1${modeCount}`))
            );
            await wait();
            p.setState('mode', `m${modeCount++}`);
            await settle();
            await check(`righe nuove poi modo ${ids}`);
        }
    });

    await test(`67: gruppi nuovi poi items (${name})`, async () => {
        for (const [groups, ids] of [
            ['g1 g2', 'x y'],
            ['g3', 'z'],
            ['g3 g4 g5', 'x z'],
        ]) {
            p.setState('groups', list(groups));
            await wait();
            p.setState('items', list(ids));
            await settle();
            await check(`gruppi nuovi poi items ${groups}`);
        }
    });
}

done();
