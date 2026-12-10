/**
 * Eventi: bindEvents (nodi componente) e delegateEvents (qualsiasi nodo, delegati al root). Un evento per tick,
 * suffisso `:force`, target/currentTarget, errori nel callback, preventDefault. Gira NEL BROWSER.
 *
 * Spec: docs/data/mob-js/{bind-events,delegate-events}.json, docs/snippets/mob-js/{bind-events,delegate-events}*.js;
 * src/js/todo/test-concept/MOB-JS.md §4 (un evento per tick), §7 "Binding".
 */
import { MobJs, htmlObject } from '@mobJs';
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

/** @type {string[]} */
const log = [];

/** @type {Record<string, Event>} */
const events = {};

/** Se true il callback di `.throws` lancia. */
let shouldThrow = true;

const Target = MobJs.createComponent({
    tag: 'test-event-target',
    component: () =>
        htmlObject({
            className: 'bind-target',
            content: { tag: 'span', className: 'bind-inner' },
        }),
});

const Events = MobJs.createComponent({
    tag: 'test-events',
    component: ({ bindEvents, delegateEvents, setRef, getRef, onMount }) => {
        onMount(() => {
            const { nativeCheck } = getRef();
            const prevent = (/** @type {Event} */ event) =>
                event.preventDefault();
            nativeCheck.addEventListener('click', prevent);
            return () => nativeCheck.removeEventListener('click', prevent);
        });

        return htmlObject({
            className: 'events',
            content: [
                {
                    component: Target,
                    modules: bindEvents({
                        click: (/** @type {MouseEvent} */ event) => {
                            log.push('bind:click');
                            events.bind = event;
                        },
                    }),
                },
                {
                    tag: 'button',
                    className: 'delegate',
                    modules: delegateEvents({
                        click: (/** @type {MouseEvent} */ event) => {
                            log.push('delegate:click');
                            events.delegate = event;
                        },
                    }),
                    content: {
                        tag: 'span',
                        className: 'delegate-inner',
                        content: 'go',
                    },
                },
                {
                    tag: 'button',
                    className: 'forced',
                    modules: delegateEvents({
                        'click:force': () => log.push('forced:click'),
                    }),
                },
                {
                    tag: 'button',
                    className: 'forced-upper',
                    modules: delegateEvents({
                        'click:FORCE': () => log.push('forced-upper:click'),
                    }),
                },
                {
                    tag: 'button',
                    className: 'throws',
                    modules: delegateEvents({
                        click: () => {
                            if (shouldThrow) throw new Error('callback error');
                            log.push('throws:click');
                        },
                    }),
                },
                {
                    tag: 'input',
                    className: 'check-delegate',
                    attributes: { type: 'checkbox' },
                    modules: delegateEvents({
                        click: (/** @type {MouseEvent} */ event) =>
                            event.preventDefault(),
                    }),
                },
                {
                    tag: 'input',
                    className: 'check-native',
                    attributes: { type: 'checkbox' },
                    modules: setRef('nativeCheck'),
                },
                {
                    component: Target,
                    className: 'check-bind-host',
                    modules: bindEvents({
                        click: (/** @type {MouseEvent} */ event) =>
                            event.preventDefault(),
                    }),
                },
            ],
        });
    },
});

await mountApp({
    components: [Events],
    layout: () => htmlObject({ component: Events }),
});

/** Click e attesa della fine del tick (i callback girano dopo `await tick()`). */
/** @param {string} selector */
const click = async (selector) => {
    $(selector).click();
    await settle();
};

await test('bindEvents su nodo componente: callback con l’evento nativo', async () => {
    log.length = 0;
    await click('.bind-target');
    eq(log.join(), 'bind:click');
    ok(events.bind instanceof MouseEvent, 'MouseEvent');
});

await test('bindEvents: click su un nodo interno risale al root del componente', async () => {
    log.length = 0;
    await click('.bind-inner');
    eq(log.join(), 'bind:click');
});

await test('delegateEvents: target = nodo cliccato, currentTarget = nodo con il modulo', async () => {
    log.length = 0;
    await click('.delegate-inner');
    eq(log.join(), 'delegate:click');
    eq(events.delegate.target, $('.delegate-inner'));
    eq(events.delegate.currentTarget, $('.delegate'));
});

await test('delegateEvents: un evento per tick (due click sincroni = uno)', async () => {
    log.length = 0;
    $('.delegate').click();
    $('.delegate').click();
    await settle();
    eq(log.join(), 'delegate:click');
});

await test('un evento per tick anche tra bindEvents e delegateEvents (blocco condiviso)', async () => {
    log.length = 0;
    $('.bind-target').click();
    $('.delegate').click();
    await settle();
    eq(log.join(), 'bind:click');
});

await test('delegateEvents con :force: eseguito anche nello stesso tick (minuscolo e maiuscolo)', async () => {
    log.length = 0;
    $('.delegate').click();
    $('.forced').click();
    $('.forced-upper').click();
    await settle();
    eq(log.join(), 'delegate:click,forced:click,forced-upper:click');
});

await test('delegateEvents: errore nel callback → warning, gli eventi successivi funzionano', async () => {
    log.length = 0;
    const { warn } = await captureConsole(() => click('.throws'));
    ok(
        warn.some((text) => text.includes('callback error')),
        warn.join('\n')
    );
    shouldThrow = false;
    await click('.throws');
    await click('.delegate');
    eq(log.join(), 'throws:click,delegate:click');
});

// INCOERENZA 14 (src/js/todo/test-concept/INCOERENZE.md), decisa il 2026-12-10: comportamento voluto (il callback gira
// a fine tick), documentato; per preventDefault serve un listener nativo. I due test seguenti erano todo.
await test('delegateEvents: event.preventDefault() nel callback non ha effetto (evento già concluso)', async () => {
    const input = /** @type {HTMLInputElement} */ ($('.check-delegate'));
    input.checked = false;
    await click('.check-delegate');
    eq(input.checked, true);
});

await test('bindEvents: event.preventDefault() nel callback non ha effetto (evento già concluso)', async () => {
    // Il checkbox dentro il componente: il click risale al root, dove c'è il listener.
    const host = $('.check-bind-host');
    const input = document.createElement('input');
    input.type = 'checkbox';
    host.append(input);
    input.click();
    await settle();
    eq(input.checked, true);
    input.remove();
});

await test('alternativa documentata: listener nativo su un ref, preventDefault funziona', async () => {
    const input = /** @type {HTMLInputElement} */ ($('.check-native'));
    input.checked = false;
    await click('.check-native');
    eq(input.checked, false);
});

done();
