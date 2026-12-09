/**
 * LinkedList (MobCore.useLinkedList).
 *
 * Spec: JSDoc in src/js/mob/mob-core/data-set/linked-list/index.js.
 * Ogni test verifica anche la coerenza dei collegamenti: lettura in avanti (`toArray`) e all'indietro
 * (`toArrayReverse`) devono coincidere, e `size` deve corrispondere.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LinkedList } from '../../../../src/js/mob/mob-core/data-set/linked-list/index.js';

/**
 * @param {LinkedList} list
 * @param {any[]} expected
 */
const assertList = (list, expected) => {
    assert.deepEqual(list.toArray(), expected, 'avanti');
    assert.deepEqual(
        list.toArrayReverse(),
        [...expected].reverse(),
        'indietro'
    );
    assert.equal(list.size, expected.length, 'size');
    assert.equal(list.first?.data, expected[0], 'first');
    assert.equal(list.last?.data, expected.at(-1), 'last');
    if (list.first) assert.equal(list.first.prev, null);
    if (list.last) assert.equal(list.last.next, null);
};

/** @param {any[]} items */
const listOf = (items) => {
    const list = new LinkedList();
    for (const item of items) list.addLast(item);
    return list;
};

/**
 * @param {LinkedList} list
 * @param {any} data
 */
const nodeOf = (list, data) => list.find((node) => node.data === data);

test('lista vuota', () => {
    const list = new LinkedList();
    assertList(list, []);
    assert.equal(list.first, null);
    assert.equal(list.last, null);
});

test('addLast / addFirst, concatenabili', () => {
    const list = new LinkedList();
    list.addLast(2).addLast(3).addFirst(1).addFirst(0);
    assertList(list, [0, 1, 2, 3]);
});

test('removeFirst / removeLast, anche fino a lista vuota e oltre', () => {
    const list = listOf([1, 2, 3]);
    list.removeFirst();
    assertList(list, [2, 3]);
    list.removeLast();
    assertList(list, [2]);
    list.removeLast();
    assertList(list, []);
    list.removeFirst().removeLast();
    assertList(list, []);
});

test('removeNode: in mezzo, testa, coda; il nodo rimosso viene svuotato', () => {
    const list = listOf([1, 2, 3, 4]);
    const middle = nodeOf(list, 2);
    list.removeNode(middle);
    assertList(list, [1, 3, 4]);
    assert.equal(middle?.data, null);
    assert.equal(middle?.next, null);
    list.removeNode(list.first);
    assertList(list, [3, 4]);
    list.removeNode(list.last);
    assertList(list, [3]);
});

test('removeNode / insert / move con un nodo di un’altra lista: ignorati', () => {
    const list = listOf([1, 2]);
    const other = listOf([9]);
    list.removeNode(other.first);
    list.insertAfter(other.first, 5);
    list.insertBefore(other.first, 5);
    list.moveAfter(other.first, list.first);
    list.swap(other.first, list.first);
    list.removeNode(undefined);
    assertList(list, [1, 2]);
    assertList(other, [9]);
});

test('insertAfter / insertBefore: in mezzo, dopo la coda, prima della testa', () => {
    const list = listOf([1, 3]);
    list.insertAfter(list.first, 2);
    assertList(list, [1, 2, 3]);
    list.insertAfter(list.last, 4);
    assertList(list, [1, 2, 3, 4]);
    list.insertBefore(list.first, 0);
    assertList(list, [0, 1, 2, 3, 4]);
    list.insertBefore(nodeOf(list, 3), 2.5);
    assertList(list, [0, 1, 2, 2.5, 3, 4]);
});

test('moveAfter / moveBefore: tutte le combinazioni testa/coda/mezzo', () => {
    const cases = [
        { move: 'moveAfter', node: 1, target: 4, expected: [2, 3, 4, 1] },
        { move: 'moveAfter', node: 4, target: 1, expected: [1, 4, 2, 3] },
        { move: 'moveAfter', node: 2, target: 3, expected: [1, 3, 2, 4] },
        { move: 'moveAfter', node: 3, target: 1, expected: [1, 3, 2, 4] },
        { move: 'moveBefore', node: 4, target: 1, expected: [4, 1, 2, 3] },
        { move: 'moveBefore', node: 1, target: 4, expected: [2, 3, 1, 4] },
        { move: 'moveBefore', node: 3, target: 2, expected: [1, 3, 2, 4] },
        { move: 'moveBefore', node: 2, target: 4, expected: [1, 3, 2, 4] },
        {
            move: 'moveAfter',
            node: 2,
            target: 1,
            expected: [1, 2, 3, 4],
            note: 'già in posizione',
        },
        {
            move: 'moveBefore',
            node: 1,
            target: 2,
            expected: [1, 2, 3, 4],
            note: 'già in posizione',
        },
        {
            move: 'moveAfter',
            node: 2,
            target: 2,
            expected: [1, 2, 3, 4],
            note: 'su sé stesso',
        },
    ];
    for (const { move, node, target, expected } of cases) {
        const list = listOf([1, 2, 3, 4]);
        list[move](nodeOf(list, node), nodeOf(list, target));
        assertList(list, expected);
    }
});

test('swap: adiacenti (in entrambi gli ordini), distanti, con testa e coda', () => {
    const cases = [
        { a: 1, b: 2, expected: [2, 1, 3, 4] },
        { a: 2, b: 1, expected: [2, 1, 3, 4] },
        { a: 3, b: 4, expected: [1, 2, 4, 3] },
        { a: 1, b: 4, expected: [4, 2, 3, 1] },
        { a: 4, b: 1, expected: [4, 2, 3, 1] },
        { a: 2, b: 4, expected: [1, 4, 3, 2] },
        { a: 2, b: 2, expected: [1, 2, 3, 4] },
    ];
    for (const { a, b, expected } of cases) {
        const list = listOf([1, 2, 3, 4]);
        list.swap(nodeOf(list, a), nodeOf(list, b));
        assertList(list, expected);
    }
});

test('find restituisce il primo nodo che soddisfa il callback, undefined se nessuno', () => {
    const list = listOf([1, 2, 3, 4]);
    assert.equal(list.find((node) => node.data > 2)?.data, 3);
    assert.equal(
        list.find(() => false),
        undefined
    );
});

test('filter e map: nuova lista, callback (nodo, indice), originale intatta', () => {
    const list = listOf([1, 2, 3, 4]);
    const indexes = [];
    const even = list.filter((node, index) => {
        indexes.push(index);
        return node.data % 2 === 0;
    });
    const doubled = list.map((node) => node.data * 2);
    assertList(even, [2, 4]);
    assertList(doubled, [2, 4, 6, 8]);
    assertList(list, [1, 2, 3, 4]);
    assert.deepEqual(indexes, [0, 1, 2, 3]);
});

test('iterabile con for…of (nodi)', () => {
    const list = listOf(['a', 'b']);
    assert.deepEqual(
        [...list].map((node) => node.data),
        ['a', 'b']
    );
});

test('traverse / traverseReverse e versioni async (attendono in sequenza)', async () => {
    const list = listOf([1, 2, 3]);
    const forward = [];
    const backward = [];
    list.traverse((node) => forward.push(node.data));
    list.traverseReverse((node) => backward.push(node.data));
    assert.deepEqual(forward, [1, 2, 3]);
    assert.deepEqual(backward, [3, 2, 1]);

    const order = [];
    await list.traverseAsync(async (node) => {
        await new Promise((resolve) => setTimeout(resolve, 3 - node.data));
        order.push(node.data);
    });
    await list.traverseReverseAsync(async (node) => {
        await Promise.resolve();
        order.push(-node.data);
    });
    assert.deepEqual(order, [1, 2, 3, -3, -2, -1]);
});

test('execute / executeAsync ricevono la lista e la restituiscono', async () => {
    const list = listOf([1]);
    assert.equal(
        list.execute((self) => self.addLast(2)),
        list
    );
    assert.equal(
        await list.executeAsync(async (self) => self.addLast(3)),
        list
    );
    assertList(list, [1, 2, 3]);
});

test('reverse', () => {
    const list = listOf([1, 2, 3]);
    list.reverse();
    assertList(list, [3, 2, 1]);
    const empty = new LinkedList().reverse();
    assertList(empty, []);
});

test('clear: lista vuota, nodi svuotati, la lista resta utilizzabile', () => {
    const list = listOf([1, 2, 3]);
    const first = list.first;
    list.clear();
    assertList(list, []);
    assert.equal(first?.data, null);
    list.addLast(5);
    assertList(list, [5]);
});

test('print scrive l’array in console e restituisce la lista', (t) => {
    const log = t.mock.method(console, 'log', () => {});
    const list = listOf([1, 2]);
    assert.equal(list.print(), list);
    assert.deepEqual(log.mock.calls[0].arguments, [[1, 2]]);
});

// INCOERENZA 5 (src/js/todo/test-concept/INCOERENZE.md), corretta il 2026-12-09: i nodi rimossi escono da #nodes.

test('un nodo rimosso (removeNode, removeFirst, removeLast, clear) non appartiene più alla lista', () => {
    for (const remove of [
        (list) => {
            const node = nodeOf(list, 2);
            list.removeNode(node);
            return { node, expected: [1, 3] };
        },
        (list) => {
            const node = list.first;
            list.removeFirst();
            return { node, expected: [2, 3] };
        },
        (list) => {
            const node = list.last;
            list.removeLast();
            return { node, expected: [1, 2] };
        },
        (list) => {
            const node = list.first;
            list.clear();
            return { node, expected: [] };
        },
    ]) {
        const list = listOf([1, 2, 3]);
        const { node, expected } = remove(list);
        const target = list.first;

        list.removeNode(node);
        list.insertAfter(node, 9);
        list.insertBefore(node, 9);
        if (target) {
            list.moveAfter(node, target);
            list.moveBefore(target, node);
            list.swap(node, target);
        }
        assertList(list, expected);
    }
});
