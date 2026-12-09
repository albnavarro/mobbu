/**
 * checkEquality (usato da __skipEqual), cloneValueOrGet (update con clone), deepClone.
 *
 * Spec: JSDoc in src/js/mob/mob-core/store/check-equality.js, store-utils.js, clone-obj.js;
 * store/readme.md §__skipEqual, §Update.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEquality } from '../../../../src/js/mob/mob-core/store/check-equality.js';
import { cloneValueOrGet } from '../../../../src/js/mob/mob-core/store/store-utils.js';
import { deepClone } from '../../../../src/js/mob/mob-core/store/clone-obj.js';

test('checkEquality senza tipo / tipi primitivi: ===', () => {
    for (const type of ['UNTYPED', Number, String, Boolean, Function]) {
        assert.equal(checkEquality(type, 1, 1), true);
        assert.equal(checkEquality(type, 1, '1'), false);
        assert.equal(checkEquality(type, { a: 1 }, { a: 1 }), false);
    }
    assert.equal(
        checkEquality(Number, Number.NaN, Number.NaN),
        false,
        'NaN !== NaN'
    );
});

test('checkEquality Array: confronto per elemento, profondo sugli elementi', () => {
    for (const type of [Array, 'ARRAY']) {
        assert.equal(checkEquality(type, [1, 2], [1, 2]), true);
        assert.equal(checkEquality(type, [1, 2], [2, 1]), false);
        assert.equal(checkEquality(type, [1], [1, 2]), false);
        assert.equal(checkEquality(type, [{ a: [1] }], [{ a: [1] }]), true);
        assert.equal(checkEquality(type, [{ a: [1] }], [{ a: [2] }]), false);
    }
});

test('checkEquality Set: stessi elementi (per riferimento), ordine irrilevante', () => {
    for (const type of [Set, 'SET']) {
        assert.equal(
            checkEquality(type, new Set([1, 2]), new Set([2, 1])),
            true
        );
        assert.equal(checkEquality(type, new Set([1]), new Set([1, 2])), false);
        assert.equal(
            checkEquality(type, new Set([{ a: 1 }]), new Set([{ a: 1 }])),
            false
        );
    }
});

test('checkEquality Map: stesse chiavi e valori per riferimento (superficiale)', () => {
    const shared = { a: 1 };
    for (const type of [Map, 'MAP']) {
        assert.equal(
            checkEquality(type, new Map([['k', 1]]), new Map([['k', 1]])),
            true
        );
        assert.equal(
            checkEquality(type, new Map([['k', 1]]), new Map([['k', 2]])),
            false
        );
        assert.equal(
            checkEquality(
                type,
                new Map([['k', shared]]),
                new Map([['k', shared]])
            ),
            true
        );
        assert.equal(
            checkEquality(
                type,
                new Map([['k', { a: 1 }]]),
                new Map([['k', { a: 1 }]])
            ),
            false
        );
    }
});

test("checkEquality 'any': confronto profondo di oggetti, array, Date, RegExp, Map, Set", () => {
    const eq = (a, b) => checkEquality('ANY', a, b);
    assert.equal(
        eq({ a: { b: [1, { c: 2 }] } }, { a: { b: [1, { c: 2 }] } }),
        true
    );
    assert.equal(eq({ a: 1 }, { a: 1, b: undefined }), false);
    assert.equal(eq({ a: 1 }, { b: 1 }), false);
    assert.equal(eq([1], { 0: 1 }), false);
    assert.equal(eq(new Date(5), new Date(5)), true);
    assert.equal(eq(new Date(5), new Date(6)), false);
    assert.equal(eq(/a/g, /a/g), true);
    assert.equal(eq(/a/g, /a/i), false);
    assert.equal(
        eq(new Map([['k', { a: 1 }]]), new Map([['k', { a: 1 }]])),
        true,
        'Map profonda'
    );
    assert.equal(eq(new Set([1]), new Set([1])), true);
    assert.equal(eq(new Map(), new Set()), false);
    assert.equal(eq(null, null), true);
    assert.equal(eq(null, {}), false);
    assert.equal(eq(1, '1'), false);
});

test("checkEquality 'any': strutture circolari non vanno in loop", () => {
    const a = { name: 'x' };
    a.self = a;
    const b = { name: 'x' };
    b.self = b;
    assert.equal(checkEquality('ANY', a, b), true);
});

test('cloneValueOrGet: copia superficiale di Map, Set, oggetti, array; primitivi invariati', () => {
    const map = new Map([['k', { v: 1 }]]);
    const set = new Set([1]);
    const object = { nested: { v: 1 } };
    const array = [{ v: 1 }];

    const mapClone = cloneValueOrGet({ value: map });
    const setClone = cloneValueOrGet({ value: set });
    const objectClone = cloneValueOrGet({ value: object });
    const arrayClone = cloneValueOrGet({ value: array });

    assert.notEqual(mapClone, map);
    assert.deepEqual(mapClone, map);
    assert.equal(mapClone.get('k'), map.get('k'), 'superficiale');
    assert.notEqual(setClone, set);
    assert.deepEqual(setClone, set);
    assert.notEqual(objectClone, object);
    assert.equal(objectClone.nested, object.nested, 'superficiale');
    assert.notEqual(arrayClone, array);
    assert.equal(arrayClone[0], array[0], 'superficiale');
    assert.equal(cloneValueOrGet({ value: 5 }), 5);
});

test('deepClone: copia profonda di oggetti, array, Map, Set, Date, RegExp; funzioni per riferimento', () => {
    const fn = () => {};
    const source = {
        list: [{ a: 1 }],
        map: new Map([[{ key: 1 }, { value: 1 }]]),
        set: new Set([{ s: 1 }]),
        date: new Date(10),
        regexp: /x/gi,
        fn,
    };
    const clone = deepClone(source);

    assert.deepEqual(clone, source);
    assert.notEqual(clone.list[0], source.list[0]);
    assert.notEqual([...clone.map.values()][0], [...source.map.values()][0]);
    assert.notEqual([...clone.set][0], [...source.set][0]);
    assert.notEqual(clone.date, source.date);
    assert.notEqual(clone.regexp, source.regexp);
    assert.equal(clone.regexp.flags, 'gi');
    assert.equal(clone.fn, fn);
});

test('deepClone: riferimenti circolari e condivisi preservati', () => {
    const shared = { v: 1 };
    const source = { a: shared, b: shared };
    source.self = source;
    const clone = deepClone(source);
    assert.equal(clone.self, clone);
    assert.equal(clone.a, clone.b);
    assert.notEqual(clone.a, shared);
});

test('deepClone: prototipo, descrittori, getter e simboli preservati; primitivi invariati', () => {
    class Point {
        constructor() {
            this.x = 1;
        }
    }
    const symbol = Symbol('s');
    const source = new Point();
    Object.defineProperty(source, 'hidden', {
        value: { h: 1 },
        enumerable: false,
    });
    Object.defineProperty(source, 'double', {
        get() {
            return this.x * 2;
        },
        enumerable: true,
    });
    source[symbol] = { s: 1 };

    const clone = deepClone(source);
    assert.ok(clone instanceof Point);
    assert.deepEqual(
        Object.getOwnPropertyDescriptor(clone, 'hidden')?.enumerable,
        false
    );
    assert.notEqual(clone.hidden, source.hidden);
    assert.equal(clone.double, 2);
    assert.deepEqual(clone[symbol], { s: 1 });
    assert.notEqual(clone[symbol], source[symbol]);
    assert.equal(deepClone(5), 5);
    assert.equal(deepClone(null), null);
});
