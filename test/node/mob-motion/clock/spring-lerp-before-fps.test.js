/**
 * Spring e lerp avviati a 120Hz subito dopo l'import, prima che gli fps siano misurati (INCOERENZA 102,
 * test/docs/INCOERENZE.md). File a parte: la misura avviene una volta per processo.
 *
 * Prima il passo era `1 / fps` con `fps` ancora a 60: andavano al doppio della velocità.
 */
import { test } from 'node:test';
import { halfTimes, assertHalfTimes } from './half-time.js';

test('@120Hz subito dopo l’import, fps non ancora misurati: velocità giusta', async () => {
    assertHalfTimes(await halfTimes(() => 1000 / 120));
});
