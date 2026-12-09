/**
 * Smoke test di MobJs in Chrome headless (portati dal POC). Gira NEL BROWSER.
 *
 * Spec: docs/data/mob-js/bind-text.json, delegate-events.json;
 * src/js/todo/test-concept/MOB-JS.md §3–§4.
 */
import { MobJs, htmlObject } from '@mobJs';
import { test, eq, settle, done } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

const Counter = MobJs.createComponent({
    tag: 'test-counter',
    component: ({ getSelfProxi, bindText, delegateEvents }) => {
        const proxi = getSelfProxi();
        return htmlObject({
            className: 'counter',
            content: [
                {
                    tag: 'span',
                    className: 'value',
                    content: bindText`count: ${'count'}`,
                },
                {
                    tag: 'button',
                    className: 'inc',
                    content: '+',
                    modules: delegateEvents({ click: () => proxi.count++ }),
                },
            ],
        });
    },
    state: { count: { __value: 0, __type: Number } },
});

const button = () =>
    /** @type {HTMLButtonElement} */ (document.querySelector('.inc'));
const value = () => document.querySelector('.value')?.textContent;

await mountApp({
    components: [Counter],
    layout: () => htmlObject({ component: Counter }),
});

// I test sono in sequenza: lo stato del counter passa da uno all'altro.
await test('render dello stato iniziale', () => {
    eq(value(), 'count: 0');
});

await test('click aggiorna bindText', async () => {
    button().click();
    await settle();
    button().click();
    await settle();
    eq(value(), 'count: 2');
});

await test('delegateEvents: un evento per tick (doppio click sincrono = +1)', async () => {
    button().click();
    button().click();
    await settle();
    eq(value(), 'count: 3');
});

done();
