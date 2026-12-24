/**
 * repeat: il proxi `current` passato al `render` e lo stato salvato per item restano allineati dopo ogni
 * aggiornamento. Gira NEL BROWSER.
 *
 * Due fonti di verità per lo stesso item:
 *
 * - il proxi `current` (closure del render, ricalcola da `currentData` a ogni lettura: con key prende la posizione da
 *   `indexByKey`, senza key usa l'indice fissato alla creazione). Lo leggono `bindProps`/`bindObject`/`bindText` del
 *   render. È l'unico stato dei nodi nativi;
 * - `currentRepeaterState` dei componenti (salvato in `componentMap`, aggiornato dal watch con l'ordine dei gruppi e una
 *   mappa `String(key) → indice`). Lo leggono `bindEvents`/`delegateEvents` e `bindProps`, che lo passa alla callback
 *   come secondo e terzo argomento (`value`, `index`): nella stessa callback convivono le due fonti.
 *
 * Il controllo è in `test/infra/mob-js-modules-check.js` (proxi ↔ posizione nel DOM ↔ `currentData` ↔
 * `currentRepeaterState`); qui i render registrano ogni proxi (`trackRepeatProxi`) e i contenitori `.tracked` danno il
 * numero di item da confrontare a ogni passo.
 *
 * In più, ogni callback di `bindProps` confronta **nel momento in cui scatta** i suoi argomenti `value`/`index` (da
 * `currentRepeaterState`) con `current.value`/`current.index` (proxi): il controllo a code ferme non vede un
 * disallineamento transitorio durante l'aggiornamento, ma le props del figlio verrebbero calcolate su dati misti.
 * In modalità automatica (senza `observe`) `setBindProps` esegue la callback una volta in più, alla creazione, con
 * argomenti segnaposto (`props({}, {}, 0)`) per rilevare le dipendenze: quella chiamata si riconosce dallo stato
 * senza chiavi, non si confronta e si conta a parte. Con `observe` esplicito (l'uso documentato di `value`/`index`,
 * snippet `bind-props-extra.js`) non c'è.
 *
 * Spec: docs/data/mob-js/repeat.json; test/docs/MOB-JS.md §5.
 */
import { MobJs, htmlObject } from '@mobJs';
import {
    afterEach,
    test,
    eq,
    ok,
    settle,
    done,
} from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import {
    assertModulesConsistent,
    PROXI_TOKEN_ATTR,
    takeProxiCheckCount,
    trackRepeatProxi,
} from '../../infra/mob-js-modules-check.js';

/** @param {string} selector */
const texts = (selector) =>
    [...document.querySelectorAll(selector)].map((el) => el.textContent).join();

const Item = MobJs.createComponent({
    tag: 'test-proxi-item',
    component: ({ bindText }) =>
        htmlObject({ className: 'item', content: bindText`${'label'}` }),
    props: {
        label: { __value: '', __type: String },
        proxiToken: { __value: '', __type: String },
    },
});

/** @type {Record<string, any>} */
let p = {};

/** Disallineamenti tra argomenti di bindProps e proxi, rilevati dentro la callback. */
/** @type {string[]} */
const propsMismatches = [];

/** Chiamate reali alle callback di bindProps, confrontate con il proxi (controllo che il confronto giri). */
let propsCalls = 0;

/** Chiamate di rilevamento delle dipendenze (modalità automatica), non confrontate. */
let propsProbes = 0;

const Host = MobJs.createComponent({
    tag: 'test-proxi-host',
    component: (params) => {
        p = params;
        const { repeat, bindProps, bindObject, staticProps } = params;

        /**
         * bindProps che confronta, a ogni chiamata, gli argomenti `value`/`index` (currentRepeaterState) con il
         * proxi `current`, poi restituisce le props.
         *
         * @param {string} name
         * @param {Record<string, any>} current
         * @param {() => Record<string, any>} getProps
         * @param {string[]} [observe] - Dipendenze esplicite: senza, modalità automatica (dipendenze dal proxi).
         */
        const checkedProps = (name, current, getProps, observe) => {
            const props = (
                /** @type {Record<string, any>} */ state,
                /** @type {any} */ value,
                /** @type {number} */ index
            ) => {
                // Rilevamento delle dipendenze: `props({}, {}, 0)`, risultato scartato.
                if (Object.keys(state).length === 0) {
                    propsProbes++;
                    return getProps();
                }

                propsCalls++;
                const fromState = JSON.stringify({ value, index });
                const fromProxi = JSON.stringify({
                    value: current.value,
                    index: current.index,
                });
                if (fromState !== fromProxi)
                    propsMismatches.push(
                        `${name}: argomenti ${fromState} ≠ proxi ${fromProxi}`
                    );
                return getProps();
            };

            return bindProps(observe ? { observe, props } : props);
        };

        /**
         * Componente radice dell'item: token via staticProps.
         *
         * @param {string} name
         */
        const component =
            (name, /** @type {string[] | undefined} */ observe = undefined) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    component: Item,
                    modules: [
                        staticProps({ proxiToken: trackRepeatProxi(current) }),
                        checkedProps(
                            name,
                            current,
                            () => ({ label: current.value.label }),
                            observe
                        ),
                    ],
                });

        /** Nodo nativo radice dell'item: token come attributo. */
        const native = (/** @type {any} */ { current }) =>
            htmlObject({
                tag: 'span',
                attributes: { [PROXI_TOKEN_ATTR]: trackRepeatProxi(current) },
                content: bindObject`${() => current.value.label}`,
            });

        /**
         * Wrapper nativo con due componenti: token sul wrapper, i componenti ricevono il valore dal proxi.
         *
         * @param {string} name
         */
        const wrapper =
            (name) =>
            (/** @type {any} */ { current }) =>
                htmlObject({
                    className: 'wrap',
                    attributes: {
                        [PROXI_TOKEN_ATTR]: trackRepeatProxi(current),
                    },
                    content: [
                        {
                            component: Item,
                            modules: checkedProps(
                                `${name} (1)`,
                                current,
                                () => ({
                                    label: current.value.label,
                                })
                            ),
                        },
                        {
                            component: Item,
                            modules: checkedProps(
                                `${name} (2)`,
                                current,
                                () => ({
                                    label: `${current.value.label}:${current.index}`,
                                })
                            ),
                        },
                    ],
                });

        return htmlObject({
            className: 'host',
            content: [
                {
                    className: 'tracked keyed-component',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: component('keyed-component'),
                    }),
                },
                {
                    className: 'tracked unkeyed-component',
                    content: repeat({
                        observe: 'items',
                        render: component('unkeyed-component'),
                    }),
                },
                {
                    className: 'tracked keyed-native',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: native,
                    }),
                },
                {
                    className: 'tracked unkeyed-native',
                    content: repeat({ observe: 'items', render: native }),
                },
                {
                    className: 'tracked keyed-wrapper',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: wrapper('keyed-wrapper'),
                    }),
                },
                {
                    className: 'tracked unkeyed-wrapper',
                    content: repeat({
                        observe: 'items',
                        render: wrapper('unkeyed-wrapper'),
                    }),
                },
                {
                    className: 'tracked keyed-explicit',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: component('keyed-explicit', ['items']),
                    }),
                },
                {
                    className: 'tracked keyed-clean',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        clean: true,
                        render: component('keyed-clean'),
                    }),
                },
                {
                    className: 'tracked nested',
                    content: repeat({
                        observe: 'groups',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                className: 'group',
                                attributes: {
                                    [PROXI_TOKEN_ATTR]:
                                        trackRepeatProxi(current),
                                },
                                content: {
                                    className: 'tracked children',
                                    content: repeat({
                                        observe: 'children',
                                        render: native,
                                    }),
                                },
                            }),
                    }),
                },
            ],
        });
    },
    state: {
        items: {
            __value: [
                { id: 'a', label: 'A' },
                { id: 'b', label: 'B' },
                { id: 'c', label: 'C' },
            ],
            __type: Array,
        },
        groups: { __value: [{ id: 'g1' }, { id: 'g2' }], __type: Array },
        children: {
            __value: [{ label: 'x' }, { label: 'y' }],
            __type: Array,
        },
    },
});

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

/**
 * Controllo completo; ogni radice di item dei contenitori `.tracked` deve aver confrontato il suo proxi.
 *
 * @param {string} step
 */
const checkAll = async (step) => {
    takeProxiCheckCount();
    await assertModulesConsistent();
    const expected = document.querySelectorAll('.tracked > *').length;
    ok(expected > 0, `${step}: item tracciati`);
    eq(takeProxiCheckCount(), expected, `${step}: proxi confrontati`);
    eq(
        propsMismatches.splice(0).join('\n'),
        '',
        `${step}: argomenti di bindProps ≠ proxi dentro la callback`
    );
};

afterEach(() => checkAll('afterEach'));

/**
 * @param {string} prop
 * @param {any[]} value
 */
const set = async (prop, value) => {
    const callsBefore = propsCalls;
    p.setState(prop, value);
    await settle();
    await checkAll(`${prop} = ${JSON.stringify(value)}`);
    // Con item nella lista le callback di bindProps devono essere scattate, altrimenti il confronto non misura nulla.
    if (prop === 'items' && value.length > 0)
        ok(
            propsCalls > callsBefore,
            `${prop} = ${JSON.stringify(value)}: nessuna callback di bindProps`
        );
};

await test('render iniziale', () => {
    // 3 item × (keyed + unkeyed + clean + explicit) + 3 item × 2 componenti × (keyed-wrapper + unkeyed-wrapper).
    eq(propsCalls, 24, 'chiamate reali di bindProps al primo render');
    // Una per bindProps in modalità automatica: tutte tranne le 3 di keyed-explicit.
    eq(propsProbes, 21, 'chiamate di rilevamento delle dipendenze');
    eq(texts('.keyed-native > *'), 'A,B,C');
    eq(texts('.unkeyed-wrapper .item'), 'A,A:0,B,B:1,C,C:2');
});

await test('con key: riordino', async () => {
    await set('items', [
        { id: 'c', label: 'C' },
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
    ]);
    eq(texts('.keyed-native > *'), 'C,A,B');
    eq(texts('.keyed-wrapper .item'), 'C,C:0,A,A:1,B,B:2');
});

await test('inserimento in mezzo', async () => {
    await set('items', [
        { id: 'c', label: 'C' },
        { id: 'x', label: 'X' },
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
    ]);
    eq(texts('.keyed-component .item'), 'C,X,A,B');
});

await test('rimozione in mezzo e valore cambiato per la stessa key', async () => {
    await set('items', [
        { id: 'c', label: 'C2' },
        { id: 'b', label: 'B' },
    ]);
    eq(texts('.keyed-native > *'), 'C2,B');
    eq(texts('.unkeyed-native > *'), 'C2,B');
});

await test('aggiunta in coda', async () => {
    await set('items', [
        { id: 'c', label: 'C2' },
        { id: 'b', label: 'B' },
        { id: 'd', label: 'D' },
    ]);
    eq(texts('.unkeyed-component .item'), 'C2,B,D');
});

await test('lista vuota e ripopolata', async () => {
    await set('items', []);
    eq(document.querySelectorAll('.keyed-component > *').length, 0);
    await set('items', [
        { id: 'z', label: 'Z' },
        { id: 'y', label: 'Y' },
    ]);
    eq(texts('.keyed-clean .item'), 'Z,Y');
});

await test('key duplicate e riordino successivo', async () => {
    await set('items', [
        { id: 'z', label: 'Z' },
        { id: 'z', label: 'Z2' },
        { id: 'y', label: 'Y' },
    ]);
    eq(texts('.keyed-native > *'), 'Z,Y');
    eq(texts('.unkeyed-native > *'), 'Z,Z2,Y');
    await set('items', [
        { id: 'y', label: 'Y' },
        { id: 'z', label: 'Z' },
    ]);
    eq(texts('.keyed-native > *'), 'Y,Z');
});

await test('due setState nello stesso tick', async () => {
    p.setState('items', [{ id: 'm', label: 'M' }]);
    p.setState('items', [
        { id: 'n', label: 'N' },
        { id: 'm', label: 'M' },
    ]);
    await settle();
    await checkAll('stesso tick');
});

await test('annidati: gruppi e figli', async () => {
    await set('groups', [{ id: 'g2' }, { id: 'g3' }, { id: 'g1' }]);
    await set('children', [{ label: 'x' }, { label: 'y' }, { label: 'z' }]);
    await set('groups', [{ id: 'g3' }]);
    eq(texts('.nested .children > *'), 'x,y,z');
});

await test('key numerica che diventa stringa con lo stesso valore', async () => {
    await set('items', [{ id: 1, label: 'N' }]);
    await set('items', [{ id: '1', label: 'N2' }]);
    eq(texts('.keyed-native > *'), 'N2');
    eq(texts('.keyed-component .item'), 'N2');
});

done();
