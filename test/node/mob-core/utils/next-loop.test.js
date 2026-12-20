/**
 * useNextLoop e useMicrotask: code batch su setTimeout(0) e queueMicrotask.
 *
 * Spec: src/js/mob/mob-core/store/readme.md §"useNextLoop implementation"; JSDoc in utils/next-tick.js,
 * utils/next-microtask.js. Base temporale di tutto lo store (test/docs/MOB-CORE.md §4).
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

/**
 * INCOERENZA 93 (test/docs/INCOERENZE.md): un errore non deve far perdere le funzioni rimaste nel giro.
 *
 * L'errore non è intercettato (`try/finally`): arriva a `uncaughtException`. Il test sostituisce i listener del
 * processo per la sua durata, altrimenti il runner lo conterebbe come fallimento.
 *
 * @returns {{ errors: string[]; restore: () => void }}
 */
const captureUncaught = () => {
    /** @type {string[]} */
    const errors = [];
    const previous = process.listeners('uncaughtException');
    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', (error) => errors.push(error.message));

    return {
        errors,
        restore: () => {
            process.removeAllListeners('uncaughtException');
            for (const listener of previous)
                process.on('uncaughtException', listener);
        },
    };
};

test('useNextLoop: una funzione lancia, l errore propaga e le rimaste girano al loop successivo, in ordine', async () => {
    const { errors, restore } = captureUncaught();
    const calls = [];
    useNextLoop(() => calls.push('a'));
    useNextLoop(() => {
        throw new Error('boom');
    });
    useNextLoop(() => calls.push('c'));
    useNextLoop(() => calls.push('d'));
    await timeout();
    assert.deepEqual(calls, ['a'], 'il giro si ferma all errore');
    assert.deepEqual(errors, ['boom'], 'errore non intercettato');
    await timeout();
    assert.deepEqual(calls, ['a', 'c', 'd']);
    restore();
});

test('useNextLoop: dopo un errore le rimaste girano prima di quelle accodate durante il giro, nello stesso loop', async () => {
    const { errors, restore } = captureUncaught();
    const calls = [];
    useNextLoop(() => {
        useNextLoop(() => calls.push('nested'));
        throw new Error('boom');
    });
    useNextLoop(() => calls.push('rest'));
    await timeout();
    assert.deepEqual(calls, []);
    await timeout();
    assert.deepEqual(calls, ['rest', 'nested']);
    assert.deepEqual(errors, ['boom']);
    restore();
});

test('useNextLoop: più funzioni lanciano, un errore per loop, nessuna funzione persa', async () => {
    const { errors, restore } = captureUncaught();
    const calls = [];
    useNextLoop(() => {
        throw new Error('boom 1');
    });
    useNextLoop(() => {
        throw new Error('boom 2');
    });
    useNextLoop(() => calls.push('last'));
    await timeout();
    await timeout();
    await timeout();
    assert.deepEqual(errors, ['boom 1', 'boom 2']);
    assert.deepEqual(calls, ['last']);
    restore();
});

test('useNextLoop: errore nell ultima funzione, nessun giro in più e la coda riparte', async () => {
    const { errors, restore } = captureUncaught();
    const calls = [];
    useNextLoop(() => calls.push('a'));
    useNextLoop(() => {
        throw new Error('boom');
    });
    await timeout();
    assert.deepEqual(errors, ['boom']);
    useNextLoop(() => calls.push('after'));
    await timeout();
    assert.deepEqual(calls, ['a', 'after']);
    restore();
});
