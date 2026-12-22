/**
 * debounce e throttle con timer finti (`mock.timers` di node:test).
 *
 * Spec: JSDoc in src/js/mob/mob-core/events/debounce.js, events/throttle.js; docs/data/mob-core/events.json.
 * `throttle` misura il tempo con `getTime()` (= `performance.now()`), che `mock.timers` non controlla: il test lo
 * sostituisce con un orologio che avanza insieme ai timer, 1ms alla volta.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debounceFunction as debounce } from '../../../../src/js/mob/mob-core/events/debounce.js';
import { throttle } from '../../../../src/js/mob/mob-core/events/throttle.js';

/**
 * Timer finti + performance.now coerente. L'orologio parte da 1000: `throttle` tratta `lastRan` falsy (0) come "mai
 * eseguito", e nel browser `performance.now()` non vale mai 0 a runtime.
 *
 * @param {import('node:test').TestContext} t
 */
const fakeTime = (t) => {
    let now = 1000;
    t.mock.timers.enable({ apis: ['setTimeout'] });
    t.mock.method(performance, 'now', () => now);
    return {
        /** @param {number} ms */
        tick: (ms) => {
            for (let i = 0; i < ms; i++) {
                now++;
                t.mock.timers.tick(1);
            }
        },
    };
};

test('debounce: una sola chiamata dopo `time` ms di silenzio, con gli ultimi argomenti', (t) => {
    const { tick } = fakeTime(t);
    const calls = [];
    const fn = debounce((...args) => calls.push(args), 100);
    fn(1);
    fn(2);
    tick(99);
    fn(3);
    tick(99);
    assert.deepEqual(calls, []);
    tick(1);
    assert.deepEqual(calls, [[3]]);
});

test('debounce: default 200ms', (t) => {
    const { tick } = fakeTime(t);
    let calls = 0;
    const fn = debounce(() => calls++);
    fn();
    tick(199);
    assert.equal(calls, 0);
    tick(1);
    assert.equal(calls, 1);
});

test('debounce: conserva `this`', (t) => {
    const { tick } = fakeTime(t);
    const object = {
        value: 7,
        read: debounce(function () {
            // @ts-ignore
            object.result = this.value;
        }, 10),
    };
    object.read();
    tick(10);
    // @ts-ignore
    assert.equal(object.result, 7);
});

test('debounce: cancel() annulla la chiamata in coda; dopo, il debounce riparte normalmente', (t) => {
    const { tick } = fakeTime(t);
    const calls = [];
    const fn = debounce((value) => calls.push(value), 100);
    fn(1);
    tick(50);
    fn.cancel();
    tick(200);
    assert.deepEqual(calls, [], 'nessuna chiamata dopo cancel');
    fn.cancel();
    fn(2);
    tick(100);
    assert.deepEqual(calls, [2], 'riusabile dopo cancel');
});

test('throttle: la prima chiamata è immediata', (t) => {
    fakeTime(t);
    const calls = [];
    const fn = throttle((value) => calls.push(value), 100);
    fn(1);
    assert.deepEqual(calls, [1]);
});

test('throttle: le chiamate nella finestra si riducono a una finale con gli ultimi argomenti, a `limit` dalla precedente', (t) => {
    const { tick } = fakeTime(t);
    const calls = [];
    const fn = throttle((value) => calls.push(value), 100);
    fn(1);
    tick(10);
    fn(2);
    tick(10);
    fn(3);
    tick(79);
    assert.deepEqual(calls, [1]);
    tick(1);
    assert.deepEqual(calls, [1, 3]);
    tick(500);
    assert.deepEqual(calls, [1, 3], 'nessuna chiamata in più');
});

test('throttle: chiamate continue → circa una esecuzione ogni `limit` ms', (t) => {
    const { tick } = fakeTime(t);
    let calls = 0;
    const fn = throttle(() => calls++, 100);
    for (let i = 0; i < 100; i++) {
        fn();
        tick(10);
    }
    // 1000ms di chiamate ogni 10ms: la prima immediata + una ogni 100ms.
    assert.ok(calls >= 9 && calls <= 11, `esecuzioni: ${calls}`);
});

test('throttle: conserva `this` e argomenti', (t) => {
    fakeTime(t);
    const object = {
        value: 3,
        run: throttle(function (add) {
            // @ts-ignore
            object.result = this.value + add;
        }, 50),
    };
    object.run(2);
    // @ts-ignore
    assert.equal(object.result, 5);
});
