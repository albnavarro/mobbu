/**
 * repeat, sequenza casuale deterministica (seed fisso): operazioni della matrice in catena, key da un piccolo insieme,
 * gruppi del repeat esterno, più `setState` nello stesso tick. Gira NEL BROWSER.
 *
 * App, operazioni e controlli: `repeat-matrix.shared.js` (`runFuzz`).
 */
import { done } from '../../infra/browser-harness.js';
import { mountMatrix, runFuzz } from './repeat-matrix.shared.js';

await mountMatrix();
await runFuzz(20269132, 40);

done();
