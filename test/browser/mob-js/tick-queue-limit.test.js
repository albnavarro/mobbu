/**
 * Limite delle code `tick`, `repeaterTick`, `invalidateTick` con molti moduli aggiornati insieme. Gira NEL BROWSER.
 *
 * Una lista con più di 1000 righe, ognuna con un invalidate e un repeat sulla stessa prop: un solo `setState` mette in
 * coda un aggiornamento per riga. Con il limite di 1000 delle code di repeat e invalidate scattava il warning "Likely an
 * infinite watch loop" e la coda veniva svuotata (attese risolte in anticipo). Le tre code ora condividono
 * un'implementazione e il limite di `tick` (100.000), alzato in passato per lo stesso motivo (ARCHITETTURA §14 O7).
 *
 * Spec: src/js/mob/mob-js/queque/readme.md; ARCHITETTURA.md §7.1.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import {
    done,
    test,
    eq,
    settle,
    captureConsole,
} from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

const ROWS = 1001;

/** @type {Record<string, any>} */
let p = {};

const Host = MobJs.createComponent({
    tag: 'test-tick-queue-limit',
    component: (params) => {
        p = params;
        const { repeat, invalidate, getState } = params;
        return htmlObject({
            content: repeat({
                observe: 'rows',
                key: 'id',
                render: () =>
                    htmlObject({
                        className: 'row',
                        content: [
                            {
                                content: invalidate({
                                    observe: ['mode'],
                                    render: () =>
                                        htmlObject({
                                            tag: 'span',
                                            className: 'row-mode',
                                            content: getState().mode,
                                        }),
                                }),
                            },
                            {
                                content: repeat({
                                    observe: 'tags',
                                    render: ({ current }) =>
                                        htmlObject({
                                            tag: 'i',
                                            className: 'row-tag',
                                            content: current.value,
                                        }),
                                }),
                            },
                        ],
                    }),
            }),
        });
    },
    state: {
        rows: { __value: [], __type: Array },
        mode: { __value: 'm0', __type: String },
        tags: { __value: ['x'], __type: Array },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

p.setState(
    'rows',
    Array.from({ length: ROWS }, (_, index) => ({ id: `r${index}` }))
);
await settle();

await test(`${ROWS} invalidate aggiornati insieme: nessun warning di loop, tutti aggiornati`, async () => {
    const { warn } = await captureConsole(async () => {
        p.setState('mode', 'm1');
        await settle();
    });
    eq(warn.length, 0, warn.join(' | '));
    const modes = [...document.querySelectorAll('.row-mode')].map(
        (node) => node.textContent
    );
    eq(modes.length, ROWS);
    eq(
        modes.every((mode) => mode === 'm1'),
        true
    );
});

await test(`${ROWS} repeat aggiornati insieme: nessun warning di loop, tutti aggiornati`, async () => {
    const { warn } = await captureConsole(async () => {
        p.setState('tags', ['y', 'z']);
        await settle();
    });
    eq(warn.length, 0, warn.join(' | '));
    eq(document.querySelectorAll('.row-tag').length, ROWS * 2);
});

await test('a code ferme le tre code sono vuote', async () => {
    await settle();
    eq(MobJsInternal.queque.size, 0);
    eq(MobJsInternal.repeaterQueque.size, 0);
    eq(MobJsInternal.invalidateQueque.size, 0);
});

done();
