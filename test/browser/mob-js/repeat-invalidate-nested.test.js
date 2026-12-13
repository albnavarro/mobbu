/**
 * Invalidate dentro l'item di un repeat, passi deterministici. Gira NEL BROWSER.
 *
 * INCOERENZA 64 (test/docs/INCOERENZE.md), trovata da `repeat-invalidate-fuzz-*.test.js`: quando un invalidate dentro
 * l'item di un repeat si ricostruisce da solo (cambia la prop osservata dall'invalidate, non quella del repeat), i
 * componenti nuovi nascevano senza il contesto del repeat (`setRepeatAttribute` è chiamato solo dal render del
 * repeat): `bindProps`/`bindEvents` ricevevano `{}`/`-1` e, se erano gli unici componenti dell'item, il repeat perdeva
 * traccia dell'item (0 `componentChildren`, 0 `nativeDOMChildren`). All'aggiornamento successivo della lista righe
 * perse, invalidate staccati dal DOM e componenti mai distrutti. Correzione: il repeat dà agli invalidate dell'item il
 * contesto (`repeatContext` in `invalidateInstancesMap`), l'invalidate lo usa al re-render e lo passa agli invalidate
 * annidati.
 *
 * App e controlli: `repeat-invalidate.shared.js` (ogni passo controlla stato interno, testo, nodi ricostruiti o
 * conservati, argomenti di bindProps e click).
 */
import { done, test } from '../../infra/browser-harness.js';
import { list } from './repeat-matrix.shared.js';
import { apply, mountInvalidateFuzz } from './repeat-invalidate.shared.js';

await mountInvalidateFuzz();

await test('partenza', () => apply('partenza', [{ items: list('a b c') }]));

await test('cambia solo il modo: invalidate degli item ricostruiti con il contesto del repeat', () =>
    apply('modo m2', [{ mode: 'm2' }]));

await test('dopo il re-render dell’invalidate: riordino', () =>
    apply('riordino', [{ items: list('c a b') }]));

await test('dopo il re-render dell’invalidate: rimozione e aggiunta', () =>
    apply('rimozione e aggiunta', [{ items: list('a x c') }]));

await test('modo e items nello stesso tick', () =>
    apply('modo + items', [{ mode: 'm3' }, { items: list('x c y a') }]));

await test('items e modo nello stesso tick', () =>
    apply('items + modo', [{ items: list('y a') }, { mode: 'm1' }]));

await test('modo e gruppi nello stesso tick, poi svuota e ripopola', async () => {
    await apply('modo + gruppi', [
        { mode: 'm2' },
        { groups: [{ id: 'g2' }, { id: 'g3' }] },
    ]);
    await apply('svuota', [{ items: [] }]);
    await apply('modo a lista vuota', [{ mode: 'm3' }]);
    await apply('ripopola', [{ items: list('a b') }]);
});

// L'invalidate annidato (su `groups`, dentro quello su `mode`) rinasce a ogni re-render del padre, fuori dal render del
// repeat: riceve il contesto dell'item dal padre e lo usa quando poi si ricostruisce da solo.
await test('invalidate annidato in un invalidate: modo, poi solo gruppi, poi riordino', async () => {
    await apply('modo m1', [{ mode: 'm1' }]);
    await apply('solo gruppi', [{ groups: [{ id: 'g3' }, { id: 'g4' }] }]);
    await apply('riordino', [{ items: list('b c a') }]);
    await apply('solo gruppi dopo il riordino', [{ groups: [{ id: 'g4' }] }]);
});

done();
