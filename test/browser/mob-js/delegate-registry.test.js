/**
 * Registri degli eventi delegati: `eventTargetRefs` (tipo → WeakRef degli elementi), `activeHandlers` (tipo →
 * listener sulla root), `eventRegistered` (tipi con listener). Gira NEL BROWSER.
 *
 * Comportamento interno, non documentato (richiesta utente 2026-12-11). Dal codice (`modules/delegate-events`):
 *
 * - Un listener per tipo di evento sulla root, aggiunto in `applyDelegationBindEvent` alla fine di ogni parse.
 * - La potatura (`cleanDelegateEvent`) è pigra: gira solo alla fine di un parse. Un tipo senza più elementi connessi
 *   perde listener e voci nei registri; i riferimenti morti degli altri tipi vengono tolti.
 *
 * Invarianti controllate dopo ogni parse: i tre registri hanno le stesse chiavi, coincidono con i tipi usati dalla
 * pagina, ogni riferimento è vivo e connesso e il numero di riferimenti è quello degli elementi. I listener davvero
 * attaccati alla root (spia su add/removeEventListener di `#root`) coincidono con `activeHandlers`. Un evento esegue
 * la callback una volta sola (nessun listener doppio).
 *
 * Spec: test/docs/MOB-JS.md §5 (registri degli eventi delegati), §7.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { test, eq, ok, settle, done } from '../../infra/browser-harness.js';
import { mountApp, navigate } from '../../infra/mob-js-app.js';

/**
 * Spia sulla root dell'app (`MobJs.getRoot()` = `#root`, già nel DOM prima di `inizializeApp`): listener attaccati,
 * come coppie tipo → handler.
 *
 * @type {Map<string, Set<EventListenerOrEventListenerObject>>}
 */
const rootListeners = new Map();
const root = /** @type {HTMLElement} */ (document.querySelector('#root'));
const nativeAdd = root.addEventListener.bind(root);
const nativeRemove = root.removeEventListener.bind(root);
root.addEventListener = (type, listener, options) => {
    if (listener) {
        const set = rootListeners.get(type) ?? new Set();
        set.add(listener);
        rootListeners.set(type, set);
    }
    nativeAdd(type, listener, options);
};
root.removeEventListener = (type, listener, options) => {
    if (listener) {
        rootListeners.get(type)?.delete(listener);
        if (rootListeners.get(type)?.size === 0) rootListeners.delete(type);
    }
    nativeRemove(type, listener, options);
};

/**
 * Stato dei registri, con le chiavi ordinate.
 *
 * @returns {{
 *     targets: string[];
 *     handlers: string[];
 *     registered: string[];
 *     refs: Record<string, { total: number; alive: number }>;
 * }}
 */
const registry = () => {
    /** @type {Record<string, { total: number; alive: number }>} */
    const refs = {};
    for (const [key, list] of MobJsInternal.eventTargetRefs) {
        refs[key] = {
            total: list.length,
            alive: list.filter(
                (/** @type {WeakRef<Element>} */ ref) =>
                    ref.deref()?.isConnected
            ).length,
        };
    }
    return {
        targets: [...MobJsInternal.eventTargetRefs.keys()].toSorted(),
        handlers: [...MobJsInternal.activeHandlers.keys()].toSorted(),
        registered: [...MobJsInternal.eventRegistered].toSorted(),
        refs,
    };
};

/**
 * Registri coerenti dopo un parse: stesse chiavi, uguali a `events`, riferimenti tutti vivi e in numero atteso.
 *
 * @param {string} step
 * @param {Record<string, number>} expected - Tipo di evento → numero di elementi che lo usano.
 */
const assertRegistry = (step, expected) => {
    const state = registry();
    const keys = Object.keys(expected).toSorted().join();
    eq(state.targets.join(), keys, `${step}: eventTargetRefs`);
    eq(state.handlers.join(), keys, `${step}: activeHandlers`);
    eq(state.registered.join(), keys, `${step}: eventRegistered`);
    eq(MobJsInternal.eventToAdd.size, 0, `${step}: eventToAdd`);
    eq(
        [...rootListeners.keys()].toSorted().join(),
        keys,
        `${step}: listener sulla root`
    );
    for (const [key, handler] of MobJsInternal.activeHandlers) {
        eq(
            rootListeners.get(key)?.size,
            1,
            `${step}: un listener ${key} sulla root`
        );
        ok(
            rootListeners.get(key)?.has(handler),
            `${step}: listener ${key} = activeHandlers`
        );
    }
    for (const [key, count] of Object.entries(expected)) {
        eq(state.refs[key].alive, count, `${step}: ${key} riferimenti vivi`);
        eq(state.refs[key].total, count, `${step}: ${key} riferimenti totali`);
    }
};

/** @type {Record<string, number>} */
const calls = { click: 0, input: 0, change: 0, force: 0 };

/** @type {Record<string, any>} */
let page = {};

const Button = MobJs.createComponent({
    tag: 'test-delegate-button',
    component: ({ delegateEvents }) =>
        htmlObject({
            tag: 'button',
            className: 'btn',
            modules: delegateEvents({
                click: () => {
                    calls.click++;
                },
            }),
        }),
});

const Field = MobJs.createComponent({
    tag: 'test-delegate-field',
    component: ({ delegateEvents }) =>
        htmlObject({
            tag: 'input',
            className: 'field',
            modules: delegateEvents({
                input: () => {
                    calls.input++;
                },
                change: () => {
                    calls.change++;
                },
            }),
        }),
});

const Page = MobJs.createComponent({
    tag: 'test-delegate-page',
    component: (params) => {
        page = params;
        const { repeat, delegateEvents } = params;
        return htmlObject({
            className: 'page',
            content: [
                {
                    className: 'buttons',
                    content: repeat({
                        observe: 'buttons',
                        key: 'id',
                        render: () => htmlObject({ component: Button }),
                    }),
                },
                {
                    className: 'fields',
                    content: repeat({
                        observe: 'fields',
                        key: 'id',
                        render: () => htmlObject({ component: Field }),
                    }),
                },
                {
                    tag: 'span',
                    className: 'force',
                    modules: delegateEvents({
                        'click:FORCE': () => {
                            calls.force++;
                        },
                    }),
                },
            ],
        });
    },
    state: {
        buttons: {
            __value: [{ id: 'b1' }, { id: 'b2' }],
            __type: Array,
        },
        fields: { __value: [{ id: 'f1' }], __type: Array },
    },
});

await mountApp({
    components: [Page],
    routes: [
        {
            hash: 'home',
            layout: () => htmlObject({ className: 'home', content: 'home' }),
            props: {},
        },
        {
            hash: 'page',
            layout: () => htmlObject({ component: Page }),
            props: {},
        },
        { hash: 'pageNotFound', layout: () => '404', props: {} },
    ],
    options: { pageNotFound: 'pageNotFound' },
});

/**
 * @param {string} prop
 * @param {any} value
 */
const set = async (prop, value) => {
    page.setState(prop, value);
    await settle();
};

/** @param {string} selector */
const $ = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

/**
 * Evento con bubbling su `selector`, poi attesa del tick (la callback delegata gira dopo `tick()`).
 *
 * @param {string} selector
 * @param {string} type
 */
const fire = async (selector, type) => {
    $(selector).dispatchEvent(new Event(type, { bubbles: true }));
    await settle();
};

const resetCalls = () => {
    for (const key of Object.keys(calls)) calls[key] = 0;
};

await test('home senza delegateEvents: registri vuoti', () => {
    assertRegistry('home', {});
});

await test('pagina montata: un tipo per evento, :FORCE sotto lo stesso tipo, un riferimento per elemento', async () => {
    await navigate('page');
    ok($('.page'), 'pagina montata');
    // click: 2 bottoni + span :FORCE; input/change: 1 campo.
    assertRegistry('page', { click: 3, input: 1, change: 1 });
});

await test('un evento esegue la callback una volta sola', async () => {
    resetCalls();
    await fire('.btn', 'click');
    await fire('.field', 'input');
    await fire('.field', 'change');
    await fire('.force', 'click');
    eq(
        JSON.stringify(calls),
        JSON.stringify({ click: 1, input: 1, change: 1, force: 1 })
    );
});

await test('repeat che aggiunge elementi: riferimenti aggiunti, nessun listener nuovo', async () => {
    const handler = MobJsInternal.activeHandlers.get('click');
    await set('buttons', [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }]);
    assertRegistry('bottone aggiunto', { click: 4, input: 1, change: 1 });
    eq(
        MobJsInternal.activeHandlers.get('click'),
        handler,
        'stesso listener click'
    );
    await set('fields', [{ id: 'f1' }, { id: 'f2' }]);
    assertRegistry('campo aggiunto', { click: 4, input: 2, change: 2 });
});

await test('repeat che svuota un tipo: tolto alla potatura successiva, listener scollegato', async () => {
    await set('fields', []);
    eq(document.querySelectorAll('.field').length, 0, 'campi rimossi');

    // Potatura pigra: gira alla fine del parse successivo.
    await set('buttons', [{ id: 'b1' }, { id: 'b2' }]);
    assertRegistry('dopo parse', { click: 3 });

    await set('fields', [{ id: 'f3' }]);
    assertRegistry('tipo ri-registrato', { click: 3, input: 1, change: 1 });
    resetCalls();
    await fire('.field', 'input');
    eq(calls.input, 1, 'callback una volta sola dopo la ri-registrazione');
});

await test('repeat svuotato del tutto: riferimenti morti potati al parse successivo', async () => {
    await set('buttons', []);
    await set('fields', [{ id: 'f4' }]);
    // Resta lo span :FORCE.
    assertRegistry('bottoni rimossi', { click: 1, input: 1, change: 1 });
});

await test('cambio rotta verso pagina senza eventi: registri vuoti, nessuna callback', async () => {
    await navigate('home');
    assertRegistry('home', {});
    resetCalls();
    $('.home').dispatchEvent(new Event('click', { bubbles: true }));
    await settle();
    eq(calls.click + calls.force, 0);
});

await test('andata e ritorno ripetuti: nessun accumulo di riferimenti o listener', async () => {
    for (let i = 0; i < 3; i++) {
        await navigate('page');
        assertRegistry(`page ${i}`, { click: 3, input: 1, change: 1 });
        resetCalls();
        await fire('.btn', 'click');
        eq(calls.click, 1, `click ${i}: una callback`);
        await navigate('home');
        assertRegistry(`home ${i}`, {});
    }
});

done();
