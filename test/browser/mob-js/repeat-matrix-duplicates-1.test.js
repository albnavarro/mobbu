/**
 * repeat, matrice di dati: partenze CON key duplicate × ogni operazione (shuffle, aggiunte, rimozioni, misti), con e
 * senza key, su tutte le varianti e i moduli. Con key si renderizza la prima voce per ogni key. Gira NEL BROWSER.
 *
 * App, operazioni e controlli: `repeat-matrix.shared.js`.
 */
import { done } from '../../infra/browser-harness.js';
import { mountMatrix, runMatrix } from './repeat-matrix.shared.js';

await mountMatrix();
await runMatrix(['doppioni adiacenti', 'doppioni sparsi'], 2);

done();
