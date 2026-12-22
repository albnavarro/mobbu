/**
 * Passo di spring e lerp in funzione della durata del frame (`delta`), senza loop. INCOERENZA 102
 * (test/docs/INCOERENZE.md).
 */
import '../../../infra/fake-browser.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { lerpGetValuesOnDraw } =
    await import('../../../../src/js/mob/mob-motion/animation/lerp/get-values-on-draw.js');
const { springGetValuesOndraw } =
    await import('../../../../src/js/mob/mob-motion/animation/spring/get-values-on-draw.js');

const FRAME = 1000 / 60;

/** @returns {any} */
const start = () => [
    { prop: 'x', currentValue: 0, toValue: 100, velocity: 0, settled: false },
];

/**
 * @param {number[]} deltas
 * @param {number} velocity
 */
const lerpAfter = (deltas, velocity) =>
    deltas.reduce(
        (values, delta) =>
            lerpGetValuesOnDraw({ values, delta, velocity, precision: 0.01 }),
        start()
    )[0];

/**
 * @param {number[]} deltas
 * @param {{ tension: number; friction: number }} config
 */
const springAfter = (deltas, config) =>
    deltas.reduce(
        (values, delta) =>
            springGetValuesOndraw({
                values,
                delta,
                mass: 1,
                precision: 0.01,
                ...config,
            }),
        start()
    )[0];

test('lerp: velocity è la quota percorsa in un frame a 60fps', () => {
    assert.equal(lerpAfter([FRAME], 0.06).currentValue, 6);
    assert.equal(lerpAfter([FRAME], 0.5).currentValue, 50);
});

for (const velocity of [0.06, 0.5, 0.9])
    test(`lerp velocity ${velocity}: stesso valore dopo lo stesso tempo, comunque sia diviso in frame`, () => {
        const expected = lerpAfter([FRAME, FRAME], velocity).currentValue;
        for (const deltas of [
            [FRAME * 2],
            [FRAME / 2, FRAME / 2, FRAME / 2, FRAME / 2],
            [FRAME * 0.3, FRAME * 1.7],
        ])
            assert.ok(
                Math.abs(lerpAfter(deltas, velocity).currentValue - expected) <
                    0.001,
                `${deltas}`
            );
    });

test('lerp velocity 1: arriva in un frame a qualunque durata', () => {
    for (const delta of [4, FRAME, 90])
        assert.deepEqual(
            [lerpAfter([delta], 1).currentValue, lerpAfter([delta], 1).settled],
            [100, true]
        );
});

test('lerp: delta 0 (due frame con lo stesso timestamp) non è un arrivo', () => {
    const { currentValue, settled } = lerpAfter([0], 0.06);
    assert.equal(currentValue, 0);
    assert.equal(settled, false);
});

test('spring: un frame lungo vale i frame a 60fps che contiene', () => {
    const config = { tension: 120, friction: 14 };
    const { currentValue } = springAfter([FRAME * 4], config);
    const reference = springAfter([FRAME, FRAME, FRAME, FRAME], config);
    assert.ok(Math.abs(currentValue - reference.currentValue) < 0.001);
});

test('spring rigida con frame da 90ms: non diverge', () => {
    const { currentValue } = springAfter(
        Array.from({ length: 60 }, () => 90),
        { tension: 400, friction: 40 }
    );
    assert.equal(currentValue, 100);
});
