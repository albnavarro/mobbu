/**
 * Due `draw` nello stesso frame su un tween con stagger (INCOERENZA 106, test/docs/INCOERENZE.md): `subscribe` esegue
 * entrambe le chiamate e l'ultima vince, `subscribeCache` teneva la prima. Se la seconda era l'ultima gli elementi
 * restavano fermi sul valore sbagliato.
 *
 * Spec: src/js/mob/mob-core/events/raf-utils/doc/ARCHITETTURA.md §6.
 */
import { advance } from '../../../infra/fake-browser.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { assertIdle, guardLoopStop, setupClock } from './helpers.js';

const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');
const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');

const HZ = 60;

/** @param {number} n */
const frames = (n) => advance((n * 1000) / HZ, HZ);

before(() => setupClock(HZ));
guardLoopStop(HZ);

const tweens = {
    sequencer: () =>
        MobTween.createSequencer({
            data: { x: 0 },
            duration: 10,
            stagger: { each: 3 },
        }).goTo({ x: 100 }, { start: 0, end: 10, ease: 'easeLinear' }),
    'scroller tween': () =>
        MobTween.createScrollerTween({
            from: { x: 0 },
            to: { x: 100 },
            duration: 10,
            ease: 'easeLinear',
            stagger: { each: 3 },
        }),
};

for (const [name, create] of Object.entries(tweens)) {
    for (const isLastDraw of [false, true]) {
        test(`${name}: due draw nello stesso frame (isLastDraw ${isLastDraw}), subscribe e subscribeCache finiscono sull'ultimo valore`, async () => {
            const tween = create();
            let direct = 0;
            const cached = [0, 0, 0];
            /** Frame in cui ogni elemento riceve l'ultimo valore. */
            const arrivals = [0, 0, 0];
            let current = 0;
            tween.subscribe((/** @type {any} */ { x }) => {
                direct = x;
            });
            for (const index of cached.keys())
                tween.subscribeCache((/** @type {any} */ { x }) => {
                    cached[index] = x;
                    arrivals[index] = current;
                });
            // Lo fanno sync timeline e scroller prima del primo `draw`.
            tween.initializeStagger();

            // `draw` non accende il loop (ARCHITETTURA di raf-utils §14 V2).
            MobCore.useFrame(() => {});
            tween.draw({ partial: 3 });
            tween.draw({ partial: 10, isLastDraw });
            for (current = 1; current <= 20; current++) await frames(1);

            assert.equal(direct, 100);
            assert.deepEqual(cached, [100, 100, 100]);
            const [first, second, third] = arrivals;
            assert.deepEqual(
                [second - first, third - second],
                [3, 3],
                'elementi sfasati di 3 frame'
            );
            await assertIdle(name);
        });
    }
}
