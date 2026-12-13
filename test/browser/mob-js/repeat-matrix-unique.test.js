/**
 * repeat, matrice di dati: partenze SENZA key duplicate × ogni operazione (shuffle, aggiunte, rimozioni, misti), con
 * e senza key, su tutte le varianti e i moduli. Gira NEL BROWSER.
 *
 * App, operazioni e controlli: `repeat-matrix.shared.js`.
 */
import { done } from '../../infra/browser-harness.js';
import { mountMatrix, runMatrix } from './repeat-matrix.shared.js';

await mountMatrix();
await runMatrix(['vuota', 'una voce', 'tre uniche', 'sei uniche'], 1);

done();
