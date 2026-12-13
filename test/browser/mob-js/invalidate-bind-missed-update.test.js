/**
 * Moduli bind nel contenuto ricostruito da un invalidate quando un'altra prop cambia prima che il parse finisca. Gira
 * NEL BROWSER.
 *
 * INCOERENZA 68 (test/docs/INCOERENZE.md): la correzione sta nei moduli bind, quindi vale per qualunque contenuto
 * creato durante un parse, non solo per le righe di un repeat. Qui il contenuto è quello di un invalidate su `mode`;
 * il `setState('label')` parte dal render dell'invalidate, dopo aver costruito il contenuto (i watcher non esistono
 * ancora): in modo sincrono, con un microtask o con un task. `bindEffect` è incluso come controllo (era già corretto).
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, settle } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

/** @type {Record<string, any>} */
let p = {};

/** @type {{ label: string; schedule: (fn: () => void) => void } | null} */
let pending = null;

/** Label atteso dopo il passo, letto da `bindEffect`. */
let expected = 'l1';

const Item = MobJs.createComponent({
    tag: 'test-inv-bind-missed-item',
    component: ({ bindText }) =>
        htmlObject({
            tag: 'span',
            className: 'prop',
            content: bindText`${'label'}`,
        }),
    props: { label: { __value: '', __type: String } },
});

const Host = MobJs.createComponent({
    tag: 'test-inv-bind-missed-host',
    component: (params) => {
        p = params;
        const {
            invalidate,
            bindText,
            bindObject,
            bindProps,
            bindEffect,
            getProxi,
            setState,
        } = params;
        const proxi = getProxi();

        return htmlObject({
            className: 'host',
            content: invalidate({
                observe: ['mode'],
                render: () => {
                    const content = htmlObject({
                        className: 'block',
                        content: [
                            {
                                tag: 'span',
                                className: 'text',
                                content: bindText`${'label'}`,
                            },
                            {
                                tag: 'span',
                                className: 'object',
                                content: bindObject`${() => proxi.label}`,
                            },
                            {
                                tag: 'span',
                                className: 'effect',
                                modules: bindEffect({
                                    toggleClass: {
                                        on: () => proxi.label === expected,
                                    },
                                }),
                            },
                            {
                                component: Item,
                                modules: bindProps(() => ({
                                    label: proxi.label,
                                })),
                            },
                        ],
                    });

                    // Contenuto già costruito, watcher non ancora creati.
                    if (pending) {
                        const { label, schedule } = pending;
                        pending = null;
                        schedule(() => setState('label', label));
                    }

                    return content;
                },
            }),
        });
    },
    state: {
        mode: { __value: 'm1', __type: String },
        label: { __value: 'l1', __type: String },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

/** @type {Record<string, (fn: () => void) => void>} */
const SCHEDULES = {
    'nel render': (fn) => fn(),
    microtask: (fn) => queueMicrotask(fn),
    task: (fn) => setTimeout(fn, 0),
};

/** @param {string} selector */
const text = (selector) =>
    document.querySelector(`.block ${selector}`)?.textContent;

let count = 2;
for (const [name, schedule] of Object.entries(SCHEDULES)) {
    await test(`${name}: label cambiato durante il parse dell'invalidate`, async () => {
        const label = `l${count}`;
        expected = label;
        pending = { label, schedule };
        p.setState('mode', `m${count++}`);
        await settle();
        await new Promise((resolve) => setTimeout(resolve, 20));
        await settle();
        await assertModulesConsistent();

        const problems = [
            ['bindText', text('.text'), label],
            ['bindObject', text('.object'), label],
            ['bindProps', text('.prop'), label],
            [
                'bindEffect',
                String(
                    document
                        .querySelector('.block .effect')
                        ?.classList.contains('on')
                ),
                'true',
            ],
        ].flatMap(([module, actual, wanted]) =>
            actual === wanted ? [] : [`${module}: ${actual} ≠ ${wanted}`]
        );
        if (pending) problems.push("render dell'invalidate non eseguito");
        if (p.getState().label !== label)
            problems.push(`store: ${p.getState().label} ≠ ${label}`);
        if (problems.length > 0) throw new Error(problems.join('\n'));
    });
}

done();
