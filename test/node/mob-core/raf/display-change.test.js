/**
 * Lo schermo cambia frequenza (altro monitor, risparmio energetico): il riferimento dei segnali di calo sale, non scende
 * mai. Dai frame un passaggio da 120 a 60Hz non si distingue da un carico regolare, e il calo ha la precedenza: a 60Hz i
 * segnali restano alzati. Limite voluto (INCOERENZA 103, test/docs/INCOERENZE.md).
 *
 * Spec: src/js/mob/mob-core/events/raf-utils/doc/ARCHITETTURA.md §8.3, §14 V1.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MobCore, frames, startLoop } from './slowdown-signals.shared.js';

const signals = () => [
    MobCore.shouldMakeSomething(),
    MobCore.mustMakeSomething(),
];

test('da 60 a 120Hz il riferimento sale; tornati a 60 i segnali restano alzati, di nuovo a 120 si abbassano', async () => {
    const stop = await startLoop(60);
    assert.deepEqual(signals(), [false, false], 'fluido a 60Hz');

    await frames(3000, [1000 / 120]);
    assert.deepEqual(signals(), [false, false], 'fluido a 120Hz');

    await frames(12_000, [1000 / 60]);
    assert.deepEqual(signals(), [true, true], 'a 60Hz dopo 120Hz');

    await frames(6000, [1000 / 120]);
    assert.deepEqual(signals(), [false, false], 'di nuovo a 120Hz');
    await stop();
});
