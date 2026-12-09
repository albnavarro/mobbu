/**
 * Utility di calcolo di MobMotion: `animation-utils.js`, `merge-deep.js`, `MobMotionCore.clamp`.
 *
 * Spec: JSDoc di src/js/mob/mob-motion/animation/utils/animation-utils.js e utils/merge-deep.js (nessuna doc del sito:
 * sono interne, tranne `clamp`).
 */
import '../../../infra/fake-browser.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
    arrayColumn,
    clamp,
    compareKeys,
    getRoundedValue,
    lerp,
    sliceIntoChunks,
} =
    await import('../../../../src/js/mob/mob-motion/animation/utils/animation-utils.js');
const { mergeDeep } =
    await import('../../../../src/js/mob/mob-motion/utils/merge-deep.js');
const { MobMotionCore } =
    await import('../../../../src/js/mob/mob-motion/index.js');

test('clamp limita a [min, max]; MobMotionCore.clamp è la stessa funzione', () => {
    assert.equal(clamp(5, 0, 3), 3);
    assert.equal(clamp(-1, 0, 3), 0);
    assert.equal(clamp(2, 0, 3), 2);
    assert.equal(clamp(0, 0, 3), 0);
    assert.equal(MobMotionCore.clamp, clamp);
});

test('lerp interpola linearmente', () => {
    assert.equal(lerp(0, 100, 0), 0);
    assert.equal(lerp(0, 100, 1), 100);
    assert.equal(lerp(10, 20, 0.5), 15);
    assert.equal(lerp(100, 0, 0.25), 75);
});

test('getRoundedValue arrotonda a 4 decimali, accetta stringhe ed e-notation, NaN → 0', () => {
    assert.equal(getRoundedValue(1.234_56), 1.2346);
    assert.equal(getRoundedValue(-1.234_54), -1.2345);
    assert.equal(getRoundedValue('2.5'), 2.5);
    assert.equal(getRoundedValue(1e-7), 0);
    assert.equal(getRoundedValue('1e3'), 1000);
    assert.equal(getRoundedValue('abc'), 0);
    assert.equal(getRoundedValue(undefined), 0);
});

test('compareKeys confronta le chiavi indipendentemente dall’ordine', () => {
    assert.equal(compareKeys({ a: 1, b: 2 }, { b: 0, a: 0 }), true);
    assert.equal(compareKeys({ a: 1 }, { a: 1, b: 2 }), false);
    assert.equal(compareKeys({ a: 1 }, { b: 1 }), false);
    assert.equal(compareKeys({}, {}), true);
});

test('sliceIntoChunks e arrayColumn', () => {
    assert.deepEqual(sliceIntoChunks([1, 2, 3, 4, 5], 2), [
        [1, 2],
        [3, 4],
        [5],
    ]);
    assert.deepEqual(sliceIntoChunks([], 3), []);
    assert.deepEqual(
        arrayColumn(
            [
                [1, 2],
                [3, 4],
                [5, 6],
            ],
            1
        ),
        [2, 4, 6]
    );
    assert.deepEqual(arrayColumn([[1, 2], [3]], 1), [2, undefined]);
});

test('mergeDeep unisce in profondità senza mutare il target', () => {
    const target = { a: 1, nested: { x: 1, y: 2 } };
    const result = mergeDeep(target, { nested: { y: 3, z: 4 }, b: 2 });
    assert.deepEqual(result, { a: 1, b: 2, nested: { x: 1, y: 3, z: 4 } });
    assert.deepEqual(target, { a: 1, nested: { x: 1, y: 2 } });
});

test('mergeDeep: array uniti per indice (default) o concatenati', () => {
    assert.deepEqual(mergeDeep({ list: [1, 2, 3] }, { list: [9] }), {
        list: [9, 2, 3],
    });
    assert.deepEqual(mergeDeep({ list: [1] }, { list: [7, 8] }), {
        list: [7, 8],
    });
    assert.deepEqual(mergeDeep({ list: [1, 2] }, { list: [3] }, false), {
        list: [1, 2, 3],
    });
});

test('mergeDeep: un valore non oggetto sostituisce l’oggetto e viceversa', () => {
    assert.deepEqual(mergeDeep({ a: { x: 1 } }, { a: 5 }), { a: 5 });
    assert.deepEqual(mergeDeep({ a: 5 }, { a: { x: 1 } }), { a: { x: 1 } });
    assert.equal(mergeDeep(1, { a: 1 }).a, 1);
});
