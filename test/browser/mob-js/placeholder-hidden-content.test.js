/**
 * Un segnaposto non mostra il suo contenuto light. Gira NEL BROWSER.
 *
 * Lo shadow root dei componenti ha un `<slot>`: anche un segnaposto mostrava il suo contenuto light, destinato allo slot
 * del componente reale. Durante un await del parse (funzione-componente async) restava visibile un frame non
 * stilizzato: grezzo nella posizione finale, o dentro lo slot con nome del padre (INCOERENZA 76). Il ramo
 * `visibility: hidden` del costruttore, pensato per gli slot con nome, non scattava mai (ARCHITETTURA §14 O10).
 *
 * Ora il `<slot>` interno è nascosto finché l'elemento è segnaposto e torna visibile quando l'elemento diventa il
 * componente reale. L'host non cambia: lo `style` utente passa al componente reale come prima.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, eq, ok } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';

/**
 * @param {number} ms
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Visibilità del contenuto light dei segnaposto, letta durante l'await di `SlowChild`.
 *
 * @type {Record<string, boolean | undefined>}
 */
const duringAwait = {};

const SlowChild = MobJs.createComponent({
    tag: 'test-ph-slow-child',
    component: async () => {
        duringAwait.slotted = document
            .querySelector('.light-slotted')
            ?.checkVisibility();
        await wait(30);
        return htmlObject({
            className: 'slow-child',
            content: [{ tag: 'b', content: 'figlio' }, { tag: 'mobjs-slot' }],
        });
    },
});

/**
 * Primo componente del parse: durante il suo await tutti gli altri sono ancora segnaposto.
 */
const SlowFirst = MobJs.createComponent({
    tag: 'test-ph-slow-first',
    component: async () => {
        duringAwait.unslotted = document
            .querySelector('.light-unslotted')
            ?.checkVisibility();
        await wait(30);
        return htmlObject({ className: 'slow-first' });
    },
});

const Box = MobJs.createComponent({
    tag: 'test-ph-box',
    component: () =>
        htmlObject({
            className: 'box',
            content: { tag: 'mobjs-slot' },
        }),
});

const Parent = MobJs.createComponent({
    tag: 'test-ph-parent',
    component: () =>
        htmlObject({
            className: 'parent',
            content: [
                { tag: 'p', content: 'padre' },
                { tag: 'mobjs-slot', attributes: { name: 'main' } },
            ],
        }),
});

/**
 * Componente la cui radice è il tag di un altro componente (`shouldTagBeComponent`): l'elemento restituito diventa il
 * componente reale e deve mostrare il suo contenuto.
 */
const Shell = MobJs.createComponent({
    tag: 'test-ph-shell',
    component: () => htmlObject({ className: 'shell' }),
});

const ShellRoot = MobJs.createComponent({
    tag: 'test-ph-shell-root',
    component: () =>
        htmlObject({
            tag: 'test-ph-shell',
            content: {
                tag: 'span',
                className: 'shell-content',
                content: 'radice custom',
            },
        }),
});

await mountApp({
    components: [SlowFirst, SlowChild, Box, Parent, Shell, ShellRoot],
    layout: () =>
        htmlObject({
            content: [
                { component: SlowFirst },
                {
                    component: Parent,
                    content: {
                        component: SlowChild,
                        attributes: { slot: 'main', style: 'color: red' },
                        content: {
                            tag: 'span',
                            className: 'light-slotted',
                            content: 'contenuto del figlio con slot',
                        },
                    },
                },
                {
                    component: Box,
                    content: {
                        tag: 'span',
                        className: 'light-unslotted',
                        content: 'contenuto del box',
                    },
                },
                { component: ShellRoot },
            ],
        }),
});
await settleQueues();

await test("durante l'await del parse il contenuto dei segnaposto non è visibile", () => {
    eq(duringAwait.slotted, false, 'segnaposto con slot con nome');
    eq(duringAwait.unslotted, false, 'segnaposto senza slot');
});

await test('a parse concluso il contenuto è visibile nello slot dei componenti reali', () => {
    const slotted = /** @type {HTMLElement} */ (
        document.querySelector('.light-slotted')
    );
    ok(slotted.closest('.slow-child'), 'nello slot del figlio');
    ok(slotted.closest('.parent'), 'nello slot con nome del padre');
    eq(slotted.checkVisibility(), true);

    const unslotted = /** @type {HTMLElement} */ (
        document.querySelector('.light-unslotted')
    );
    ok(unslotted.closest('.box'));
    eq(unslotted.checkVisibility(), true);
});

await test("lo style dell'utente passa al componente reale, che resta visibile", () => {
    const child = /** @type {HTMLElement} */ (
        document.querySelector('.slow-child')
    );
    eq(child.style.color, 'red');
    eq(getComputedStyle(child).visibility, 'visible');
    eq(child.checkVisibility(), true);
});

await test('componente con radice custom: il suo contenuto è visibile', () => {
    const content = /** @type {HTMLElement} */ (
        document.querySelector('.shell-content')
    );
    ok(content, 'contenuto della radice custom nel DOM');
    eq(content.checkVisibility(), true);
});

done();
