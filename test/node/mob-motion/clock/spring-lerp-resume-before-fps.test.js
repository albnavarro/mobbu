/**
 * Spring e lerp con stagger: `pause` e `resume` mentre l'avvio attende la misura degli fps (INCOERENZA 111,
 * test/docs/INCOERENZE.md). File a parte: la misura avviene una volta per processo.
 *
 * Lo stagger è calcolato dopo la misura: `resume` non deve avviare i frame da solo, parte l'avvio in attesa.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getNow } from '../../../infra/fake-browser.js';
import { guardLoopStop, track, flush } from './helpers.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');

const HZ = 60;
const SUBSCRIBERS = 3;

guardLoopStop(HZ);

test('spring e lerp: pause e resume in attesa degli fps, stessa animazione con stagger', async () => {
    const options = {
        data: { x: 0 },
        stagger: { each: 4, waitComplete: true },
    };
    const runs = [
        MobTween.createSpring,
        MobTween.createSpring,
        MobTween.createLerp,
        MobTween.createLerp,
    ].map((create) => {
        const tween = create(options);
        /** @type {[number, number, number][]} */
        const values = [];
        for (let i = 0; i < SUBSCRIBERS; i++)
            tween.subscribe((/** @type {{ x: number }} */ { x }) =>
                values.push([i, getNow(), x])
            );
        return { tween, values, promise: track(tween.goTo({ x: 100 })) };
    });
    const [spring, springPaused, lerp, lerpPaused] = runs;

    await flush();
    for (const { tween } of [springPaused, lerpPaused]) {
        tween.pause();
        tween.resume();
    }
    await advance(8000, HZ);

    for (const { promise } of runs) assert.equal(promise.state, 'resolved');
    assert.ok(spring.values.length > 0 && lerp.values.length > 0);
    assert.deepEqual(springPaused.values, spring.values);
    assert.deepEqual(lerpPaused.values, lerp.values);
    for (const { tween } of runs) tween.destroy();
});
