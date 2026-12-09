/**
 * useNextLoop e useMicrotask: code batch su setTimeout(0) e queueMicrotask.
 *
 * Spec: src/js/mob/mob-core/store/readme.md §"useNextLoop implementation"; JSDoc in utils/next-tick.js,
 * utils/next-microtask.js. Base temporale di tutto lo store (src/js/todo/test-concept/MOB-CORE.md §4).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useNextLoop } from '../../../../src/js/mob/mob-core/utils/next-tick.js';
import { useMicrotask } from '../../../../src/js/mob/mob-core/utils/next-microtask.js';

const timeout = () => new Promise((resolve) => setTimeout(resolve, 0));

test('useNextLoop: niente di sincrono, né in microtask; tutto al setTimeout(0), in ordine di inserimento', async () => {
    const calls = [];
    useNextLoop(() => calls.push('a'));
    useNextLoop(() => calls.push('b'));
    assert.deepEqual(calls, []);
    await Promise.resolve();
    assert.deepEqual(calls, []);
    await timeout();
    assert.deepEqual(calls, ['a', 'b']);
});

test('useNextLoop: la stessa funzione accodata più volte nello stesso loop gira una volta', async () => {
    let calls = 0;
    const fn = () => calls++;
    useNextLoop(fn);
    useNextLoop(fn);
    await timeout();
    assert.equal(calls, 1);
});

test('useNextLoop: una funzione accodata durante il flush gira al loop successivo', async () => {
    const calls = [];
    useNextLoop(() => {
        calls.push('first');
        useNextLoop(() => calls.push('nested'));
    });
    await timeout();
    assert.deepEqual(calls, ['first']);
    await timeout();
    assert.deepEqual(calls, ['first', 'nested']);
});

test('useNextLoop: un solo setTimeout per batch', async (t) => {
    const spy = t.mock.method(globalThis, 'setTimeout');
    useNextLoop(() => {});
    useNextLoop(() => {});
    useNextLoop(() => {});
    assert.equal(spy.mock.callCount(), 1);
    t.mock.restoreAll();
    await timeout();
});

test('useMicrotask: gira dopo il codice sincrono, prima di setTimeout(0), in ordine', async () => {
    const calls = [];
    setTimeout(() => calls.push('timeout'), 0);
    useMicrotask(() => calls.push('a'));
    useMicrotask(() => calls.push('b'));
    assert.deepEqual(calls, []);
    await Promise.resolve();
    assert.deepEqual(calls, ['a', 'b']);
    await timeout();
    assert.deepEqual(calls, ['a', 'b', 'timeout']);
});

test('useMicrotask: deduplica la stessa funzione e rimanda al batch successivo quelle accodate nel flush', async () => {
    const calls = [];
    const fn = () => calls.push('fn');
    useMicrotask(fn);
    useMicrotask(fn);
    useMicrotask(() => useMicrotask(() => calls.push('nested')));
    await timeout();
    assert.deepEqual(calls, ['fn', 'nested']);
});

test('useMicrotask prima di useNextLoop a parità di accodamento', async () => {
    const calls = [];
    useNextLoop(() => calls.push('loop'));
    useMicrotask(() => calls.push('micro'));
    await timeout();
    assert.deepEqual(calls, ['micro', 'loop']);
});
