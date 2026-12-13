/**
 * Fuzz di repeat e invalidate annidati con `beforeUpdate` asincrono e `afterUpdate` su ogni modulo. Gira NEL BROWSER.
 *
 * Durante l'attesa di `beforeUpdate` un modulo può essere distrutto da un altro, e un secondo aggiornamento può
 * arrivare su un'altra prop. App e controlli: `repeat-invalidate.shared.js`.
 */
import { done, test, ok } from '../../infra/browser-harness.js';
import {
    hookStats,
    mountInvalidateFuzz,
    runInvalidateFuzz,
} from './repeat-invalidate.shared.js';

await mountInvalidateFuzz({ asyncHooks: true });
await runInvalidateFuzz(19316, 50, { late: true });

await test('i callback sono stati chiamati', () => {
    ok(hookStats.before > 0, 'beforeUpdate chiamato');
    ok(hookStats.after > 0, 'afterUpdate chiamato');
});

done();
