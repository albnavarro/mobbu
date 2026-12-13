/**
 * Repeat e invalidate annidati, sequenza casuale deterministica (seed fisso): item con invalidate su `mode` e su
 * `items`, invalidate con repeat, repeat → invalidate → repeat; operazioni su `items`, gruppi, modo e più `setState`
 * nello stesso tick. Gira NEL BROWSER.
 *
 * App, controlli e sequenza: `repeat-invalidate.shared.js` (`runInvalidateFuzz`).
 */
import { done } from '../../infra/browser-harness.js';
import {
    mountInvalidateFuzz,
    runInvalidateFuzz,
} from './repeat-invalidate.shared.js';

await mountInvalidateFuzz();
await runInvalidateFuzz(37488, 80);

done();
