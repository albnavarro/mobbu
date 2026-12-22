/**
 * Spring e lerp avanzano della durata reale di ogni frame, non di `1 / fps` (INCOERENZA 102, test/docs/INCOERENZE.md).
 *
 * `fps` è una media dell'ultimo secondo e a ogni ripartenza torna al valore misurato al caricamento: negli scenari sotto
 * non corrisponde ai frame reali. La velocità deve restare quella a 60Hz.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance } from '../../../infra/fake-browser.js';
import { guardLoopStop, setupClock } from './helpers.js';
import { halfTimes, assertHalfTimes } from './half-time.js';

const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

const FRAME_60 = 1000 / 60;
const FRAME_30 = 1000 / 30;

before(() => setupClock(120));

guardLoopStop(60);

for (const [label, duration, frameMs] of /** @type {const} */ ([
    ['misurato a 120Hz, gira a 60', () => FRAME_60, FRAME_60],
    ['rAF a 30 al secondo (risparmio energetico)', () => FRAME_30, FRAME_30],
    [
        'un frame perso ogni 3',
        (/** @type {number} */ index) =>
            index % 3 === 2 ? FRAME_60 * 2 : FRAME_60,
        FRAME_60,
    ],
    [
        'un frame da 90ms ogni 10',
        (/** @type {number} */ index) => (index % 10 === 5 ? 90 : FRAME_60),
        FRAME_60,
    ],
]))
    test(`${label}: velocità giusta`, async () => {
        assertHalfTimes(await halfTimes(duration), frameMs);
    });

test('dopo un calo a 30fps, tornati a 60 con fps ancora basso: velocità giusta', async () => {
    let isRunning = true;
    let fps = 0;
    const loop = () =>
        MobCore.useFrame((data) => {
            fps = data.fps;
            if (isRunning) MobCore.useNextTick(loop);
        });
    loop();
    await advance(2100, 60);
    await advance(1100, 30);
    assert.ok(
        fps < 40,
        `fps ${fps}: lo scenario richiede il valore in ritardo`
    );
    const result = await halfTimes(() => FRAME_60);
    isRunning = false;
    assertHalfTimes(result);
});
