/**
 * Limite del contatore dei frame: a `currentFrameLimit` (10 milioni, ~46 ore a 60Hz) `handle-frame.js` riporta
 * `currentFrame` a 0 e sposta indietro le chiavi delle code (`performFrameCounterReset`: `handleFrameIndex.updateKeys`,
 * `handleCache.updateFrameId`). Le entry già in coda devono arrivare allo stesso frame reale di prima.
 *
 * Il loop vero non si porta a 10 milioni di frame (ogni frame finto passa da un setTimeout): qui il test fa da loop e
 * ripete la sequenza di `render`/`nextTickFn` di handle-frame.js — `handleFrameIndex.fire(N)` → `handleCache.fire(N)` →
 * `currentFrame++` → reset se `currentFrame >= limite`. Se quella sequenza cambia, va aggiornato `runFrame` qui sotto.
 *
 * Moduli interni (non esposti da MobCore): handle-cache.js, handle-frame-index.js, event-store.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleCache } from '../../../../src/js/mob/mob-core/events/raf-utils/handle-cache.js';
import { handleFrameIndex } from '../../../../src/js/mob/mob-core/events/raf-utils/handle-frame-index.js';
import { eventStore } from '../../../../src/js/mob/mob-core/events/event-store.js';

/** Stesso valore di `currentFrameLimit` in handle-frame.js. */
const LIMIT = 10_000_000;

let currentFrame = 0;

/** @param {number} value */
const setFrame = (value) => {
    currentFrame = value;
    eventStore.quickSetProp('currentFrame', currentFrame);
};

/** Un frame del loop, nell'ordine di handle-frame.js. Restituisce il frame "reale" (senza reset) appena eseguito. */
let realFrame = 0;
const runFrame = () => {
    handleFrameIndex.fire({ currentFrame, time: 0, fps: 60 });
    handleCache.fire(currentFrame);
    setFrame(currentFrame + 1);
    if (currentFrame >= LIMIT) {
        setFrame(0);
        handleFrameIndex.updateKeys(LIMIT);
        handleCache.updateFrameId(LIMIT);
    }
    return realFrame++;
};

/** Porta il loop finto a `LIMIT - before` (frame reale corrispondente). */
const startNearLimit = (before) => {
    setFrame(LIMIT - before);
    realFrame = LIMIT - before;
};

test('cache e frame index: le entry a cavallo del limite arrivano allo stesso frame reale', () => {
    startNearLimit(2);
    /** @type {string[]} */
    const calls = [];
    const { id, unsubscribe } = handleCache.add(({ value }) =>
        calls.push(`cache:${value}@${realFrame}`)
    );
    // Frame reali di consegna: LIMIT - 2 + frame.
    handleCache.update({ id, callbackObject: { value: 'prima' }, frame: 1 });
    handleCache.update({ id, callbackObject: { value: 'limite' }, frame: 2 });
    handleCache.update({ id, callbackObject: { value: 'dopo' }, frame: 5 });
    handleFrameIndex.add(() => calls.push(`index@${realFrame}`), 4);

    for (let i = 0; i < 8; i++) runFrame();

    assert.deepEqual(calls, [
        `cache:prima@${LIMIT - 1}`,
        `cache:limite@${LIMIT}`,
        `index@${LIMIT + 2}`,
        `cache:dopo@${LIMIT + 3}`,
    ]);
    assert.equal(currentFrame, 6, 'contatore ripartito da 0');
    assert.equal(handleCache.getCacheCounter(), 0);
    assert.equal(handleFrameIndex.getAmountOfFrameToFire(), 0);
    unsubscribe();
});

test('cache congelata a cavallo del limite: unFreeze mantiene la distanza dal frame corrente', () => {
    startNearLimit(2);
    /** @type {number[]} */
    const calls = [];
    const { id, unsubscribe } = handleCache.add(() => calls.push(realFrame));
    // Al freeze mancano 3 frame.
    handleCache.update({ id, callbackObject: {}, frame: 3 });
    handleCache.freeze(id);
    for (let i = 0; i < 6; i++) runFrame();
    assert.deepEqual(calls, [], 'congelata: niente consegne');

    const unfrozenAt = realFrame;
    handleCache.unFreeze({ id });
    for (let i = 0; i < 5; i++) runFrame();
    assert.deepEqual(calls, [unfrozenAt + 3]);
    assert.equal(handleCache.getCacheCounter(), 0);
    unsubscribe();
});
