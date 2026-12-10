/**
 * Store: `__type` Element, HTMLElement, NodeList (costruttori e stringhe). In Node mancano i tipi DOM reali
 * (test/node/mob-core/store/declaration.test.js, ex `todo`): qui gira NEL BROWSER.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (tipi), docs/data/mob-core/store.json;
 * codice: src/js/mob/mob-core/store/store-type.js (`checkType`, `storeType`).
 */
import { MobCore } from '@mobCore';
import { test, eq, captureConsole, done } from '../../infra/browser-harness.js';

const div = document.createElement('div');
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
const list = document.querySelectorAll('body');

/**
 * Crea uno store con la prop `value` del tipo dato, prova a scrivere `next` e restituisce il valore finale e i
 * warning.
 *
 * @param {any} type
 * @param {any} initial
 * @param {any} next
 */
const trySet = async (type, initial, next) => {
    const store = MobCore.createStore({
        value: { __value: initial, __type: type },
    });
    const { warn } = await captureConsole(() => store.set('value', next));
    const value = store.getProp('value');
    store.destroy();
    return { value, warnings: warn.length };
};

await test('Element (costruttore, stringa in qualunque maiuscolo): accetta Element, anche SVG, e Document', async () => {
    for (const type of [Element, 'Element', 'ELEMENT']) {
        eq((await trySet(type, div, svg)).value, svg, String(type));
        eq((await trySet(type, div, document)).value, document, String(type));
    }
});

await test('Element: rifiuta valori non Element con warning', async () => {
    for (const type of [Element, 'Element', 'ELEMENT']) {
        const { value, warnings } = await trySet(type, div, {});
        eq(value, div, String(type));
        eq(warnings, 1, String(type));
    }
});

await test('HTMLElement (costruttore, stringa in qualunque maiuscolo): accetta HTMLElement, rifiuta SVG', async () => {
    for (const type of [HTMLElement, 'HTMLElement', 'HTMLELEMENT']) {
        const other = document.createElement('span');
        eq((await trySet(type, div, other)).value, other, String(type));
        const { value, warnings } = await trySet(type, div, svg);
        eq(value, div, String(type));
        eq(warnings, 1, String(type));
    }
});

await test('NodeList (costruttore, stringa in qualunque maiuscolo): accetta NodeList, rifiuta array', async () => {
    for (const type of [NodeList, 'NodeList', 'NODELIST']) {
        const other = document.querySelectorAll('div');
        eq((await trySet(type, list, other)).value, other, String(type));
        const { value, warnings } = await trySet(type, list, [div]);
        eq(value, list, String(type));
        eq(warnings, 1, String(type));
    }
});

done();
