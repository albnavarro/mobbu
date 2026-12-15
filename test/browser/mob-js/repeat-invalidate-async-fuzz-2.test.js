/**
 * Fuzz di concorrenza su repeat e invalidate annidati. Gira NEL BROWSER.
 *
 * Componenti con funzione asincrona (il parse si ferma dentro i moduli), `beforeUpdate` asincrono su ogni modulo, e
 * aggiornamenti successivi su prop qualsiasi che arrivano a distanze casuali mentre i moduli lavorano: un modulo può
 * essere aggiornato o distrutto durante `beforeUpdate`, durante il proprio parse, tra il parse e `afterUpdate`. App e
 * controlli: `repeat-invalidate.shared.js`. ARCHITETTURA §3.2 (punti di await), I15.
 */
import { done, test, ok } from '../../infra/browser-harness.js';
import {
    componentStats,
    hookStats,
    mountInvalidateFuzz,
    runInvalidateFuzz,
} from './repeat-invalidate.shared.js';

await mountInvalidateFuzz({ asyncHooks: false, asyncComponents: true });
await runInvalidateFuzz(8174, 30, { storm: true });

await test('attese realmente avvenute', () => {
    ok(componentStats.waited > 0, 'componenti asincroni creati');
    ok(
        hookStats.before === 0,
        'nessun beforeUpdate asincrono in questa variante'
    );
});

done();
