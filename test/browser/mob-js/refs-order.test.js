/**
 * Ref con lo stesso nome dentro un repeat: ordine di documento e numero di ordinamenti. Gira NEL BROWSER.
 *
 * Confrontare la posizione di due nodi (`compareDocumentPosition`) è un'operazione DOM: i ref nuovi arrivano già in
 * ordine da `querySelectorAll`, si ordina una volta per gruppo e solo se il componente ha già ref con quel nome.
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

await test('primo gruppo di ref: in ordine, senza confronti tra nodi', async () => {
    const ids = Array.from({ length: 200 }, (_, index) => index);
    eq(await countComparisons(() => set(ids)), 0);
    eq(refs(), ids.join());
});

await test('ref aggiunti a quelli presenti: un solo ordinamento per gruppo', async () => {
    const ids = Array.from({ length: 300 }, (_, index) => index);
    const count = await countComparisons(() => set(ids));
    eq(refs(), ids.join());
    // Due nomi, 300 ref ciascuno: molto sotto un ordinamento per ref aggiunto (100 × 300 per nome).
    ok(count < 2 * 300 * 10, `${count} confronti`);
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

await test(
    'riordino senza ref nuovi: ordine di documento',
    async () => {
        await set([1, 2, 3]);
        await set([3, 1, 2]);
        eq(refs(), '3,1,2');
    },
    {
        todo: 'INCOERENZA 108 (test/docs/INCOERENZE.md): getRefs conserva il vecchio ordine se un repeat riordina i nodi senza aggiungerne',
    }
);

done();
