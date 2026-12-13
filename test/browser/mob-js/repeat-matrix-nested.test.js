/**
 * repeat annidati, aggiornamenti nello stesso tick: `items` (osservato dai repeat interni di ogni gruppo) e `groups`
 * (repeat esterno con key). Gira NEL BROWSER.
 *
 * INCOERENZA 63 (test/docs/INCOERENZE.md, corretta), trovata dalla sequenza casuale (`repeat-matrix-fuzz-*.test.js`):
 * con un `setState('items')` che AGGIUNGE voci seguito nello stesso tick da un `setState('groups')`, il repeat esterno
 * re-inseriva il nodo di un gruppo esistente mentre il parse stava ancora creando il componente nuovo del repeat
 * interno. Il placeholder, già preso dal parse ma ancora nel DOM, tornava in coda (`connectedCallback`) e il
 * componente veniva registrato due volte con lo stesso id in `componentChildren`. Ogni caso controlla anche il passo
 * successivo: lo stato lasciato dal tick non deve sporcare l'aggiornamento dopo.
 *
 * App e controlli: `repeat-matrix.shared.js`.
 */
import { done, test } from '../../infra/browser-harness.js';
import { apply, list, mountMatrix } from './repeat-matrix.shared.js';

/** @param {string} ids */
const groups = (ids) => ids.split(' ').map((id) => ({ id }));

/**
 * @param {string} name
 * @param {() => { items?: any[]; groups?: { id: string }[] }[]} getUpdates
 */
const sameTick = (name, getUpdates) =>
    test(name, async () => {
        await apply(`${name}: partenza (groups)`, [
            { groups: groups('g1 g2') },
        ]);
        await apply(`${name}: partenza (items)`, [{ items: list('a b c') }]);
        await apply(name, getUpdates());
        await apply(`${name}: passo successivo`, [{ items: list('x y') }]);
    });

await mountMatrix();

await sameTick(
    'stesso tick: prima groups (aggiunta), poi items (aggiunta)',
    () => [{ groups: groups('g1 g2 g3') }, { items: list('a b x c') }]
);

await sameTick(
    'stesso tick: items (rimescolata), poi groups (aggiunta)',
    () => [{ items: list('c b a') }, { groups: groups('g1 g2 g3') }]
);

await sameTick('stesso tick: items (rimozione), poi groups (aggiunta)', () => [
    { items: list('a b') },
    { groups: groups('g1 g2 g3') },
]);

await sameTick('stesso tick: items (aggiunta), poi groups (aggiunta)', () => [
    { items: list('a b x c') },
    { groups: groups('g1 g2 g3') },
]);

await sameTick(
    'stesso tick: items (aggiunta di una key duplicata), poi groups (aggiunta)',
    () => [{ items: list('a b c c') }, { groups: groups('g1 g2 g3') }]
);

await sameTick('stesso tick: items (aggiunta), poi groups (rimozione)', () => [
    { items: list('a b x c') },
    { groups: groups('g1') },
]);

await sameTick(
    'stesso tick: items (aggiunta), poi groups (rimescolati)',
    () => [{ items: list('a b x c') }, { groups: groups('g2 g1') }]
);

await sameTick(
    'stesso tick: items (aggiunta), groups (aggiunta), items scartato dal freeze',
    () => [
        { items: list('a b x c') },
        { groups: groups('g3 g1 g2') },
        { items: list('z') },
    ]
);

done();
