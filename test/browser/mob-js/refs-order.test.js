/**
 * Ref con lo stesso nome dentro un repeat: `getRefs` e `getRef` seguono l'ordine del DOM al momento della lettura, non
 * quello di inserimento. Gira NEL BROWSER.
 *
 * Confrontare la posizione di due nodi (`compareDocumentPosition`) è un'operazione DOM: aggiungere ref non ne fa
 * nessuna, leggerli una per ref se sono già in ordine. Si contano i confronti, non i tempi.
 *
 * Spec: src/js/mob/mob-js/doc/ARCHITETTURA.md §6 (`setRef`).
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, eq, ok } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';

/** @type {Record<string, any>} */
let host = {};

const Host = MobJs.createComponent({
    tag: 'test-refs-host',
    component: (params) => {
        host = params;
        const { repeat, setRef } = params;

        return htmlObject({
            content: repeat({
                observe: 'items',
                key: 'id',
                render: ({ initialValue }) =>
                    htmlObject({
                        modules: setRef('item'),
                        content: [
                            String(initialValue.id),
                            // Nome presente anche in Object.prototype.
                            { tag: 'i', modules: setRef('toString') },
                        ],
                    }),
            }),
        });
    },
    state: { items: { __value: [], __type: Array } },
});

/** @param {(string | number)[]} ids */
const set = async (ids) => {
    host.setState(
        'items',
        ids.map((id) => ({ id }))
    );
    await settleQueues();
};

const refs = () =>
    host
        .getRefs()
        .item.map((/** @type {HTMLElement} */ node) => node.textContent)
        .join();

/** @param {() => Promise<void>} fn */
const countComparisons = async (fn) => {
    const { compareDocumentPosition } = Node.prototype;
    let count = 0;
    Node.prototype.compareDocumentPosition = function (other) {
        count++;
        return compareDocumentPosition.call(this, other);
    };
    try {
        await fn();
    } finally {
        Node.prototype.compareDocumentPosition = compareDocumentPosition;
    }
    return count;
};

await mountApp({
    components: [Host],
    layout: () => htmlObject({ component: Host }),
});

/** @param {number} length */
const sequence = (length) => Array.from({ length }, (_, index) => index);

await test('aggiungere ref non confronta i nodi, né il primo gruppo né i successivi', async () => {
    eq(await countComparisons(() => set(sequence(200))), 0, 'primo gruppo');
    eq(await countComparisons(() => set(sequence(300))), 0, 'altri 100');
    eq(refs(), sequence(300).join());
});

await test('leggere ref già in ordine: un confronto per ref', async () => {
    const count = await countComparisons(async () => {
        host.getRefs();
    });
    // Due nomi, 300 ref ciascuno.
    ok(count <= 2 * 300, `${count} confronti`);
});

await test('ref aggiunti in testa e nel mezzo: ordine di documento', async () => {
    // I ref dei 300 item precedenti sono staccati e mai letti: non devono entrare nell'ordinamento.
    await set([1, 2, 3]);
    await set([9, 1, 8, 2, 7, 3]);
    eq(refs(), '9,1,8,2,7,3');
    await set([9, 8, 7]);
    eq(refs(), '9,8,7');
});

await test('nome di ref uguale a una proprietà di Object.prototype', async () => {
    eq(host.getRefs().toString.length, 3);
});

await test('riordino senza ref nuovi: ordine del DOM (INCOERENZA 108)', async () => {
    await set([1, 2, 3, 4]);
    for (const ids of [
        [3, 1, 2, 4],
        [4, 3, 2, 1],
        [2, 4, 1, 3],
    ]) {
        await set(ids);
        eq(refs(), ids.join());
        eq(host.getRef().item.textContent, String(ids[0]), 'getRef: il primo');
    }
});

await test('nodo spostato da codice esterno: ordine del DOM', async () => {
    await set([1, 2, 3]);
    const [first] = host.getRefs().item;
    first.parentNode.append(first);
    eq(refs(), '2,3,1');
});

done();
