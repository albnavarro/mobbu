/**
 * Dichiarazione e lettura delle prop.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Initialization, §Get, §Get props), docs/data/mob-core/store.json.
 * Codice: store/inizialize-instance.js, store-utils.js, store-set.js (setProp), store-type.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { captureConsole } from './helpers.js';

test('prop semplici: get() e getProp()', () => {
    const store = mobStore({ count: 1, label: 'a', list: [1, 2] });
    assert.deepEqual(store.get(), { count: 1, label: 'a', list: [1, 2] });
    assert.equal(store.getProp('count'), 1);
    assert.deepEqual(store.getProp('list'), [1, 2]);
    store.destroy();
});

test('prop avanzata: si legge __value', () => {
    const store = mobStore({ count: { __value: 5, __type: Number } });
    assert.equal(store.getProp('count'), 5);
    store.destroy();
});

test('senza prefisso __ un oggetto { value, type } è un gruppo, non una prop avanzata', () => {
    const store = mobStore({ count: { value: 5, type: 'x' } });
    assert.deepEqual(store.getProp('count'), { value: 5, type: 'x' });
    store.destroy();
});

test('oggetto annidato (gruppo): ogni chiave può essere semplice o avanzata', () => {
    const store = mobStore({
        position: { x: 1, y: { __value: 2, __type: Number } },
    });
    assert.deepEqual(store.getProp('position'), { x: 1, y: 2 });
    store.destroy();
});

test('gruppo con un oggetto al terzo livello: dato aggiunto, validation false, warning di profondità', (t) => {
    const warnings = captureConsole(t);
    for (const value of [{ deep: 1 }, { deep: { deeper: 1 } }]) {
        const store = mobStore({ group: { inner: value, ok: 1 } });
        assert.deepEqual(store.getProp('group'), { inner: value, ok: 1 });
        assert.equal(store.getValidation().group.inner, false);
        assert.equal(store.getValidation().group.ok, true);
        store.destroy();
    }
    assert.ok(warnings.some((w) => w.includes('depth of up to 2 levels')));
});

test('getProp di una prop inesistente: undefined + warning', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0 });
    assert.equal(store.getProp('missing'), undefined);
    assert.ok(warnings.some((w) => w.includes('store.missing not exist')));
    store.destroy();
});

const TYPES = [
    { type: Number, ok: 1, ko: '1' },
    { type: String, ok: 'a', ko: 1 },
    { type: Boolean, ok: true, ko: 0 },
    { type: Array, ok: [1], ko: 'a' },
    { type: Function, ok: () => {}, ko: 'fn' },
    { type: Map, ok: new Map([[1, 1]]), ko: [] },
    { type: Set, ok: new Set([1]), ko: [] },
];

for (const { type, ok, ko } of TYPES) {
    for (const declared of [type, type.name, type.name.toLowerCase()]) {
        const label =
            typeof declared === 'string' ? `'${declared}'` : type.name;

        test(`__type ${label}: accetta il tipo giusto, rifiuta quello sbagliato con warning`, (t) => {
            const warnings = captureConsole(t);
            const initial = type === Function ? () => 'initial' : new type();
            const store = mobStore({
                prop: { __value: initial, __type: declared },
            });
            const calls = [];
            store.watch('prop', (value) => calls.push(value));

            store.set('prop', ok);
            assert.equal(store.getProp('prop'), ok);

            store.set('prop', ko);
            assert.equal(store.getProp('prop'), ok, 'valore invariato');
            assert.deepEqual(
                calls,
                [ok],
                'nessun watch per il valore rifiutato'
            );
            assert.ok(
                warnings.some((w) => w.includes(`is not a ${type.name}`))
            );
            store.destroy();
        });
    }
}

test('__type Number rifiuta NaN e Infinity', (t) => {
    captureConsole(t);
    const store = mobStore({ n: { __value: 0, __type: Number } });
    store.set('n', Number.NaN);
    store.set('n', Infinity);
    assert.equal(store.getProp('n'), 0);
    store.destroy();
});

test("__type 'any': accetta qualunque valore, anche oggetti profondi, e li sostituisce senza merge", () => {
    const store = mobStore({
        data: { __value: { a: 1, b: { c: 2 } }, __type: 'any' },
    });
    store.set('data', { a: 3 });
    assert.deepEqual(store.getProp('data'), { a: 3 });
    store.set('data', 'string');
    assert.equal(store.getProp('data'), 'string');
    store.set('data', { deep: { deeper: { deepest: 1 } } });
    assert.deepEqual(store.getProp('data'), {
        deep: { deeper: { deepest: 1 } },
    });
    store.destroy();
});

test("__type Object non equivale ad 'any': si comporta come un gruppo (merge) e avvisa di usare 'any'", (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        data: { __value: { a: 1, b: 2 }, __type: Object },
    });
    // Warning dedicato in dichiarazione (INCOERENZE 50 e 52), nessun warning a ogni scrittura.
    assert.ok(
        warnings.some((w) =>
            w.includes("has an object as __value without __type 'any'")
        )
    );
    warnings.length = 0;
    store.set('data', { a: 3 });
    assert.deepEqual(store.getProp('data'), { a: 3, b: 2 });
    assert.deepEqual(warnings, []);
    store.destroy();
});

test('prop senza __type: qualunque valore non-oggetto è accettato', () => {
    const store = mobStore({ prop: 0 });
    store.set('prop', 'string');
    assert.equal(store.getProp('prop'), 'string');
    store.set('prop', [1]);
    assert.deepEqual(store.getProp('prop'), [1]);
    store.destroy();
});

test('prop non-any: un oggetto come valore viene rifiutato', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ prop: 0 });
    store.set('prop', { a: 1 });
    assert.equal(store.getProp('prop'), 0);
    assert.ok(warnings.some((w) => w.includes("doesn't allow objects")));
    store.destroy();
});

test('__transform riceve (nuovo, vecchio) ed è applicato prima della validazione', () => {
    /** @type {number[][]} */
    const args = [];
    const store = mobStore({
        count: {
            __value: 1,
            __type: Number,
            __transform: (value, oldValue) => {
                args.push([value, oldValue]);
                return value * 2;
            },
            __validate: (value) => value < 10,
            __strict: true,
        },
    });

    store.set('count', 4);
    assert.equal(store.getProp('count'), 8, 'trasformato');
    store.set('count', 6);
    assert.equal(store.getProp('count'), 8, '12 non passa la validazione');
    assert.deepEqual(args, [
        [4, 1],
        [6, 8],
    ]);
    store.destroy();
});

test('__transform non è applicato al valore iniziale', () => {
    const store = mobStore({
        count: { __value: 3, __transform: (value) => value * 2 },
    });
    assert.equal(store.getProp('count'), 3);
    store.destroy();
});

test('__validate non-strict: valore aggiornato, validation passata al watch e leggibile con getValidation', (t) => {
    captureConsole(t); // 1 > 1 fallisce già alla dichiarazione
    const store = mobStore({
        count: {
            __value: 1,
            __validate: (value, oldValue) => value > oldValue,
        },
    });
    const calls = [];
    store.watch('count', (value, oldValue, validation) =>
        calls.push([value, oldValue, validation])
    );

    store.set('count', 0);
    assert.equal(store.getProp('count'), 0);
    assert.equal(store.getValidation().count, false);

    store.set('count', 5);
    assert.equal(store.getValidation().count, true);

    assert.deepEqual(calls, [
        [0, 1, false],
        [5, 0, true],
    ]);
    store.destroy();
});

test('__validate fallita alla dichiarazione: warning, il valore è comunque impostato anche con __strict', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        count: {
            __value: 0,
            __validate: (value) => value > 0,
            __strict: true,
        },
    });
    assert.equal(store.getProp('count'), 0);
    assert.ok(
        warnings.some((w) => w.includes('fail validation during definition'))
    );
    store.destroy();
});

test('__strict: la validazione fallita blocca aggiornamento e watch', () => {
    const store = mobStore({
        count: {
            __value: 1,
            __type: Number,
            __validate: (value) => value > 0,
            __strict: true,
        },
    });
    let calls = 0;
    store.watch('count', () => calls++);
    store.set('count', -3);
    assert.equal(store.getProp('count'), 1);
    assert.equal(calls, 0);
    store.set('count', 3);
    assert.equal(store.getProp('count'), 3);
    assert.equal(calls, 1);
    store.destroy();
});

test('__skipEqual default true: stesso valore → nessun watch', () => {
    const store = mobStore({ count: 1 });
    let calls = 0;
    store.watch('count', () => calls++);
    store.set('count', 1);
    assert.equal(calls, 0);
    store.destroy();
});

test('__skipEqual false: stesso valore → watch', () => {
    const store = mobStore({ count: { __value: 1, __skipEqual: false } });
    let calls = 0;
    store.watch('count', () => calls++);
    store.set('count', 1);
    assert.equal(calls, 1);
    store.destroy();
});

test('__skipEqual con Array confronta il contenuto, non il riferimento', () => {
    const store = mobStore({ list: { __value: [1, 2], __type: Array } });
    let calls = 0;
    store.watch('list', () => calls++);
    store.set('list', [1, 2]);
    assert.equal(calls, 0);
    store.set('list', [1, 3]);
    assert.equal(calls, 1);
    store.destroy();
});

test("__skipEqual con 'any' confronta in profondità", () => {
    const store = mobStore({
        data: { __value: { a: { b: 1 } }, __type: 'any' },
    });
    let calls = 0;
    store.watch('data', () => calls++);
    store.set('data', { a: { b: 1 } });
    assert.equal(calls, 0);
    store.set('data', { a: { b: 2 } });
    assert.equal(calls, 1);
    store.destroy();
});

test('tipo sbagliato senza __strict: warning, valore invariato, nessun watch', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: { __value: 0, __type: Number } });
    let calls = 0;
    store.watch('count', () => calls++);
    store.set('count', 'a');
    assert.equal(store.getProp('count'), 0);
    assert.equal(calls, 0);
    assert.equal(warnings.length, 1);
    store.destroy();
});

// Tipo sbagliato alla dichiarazione (INCOERENZA 55): come la profondità (voce 3), dato già nello store, warning,
// validation `false` sulla chiave sbagliata senza chiamare la sua __validate, chiavi valide validate normalmente.

test('tipo sbagliato alla dichiarazione su prop singola: valore nello store, warning, validation false, nessuna validate', (t) => {
    const warnings = captureConsole(t);
    let calls = 0;
    const store = mobStore({
        n: {
            __value: 'a',
            __type: Number,
            __validate: () => {
                calls++;
                return true;
            },
            __strict: true,
        },
    });
    assert.equal(store.getProp('n'), 'a');
    assert.equal(store.getValidation().n, false);
    assert.equal(calls, 0);
    assert.ok(warnings.some((w) => w.includes('a is not a Number')));
    store.destroy();
});

test('tipo sbagliato alla dichiarazione in un gruppo: false sulla chiave, le altre validate, nessuna validate sulla chiave sbagliata', (t) => {
    const warnings = captureConsole(t);
    /** @type {string[]} */
    const validated = [];
    const store = mobStore({
        g: {
            x: {
                __value: 'a',
                __type: Number,
                __validate: () => {
                    validated.push('x');
                    return true;
                },
            },
            y: {
                __value: 1,
                __validate: (v) => {
                    validated.push('y');
                    return v > 5;
                },
            },
            z: 0,
        },
    });
    assert.deepEqual(store.getProp('g'), { x: 'a', y: 1, z: 0 });
    assert.deepEqual(store.getValidation().g, { x: false, y: false, z: true });
    assert.deepEqual(validated, ['y']);
    assert.ok(
        warnings.some((w) => w.includes('g.x propierties: a is not a Number'))
    );
    assert.ok(
        warnings.some((w) =>
            w.includes('property g fail validation during definition')
        ),
        'la validate fallita di y è segnalata'
    );
    store.destroy();
});

test('tipo sbagliato alla dichiarazione su tutte le chiavi di un gruppo: validation false su ognuna', (t) => {
    captureConsole(t);
    const store = mobStore({
        g: {
            x: { __value: 'a', __type: Number },
            y: { __value: 1, __type: String },
        },
    });
    assert.deepEqual(store.getValidation().g, { x: false, y: false });
    store.destroy();
});

test('tipo e profondità sbagliati alla dichiarazione nello stesso gruppo: false su entrambe, validate non chiamate', (t) => {
    captureConsole(t);
    let calls = 0;
    const store = mobStore({
        g: {
            typed: { __value: 'a', __type: Number },
            inner: { deep: 1 },
            ok: {
                __value: 1,
                __validate: () => {
                    calls++;
                    return true;
                },
            },
        },
    });
    assert.deepEqual(store.getValidation().g, {
        typed: false,
        inner: false,
        ok: true,
    });
    assert.equal(calls, 1);
    store.destroy();
});

test('tipo sbagliato alla dichiarazione: il primo watch riceve la validation completa del gruppo', (t) => {
    captureConsole(t);
    const store = mobStore({
        g: { x: { __value: 'a', __type: Number }, y: 0 },
    });
    /** @type {any[]} */
    const validations = [];
    store.watch('g', (_value, _oldValue, validation) =>
        validations.push(validation)
    );
    store.set('g', { y: 1 });
    assert.deepEqual(validations, [{ x: false, y: true }]);

    store.set('g', { x: 3 });
    assert.deepEqual(store.getValidation().g, { x: true, y: true });
    store.destroy();
});

// INCOERENZA 90 (test/docs/INCOERENZE.md): `async` e generatori sono funzioni.
for (const [name, fn] of /** @type {[string, any][]} */ ([
    ['async', async () => {}],
    ['generatore', function* () {}],
    ['async generatore', async function* () {}],
])) {
    test(`__type Function accetta una funzione ${name}: iniziale, set, chiave di un gruppo`, (t) => {
        const warnings = captureConsole(t);
        const store = mobStore({
            initial: { __value: fn, __type: Function },
            p: { __value: () => {}, __type: Function },
            g: { p: { __value: () => {}, __type: 'Function' } },
        });
        assert.equal(store.getValidation().initial, true);
        let calls = 0;
        store.watch('p', () => calls++);
        store.set('p', fn);
        store.set('g', { p: fn });
        assert.equal(store.getProp('p'), fn);
        assert.equal(store.getProp('g').p, fn);
        assert.equal(calls, 1);
        assert.equal(warnings.length, 0);
        store.destroy();
    });
}

// __type Element/HTMLElement/NodeList: in browser, test/browser/mob-core/store-dom-types.test.js.

/**
 * INCOERENZA 98 (test/docs/INCOERENZE.md): la forma breve con un oggetto è sempre un gruppo, anche per un'istanza.
 */
test('istanza di classe in forma breve: letta come gruppo, un warning che indica __value e any', (t) => {
    const warnings = captureConsole(t);
    class Foo {
        value = 1;
        #secret = 2;
        hello() {
            return this.#secret;
        }
    }

    const store = mobStore({ p: new Foo() });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /class instance/);
    assert.match(warnings[0], /__type: 'any'/);
    assert.equal(store.getProp('p') instanceof Foo, false);
    assert.deepEqual(store.getProp('p'), { value: 1 });
    store.destroy();

    const kept = mobStore({ p: { __value: new Foo(), __type: 'any' } });
    assert.equal(warnings.length, 1, 'con __value e any nessun warning');
    assert.equal(kept.getProp('p') instanceof Foo, true);
    assert.equal(kept.getProp('p').hello(), 2);
    kept.destroy();
});

test('forma breve: nessun warning per oggetti semplici, senza prototipo, Date, Map, array, funzioni, null', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        empty: {},
        group: { x: 1 },
        noProto: Object.create(null),
        advanced: { __value: 1 },
        list: [1],
        fn: () => {},
        date: new Date(0),
        map: new Map(),
        nothing: null,
    });
    assert.equal(warnings.length, 0);
    assert.equal(store.getProp('date') instanceof Date, true);
    store.destroy();
});
