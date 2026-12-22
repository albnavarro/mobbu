/**
 * ScrollTrigger, lettura delle stringhe `start`/`end` (calcolo puro, senza DOM): fino a 3 parti separate da spazio, in
 * qualsiasi ordine e senza distinzione maiuscole/minuscole — posizione (`top|bottom|left|right`, default `bottom`),
 * valore con unità (`px|vh|vw`, con segno), aggiunta legata all'elemento (`±height|±halfHeight|±width|±halfWidth`).
 * Le posizioni risultanti sulla pagina sono verificate nel browser: `test/browser/mob-motion/scroll-trigger-start-end.test.js`.
 *
 * Spec: docs/data/mob-motion/scroll-trigger.json ("start/end", "dynamicStart/dynamicEnd"); codice:
 * src/js/mob/mob-motion/animation/scroller/mob-scroller-utils.js (`getStartEndValue`, `getStartPoint`,
 * `processFixedLimit`), warning.js.
 */
import '../../../infra/fake-browser.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { getStartEndValue, getStartPoint, processFixedLimit } =
    await import('../../../../src/js/mob/mob-motion/animation/scroller/mob-scroller-utils.js');

const VERTICAL = 'vertical';
const HORIZONTAL = 'horizontal';

/** @param {string} value @param {string} [direction] */
const parse = (value, direction = VERTICAL) =>
    getStartEndValue(value.split(' '), direction);

/**
 * Esegue `fn` con `console.warn` sostituito; restituisce i messaggi.
 *
 * @param {import('node:test').TestContext} t
 * @param {() => void} fn
 */
const warnings = (t, fn) => {
    /** @type {string[]} */
    const messages = [];
    const mock = t.mock.method(console, 'warn', (/** @type {string} */ m) =>
        messages.push(m)
    );
    fn();
    mock.mock.restore();
    return messages;
};

test('posizione, valore e aggiunta in qualsiasi ordine', () => {
    const expected = {
        numberVal: '+100px',
        unitMeasure: 'px',
        additionalVal: '-height',
        position: 'top',
    };
    for (const value of [
        'top +100px -height',
        '+100px top -height',
        '-height +100px top',
    ])
        assert.deepEqual(parse(value), expected, value);
});

test('maiuscole/minuscole indifferenti per posizione, unità e aggiunta', () => {
    const { unitMeasure, additionalVal, position } = parse(
        'TOP +100PX +HalfHeight'
    );
    assert.equal(unitMeasure, 'px');
    assert.equal(additionalVal, '+HalfHeight');
    assert.equal(position, 'TOP');
    // Il valore restituito resta quello scritto; getStartPoint lo normalizza.
    assert.equal(getStartPoint(8, 'TOP +100PX', VERTICAL).position, 'top');
});

test('posizione mancante: bottom; stringa vuota: bottom, 0, nessuna aggiunta', () => {
    assert.equal(parse('+100px').position, 'bottom');
    assert.deepEqual(parse(''), {
        numberVal: 0,
        unitMeasure: '',
        additionalVal: '',
        position: 'bottom',
    });
});

test('tutte le aggiunte riconosciute', () => {
    for (const add of [
        '+height',
        '+halfHeight',
        '+width',
        '+halfWidth',
        '-height',
        '-halfHeight',
        '-width',
        '-halfWidth',
    ])
        assert.equal(parse(`bottom ${add}`).additionalVal, add, add);
    assert.equal(parse('bottom +depth').additionalVal, '', 'sconosciuta');
});

test('getStartPoint: px restano px, vh/vw moltiplicati per l’unità di schermo; segno conservato', () => {
    // screenUnit = altezza (o larghezza) dello schermo / 100.
    assert.equal(getStartPoint(8, 'bottom +100px', VERTICAL).value, 100);
    assert.equal(getStartPoint(8, 'bottom +50vh', VERTICAL).value, 400);
    assert.equal(getStartPoint(8, 'bottom -25vh', VERTICAL).value, -200);
    assert.equal(getStartPoint(12.8, 'right +25vw', HORIZONTAL).value, 320);
    assert.equal(getStartPoint(8, 'top -100px', VERTICAL).value, -100);
    assert.equal(getStartPoint(8, 'top', VERTICAL).value, 0);
});

test('numero senza unità: warning, tutta la stringa scartata (anche la posizione: si comporta come bottom)', (t) => {
    /** @type {any} */
    let result;
    const messages = warnings(t, () => (result = parse('top 100')));
    assert.equal(messages.length, 1);
    assert.match(messages[0], /no unit of measure/);
    assert.deepEqual(result, {
        numberVal: 0,
        unitMeasure: '',
        additionalVal: '',
        position: '',
    });
    assert.equal(getStartPoint(8, 'top 100', VERTICAL).value, 0);
});

test('vh in orizzontale e vw in verticale: warning, valore annullato', (t) => {
    const vh = warnings(t, () => parse('left +10vh', HORIZONTAL));
    assert.equal(vh.length, 1);
    assert.match(vh[0], /vh is not allowed in horizontal/);
    const vw = warnings(t, () => parse('top +10vw', VERTICAL));
    assert.equal(vw.length, 1);
    assert.match(vw[0], /vw is not allowed in vertical/);
    // Nella direzione giusta nessun warning.
    assert.deepEqual(
        warnings(t, () => {
            parse('left +10vw', HORIZONTAL);
            parse('top +10vh', VERTICAL);
        }),
        []
    );
});

test('processFixedLimit: aggiunte con altezza e larghezza dell’elemento', () => {
    const height = 200;
    const width = 300;
    /** @type {[string, number][]} */
    const cases = [
        ['+height', 1200],
        ['+halfHeight', 1100],
        ['+width', 1300],
        ['+halfWidth', 1150],
        ['-height', 800],
        ['-halfHeight', 900],
        ['-width', 700],
        ['-halfWidth', 850],
        ['', 1000],
        ['-HEIGHT', 800],
    ];
    for (const [add, expected] of cases)
        assert.equal(
            processFixedLimit(1000, add, height, width),
            expected,
            add || '(nessuna)'
        );
});
