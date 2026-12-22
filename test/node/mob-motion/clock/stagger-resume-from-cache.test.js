/**
 * `resume()` di un'animazione in pausa chiamato dal `subscribeCache` di un'altra (INCOERENZA 104,
 * test/docs/INCOERENZE.md): il frame corrente è già stato eseguito per gli elementi registrati prima. Il loro valore a
 * distanza 0 andava perso e il loop restava acceso per sempre.
 *
 * Spec: src/js/mob/mob-core/events/raf-utils/doc/ARCHITETTURA.md §6.1.
 */
import { advance } from '../../../infra/fake-browser.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { assertIdle, guardLoopStop, setupClock } from './helpers.js';

const { MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');

const HZ = 60;
const stagger = { each: 5 };
const factories = {
    'time tween': () =>
        MobTween.createTimeTween({ data: { x: 0 }, duration: 500, stagger }),
    spring: () => MobTween.createSpring({ data: { x: 0 }, stagger }),
    lerp: () => MobTween.createLerp({ data: { x: 0 }, stagger }),
};

/** @param {number} n */
const frames = (n) => advance((n * 1000) / HZ, HZ);

before(() => setupClock(HZ));
guardLoopStop(HZ);

/** Quattro elementi in stagger, l'ultimo valore ricevuto da ognuno. @param {any} tween */
const collect = (tween) => {
    const last = [0, 0, 0, 0];
    for (const index of last.keys())
        tween.subscribeCache((/** @type {{ x: number }} */ { x }) => {
            last[index] = x;
        });
    return last;
};

/** Tween che chiama `fn` una volta, dal proprio `subscribeCache`, quando `arm()` è stato chiamato. @param {() => void} fn */
const createTrigger = (fn) => {
    let armed = false;
    const tween = MobTween.createTimeTween({
        data: { x: 0 },
        duration: 1500,
        stagger,
    });
    // Il primo elemento riceve il valore senza passare dalla cache: agisce il secondo.
    tween.subscribeCache(() => {});
    tween.subscribeCache(() => {
        if (!armed) return;
        armed = false;
        fn();
    });
    return {
        tween,
        arm: () => {
            armed = true;
        },
    };
};

for (const [name, create] of Object.entries(factories)) {
    for (const order of ['prima', 'dopo']) {
        test(`${name}: resume dal subscribeCache di un tween registrato ${order}, valori consegnati e loop fermo`, async () => {
            const early =
                order === 'prima'
                    ? createTrigger(() => paused.resume())
                    : undefined;
            const paused = create();
            const last = collect(paused);
            const trigger = early ?? createTrigger(() => paused.resume());

            let done = false;
            paused.goTo({ x: 100 }).then(() => {
                done = true;
            });
            trigger.tween.goTo({ x: 100 });
            await frames(12);
            paused.pause();
            await frames(5);
            const inPause = [...last];
            assert.ok(
                inPause.every((x) => x < 100),
                'in pausa a metà corsa'
            );
            trigger.arm();
            await frames(600);

            assert.ok(done, 'Promise risolta');
            assert.deepEqual(last, [100, 100, 100, 100]);
            await assertIdle(name);
            paused.destroy();
            trigger.tween.destroy();
        });
    }
}

test('sync timeline: resume dal subscribeCache di un tween, valori consegnati e loop fermo', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
        stagger,
    });
    sequencer.goTo({ x: 100 }, { start: 0, end: 10 });
    const last = collect(sequencer);
    const timeline = MobTimeline.createSyncTimeline({
        duration: 500,
        repeat: 1,
    });
    timeline.add(sequencer);
    const trigger = createTrigger(() => timeline.resume());

    trigger.tween.goTo({ x: 100 });
    timeline.play();
    await frames(12);
    timeline.pause();
    await frames(5);
    trigger.arm();
    await frames(300);

    assert.deepEqual(last, [100, 100, 100, 100]);
    await assertIdle('sync timeline');
    timeline.destroy();
    trigger.tween.destroy();
});
