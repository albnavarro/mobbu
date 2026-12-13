/**
 * Moduli bind in una riga nuova di repeat quando un'altra prop cambia subito dopo la lista. Gira NEL BROWSER.
 *
 * INCOERENZA 68 (test/docs/INCOERENZE.md), stessa finestra della 67: il render della riga calcola il valore iniziale
 * (`bindText`, `bindObject`) o applica i props (`bindProps`), ma i watcher nascono solo a fine parse. Un `setState`
 * in mezzo, anche nello stesso tick sincrono subito dopo quello della lista, andava perso: la riga nuova restava con
 * il valore precedente. `bindEffect` applica il valore quando crea i watcher ed era già corretto.
 *
 * Righe con key e senza key; tra `setState('items')` e `setState('mode')`: niente, un microtask, un task, un frame.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, settle } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {Record<string, any>} */
let p = {};

/** Modo atteso dopo il passo, letto da `bindEffect`. */
let expected = 'm1';

const Item = MobJs.createComponent({
    tag: 'test-bind-missed-item',
    component: ({ bindText }) =>
        htmlObject({
            tag: 'span',
            className: 'prop',
            content: bindText`${'label'}`,
        }),
    props: { label: { __value: '', __type: String } },
});

const Host = MobJs.createComponent({
    tag: 'test-bind-missed-host',
    component: (params) => {
        p = params;
        const {
            repeat,
            bindText,
            bindObject,
            bindProps,
            bindEffect,
            getProxi,
        } = params;
        const proxi = getProxi();

        const row = () =>
            htmlObject({
                className: 'row',
                content: [
                    {
                        tag: 'span',
                        className: 'text',
                        content: bindText`${'mode'}`,
                    },
                    {
                        tag: 'span',
                        className: 'object',
                        content: bindObject`${() => proxi.mode}`,
                    },
                    {
                        tag: 'span',
                        className: 'effect',
                        modules: bindEffect({
                            toggleClass: { on: () => proxi.mode === expected },
                        }),
                    },
                    {
                        component: Item,
                        modules: bindProps(() => ({ label: proxi.mode })),
                    },
                ],
            });

        return htmlObject({
            className: 'host',
            content: [true, false].map((keyed) => ({
                className: keyed ? 'keyed' : 'unkeyed',
                content: repeat({
                    observe: 'items',
                    ...(keyed ? { key: 'id' } : {}),
                    render: row,
                }),
            })),
        });
    },
    state: {
        items: { __value: [{ id: 'a' }], __type: Array },
        mode: { __value: 'm1', __type: String },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

const WAITS = {
    'stesso tick': () => undefined,
    microtask: () => Promise.resolve(),
    task: () => new Promise((resolve) => setTimeout(resolve, 0)),
    frame: () => new Promise((resolve) => requestAnimationFrame(resolve)),
};

/**
 * @param {string} container
 * @param {string} selector
 * @param {(node: Element) => string} read
 */
const read = (container, selector, read) =>
    [...document.querySelectorAll(`.${container} ${selector}`)]
        .map(read)
        .join();

let count = 2;
for (const [name, wait] of Object.entries(WAITS)) {
    for (const ids of ['a b', 'c', 'c d e']) {
        await test(`${name}: righe nuove ${ids}, poi modo`, async () => {
            const mode = `m${count}`;
            expected = mode;
            p.setState(
                'items',
                ids.split(' ').map((id) => ({ id: `${id}${count}` }))
            );
            count++;
            await wait();
            p.setState('mode', mode);
            await settle();
            await assertModulesConsistent();

            const rows = ids.split(' ');
            const problems = ['keyed', 'unkeyed'].flatMap((container) =>
                /** @type {[string, string, (node: Element) => string, string][]} */ ([
                    [
                        'bindText',
                        '.text',
                        (node) => node.textContent ?? '',
                        mode,
                    ],
                    [
                        'bindObject',
                        '.object',
                        (node) => node.textContent ?? '',
                        mode,
                    ],
                    [
                        'bindProps',
                        '.prop',
                        (node) => node.textContent ?? '',
                        mode,
                    ],
                    [
                        'bindEffect',
                        '.effect',
                        (node) => String(node.classList.contains('on')),
                        'true',
                    ],
                ]).flatMap(([module, selector, reader, value]) => {
                    const actual = read(container, selector, reader);
                    const wanted = rows.map(() => value).join();
                    return actual === wanted
                        ? []
                        : [`${container} ${module}: ${actual} ≠ ${wanted}`];
                })
            );
            if (problems.length > 0) throw new Error(problems.join('\n'));
        });
    }
}

done();
