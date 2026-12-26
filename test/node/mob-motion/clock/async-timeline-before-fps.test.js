/**
 * Async timeline: `pause` e `stop` mentre `play()` attende la misura degli fps (INCOERENZE 113 e 118,
 * test/docs/INCOERENZE.md). File a parte: la misura avviene una volta per processo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance } from '../../../infra/fake-browser.js';
import { guardLoopStop, track } from './helpers.js';

const { MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');

const HZ = 60;

guardLoopStop(HZ);

test('async timeline: pause, stop e un nuovo play in attesa degli fps', async () => {
    const runs = ['pause', 'resume', 'stop', 'replay'].map((action) => {
        const tween = MobTween.createTimeTween({
            data: { x: 0 },
            duration: 200,
        });
        const timeline = MobTimeline.createAsyncTimeline({ repeat: 1 }).goTo(
            tween,
            { x: 100 }
        );
        const played = track(timeline.play());
        if (action === 'pause' || action === 'resume') timeline.pause();
        if (action === 'resume') timeline.resume();
        if (action === 'stop' || action === 'replay') timeline.stop();
        const replayed =
            action === 'replay' ? track(timeline.play()) : undefined;
        return { tween, timeline, played, replayed };
    });
    const [paused, resumed, stopped, restarted] = runs;

    await advance(4000, HZ);
    assert.equal(resumed.played.state, 'resolved');
    assert.equal(resumed.tween.get().x, 100);
    assert.equal(paused.timeline.isPaused(), true);
    assert.equal(paused.played.state, 'pending');
    assert.equal(paused.tween.get().x, 0);
    assert.equal(stopped.played.state, 'rejected');
    assert.equal(stopped.tween.get().x, 0);
    assert.equal(restarted.played.state, 'rejected');
    assert.equal(restarted.replayed?.state, 'resolved');
    assert.equal(restarted.tween.get().x, 100);

    paused.timeline.resume();
    await advance(1000, HZ);
    assert.equal(paused.played.state, 'resolved');
    assert.equal(paused.tween.get().x, 100);

    for (const { timeline, tween } of runs) {
        timeline.destroy();
        tween.destroy();
    }
});
