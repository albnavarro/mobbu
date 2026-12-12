/**
 * Gruppi (oggetti a due livelli, `setObj`) incrociati con le opzioni delle prop avanzate: `__type`, `__transform`,
 * `__validate`, `__strict`, `__skipEqual`; più `update`, proxi, `emit`, computed e `quickSetProp` su un gruppo.
 * Dove il gruppo si comporta come la prop singola (`setProp`) il test lo confronta esplicitamente.
 *
 * Spec: src/js/mob/mob-core/store/readme.md (§Default (controlled) object, §State params, §quickSetProp).
 * Codice: store/store-set.js (setObj, setProp), store-utils.js (getPropRecursive).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';
import { captureConsole, nextLoop } from './helpers.js';

/**
 * Registra (nuovo, vecchio, validation) di ogni chiamata del watch. La validation di un gruppo è registrata senza
 * copia: deve restare stabile dopo i set successivi (INCOERENZA 53, copia alla scrittura).
 *
 * @param {ReturnType<typeof mobStore>} store
 * @param {string} prop
 */
const record = (store, prop) => {
    /** @type {any[]} */
    const calls = [];
    store.watch(prop, (value, oldValue, validation) =>
        calls.push([value, oldValue, validation])
    );
    return calls;
};

// __type

test('__type in un gruppo: tipo giusto accettato, tipo sbagliato rifiutato con warning e nessun watch', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ g: { x: { __value: 0, __type: Number }, y: 0 } });
    const calls = record(store, 'g');

    store.set('g', { x: 3 });
    store.set('g', { x: 'a' });

    assert.deepEqual(store.getProp('g'), { x: 3, y: 0 });
    assert.equal(calls.length, 1);
    assert.ok(
        warnings.some((w) => w.includes('g.x propierties: a is not a Number'))
    );
    store.destroy();
});

// __transform

test('__transform in un gruppo: riceve (nuovo, vecchio) ed è chiamato solo per le chiavi passate', () => {
    /** @type {any[]} */
    const args = [];
    const store = mobStore({
        g: {
            x: {
                __value: 1,
                __transform: (value, oldValue) => {
                    args.push(['x', value, oldValue]);
                    return value * 2;
                },
            },
            y: {
                __value: 1,
                __transform: (value, oldValue) => {
                    args.push(['y', value, oldValue]);
                    return value * 2;
                },
            },
        },
    });

    store.set('g', { x: 4 });
    assert.deepEqual(store.getProp('g'), { x: 8, y: 1 });
    assert.deepEqual(args, [['x', 4, 1]]);
    store.destroy();
});

test('__transform in un gruppo non è applicato al valore iniziale (come la prop singola)', () => {
    const store = mobStore({
        g: { x: { __value: 3, __transform: (v) => v * 2 } },
    });
    assert.deepEqual(store.getProp('g'), { x: 3 });
    store.destroy();
});

// INCOERENZA 48 (test/docs/INCOERENZE.md), voluto e documentato il 2026-12-12: nel gruppo il transform si applica
// solo alle chiavi il cui valore passato è diverso da quello corrente (già trasformato).

test('__transform non idempotente in un gruppo: lo spread di update e del proxi non ritrasforma le chiavi invariate', () => {
    const store = mobStore({
        g: { x: { __value: 1, __transform: (v) => v * 2 }, y: 0 },
    });
    const proxi = store.getProxi();

    store.set('g', { x: 4 });
    store.update('g', (value) => ({ ...value, y: 1 }));
    proxi.g = { ...proxi.g, y: 2 };

    assert.deepEqual(store.getProp('g'), { x: 8, y: 2 });
    store.destroy();
});

test('__transform non idempotente: in un gruppo un valore uguale a quello corrente non è trasformato, sulla prop singola sì', () => {
    /** @param {number} v */
    const double = (v) => v * 2;
    const store = mobStore({
        single: { __value: 1, __transform: double },
        g: { x: { __value: 1, __transform: double } },
    });
    store.set('single', 4);
    store.set('g', { x: 4 });
    store.set('single', 8);
    store.set('g', { x: 8 });
    assert.equal(store.getProp('single'), 16);
    assert.deepEqual(store.getProp('g'), { x: 8 });
    store.destroy();
});

test('__transform idempotente (clamp): gruppo e prop singola danno lo stesso risultato', () => {
    /** @param {number} v */
    const clamp = (v) => Math.min(Math.max(v, 0), 10);
    const store = mobStore({
        single: { __value: 0, __transform: clamp },
        g: { x: { __value: 0, __transform: clamp } },
    });
    for (const value of [20, 10, 10, -5, 0, 7, 7]) {
        store.set('single', value);
        store.set('g', { x: value });
        assert.equal(store.getProp('g').x, store.getProp('single'));
    }
    store.destroy();
});

test('__transform idempotente (clamp): valore corrente non trasformato (__value fuori range, quickSetProp), set dello stesso valore diverge', () => {
    /** @param {number} v */
    const clamp = (v) => Math.min(Math.max(v, 0), 10);
    const store = mobStore({
        single: { __value: 15, __transform: clamp },
        g: { x: { __value: 15, __transform: clamp } },
    });
    store.set('single', 15);
    store.set('g', { x: 15 });
    assert.equal(store.getProp('single'), 10);
    assert.equal(store.getProp('g').x, 15);

    store.quickSetProp('single', 20);
    store.quickSetProp('g', { x: 20 });
    store.set('single', 20);
    store.set('g', { x: 20 });
    assert.equal(store.getProp('single'), 10);
    assert.equal(store.getProp('g').x, 20);
    store.destroy();
});

test('__transform non idempotente sulla prop singola: rilettura e riscrittura, update +1 ritrasformano', () => {
    // Esempio del readme (§__transform): set 4 → 8; riscrittura → 16; update riceve il valore salvato.
    const store = mobStore({ n: { __value: 0, __transform: (v) => v * 2 } });
    const proxi = store.getProxi();
    store.set('n', 4);
    assert.equal(store.getProp('n'), 8);
    proxi.n = proxi.n;
    assert.equal(store.getProp('n'), 16);

    store.set('n', 4);
    /** @type {number[]} */
    const received = [];
    store.update('n', (v) => {
        received.push(v);
        return v + 1;
    });
    assert.deepEqual(received, [8]);
    assert.equal(store.getProp('n'), 18);
    store.destroy();
});

test('update con spread su un gruppo: transform solo per la chiave cambiata, validate per tutte le chiavi', () => {
    /** @type {string[]} */
    const transformed = [];
    /** @type {string[]} */
    const validated = [];
    /** @param {string} key */
    const option = (key) => ({
        __value: 1,
        __transform: (/** @type {number} */ v) => {
            transformed.push(key);
            return v;
        },
        __validate: () => {
            validated.push(key);
            return true;
        },
    });
    const store = mobStore({ g: { x: option('x'), y: option('y') } });
    validated.length = 0;

    store.update('g', (value) => ({ ...value, x: 2 }));

    assert.deepEqual(store.getProp('g'), { x: 2, y: 1 });
    assert.deepEqual(transformed, ['x'], 'y è uguale al vecchio valore');
    assert.deepEqual(validated, ['x', 'y'], 'y è nel payload dello spread');
    store.destroy();
});

test('__transform + __strict in un gruppo: la validazione riceve il valore trasformato, la chiave non valida è scartata', () => {
    const store = mobStore({
        g: {
            x: {
                __value: 1,
                __transform: (v) => v * 10,
                __validate: (v) => v < 50,
                __strict: true,
            },
            y: 0,
        },
    });
    const calls = record(store, 'g');

    store.set('g', { x: 3, y: 1 });
    assert.deepEqual(store.getProp('g'), { x: 30, y: 1 });

    store.set('g', { x: 6, y: 2 });
    assert.deepEqual(store.getProp('g'), { x: 30, y: 2 }, '60 non passa');
    assert.equal(calls.length, 2);
    store.destroy();
});

// __validate

test('__validate in un gruppo: il watch riceve un oggetto per chiave, solo le chiavi passate sono rivalidate', () => {
    /** @type {string[]} */
    const validated = [];
    const store = mobStore({
        g: {
            x: {
                __value: 1,
                __validate: (v) => {
                    validated.push('x');
                    return v > 0;
                },
            },
            y: {
                __value: 1,
                __validate: () => {
                    validated.push('y');
                    return true;
                },
            },
        },
    });
    validated.length = 0;
    const calls = record(store, 'g');

    store.set('g', { x: -1 });

    assert.deepEqual(
        store.getProp('g'),
        { x: -1, y: 1 },
        'non-strict: aggiornato'
    );
    assert.deepEqual(validated, ['x']);
    assert.deepEqual(calls, [
        [
            { x: -1, y: 1 },
            { x: 1, y: 1 },
            { x: false, y: true },
        ],
    ]);
    assert.deepEqual(store.getValidation().g, { x: false, y: true });
    store.destroy();
});

test('__validate fallita alla dichiarazione in un gruppo: warning, valore impostato anche con __strict, validation false', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        g: {
            x: { __value: 3, __validate: (v) => v > 5, __strict: true },
            y: 0,
        },
    });
    assert.deepEqual(store.getProp('g'), { x: 3, y: 0 });
    assert.deepEqual(store.getValidation().g, { x: false, y: true });
    assert.ok(
        warnings.some((w) =>
            w.includes('property g fail validation during definition')
        )
    );
    store.destroy();
});

test('valore uguale con __validate non-strict che fallisce: validation aggiornata a false, nessun watch (singola e gruppo)', () => {
    let valid = true;
    const store = mobStore({
        n: { __value: 1, __validate: () => valid },
        g: { x: { __value: 1, __validate: () => valid } },
    });
    let calls = 0;
    store.watch('n', () => calls++);
    store.watch('g', () => calls++);

    valid = false;
    store.set('n', 1);
    store.set('g', { x: 1 });

    assert.equal(calls, 0, 'skipEqual');
    assert.equal(store.getValidation().n, false);
    assert.deepEqual(store.getValidation().g, { x: false });
    store.destroy();
});

test('emit su un gruppo: il watch riceve (valore, valore, oggetto di validation)', () => {
    const store = mobStore({
        g: { x: { __value: 1, __validate: (v) => v > 0 }, y: 1 },
    });
    const calls = record(store, 'g');
    store.emit('g');
    assert.deepEqual(calls, [
        [
            { x: 1, y: 1 },
            { x: 1, y: 1 },
            { x: true, y: true },
        ],
    ]);
    store.destroy();
});

// Regole di scarto (INCOERENZA 49, voluto e documentato il 2026-12-12): gli errori strutturali (valore non oggetto,
// chiave inesistente, tipo, profondità) rifiutano tutto il payload con warning; `__strict` scarta solo la chiave.

test('__type in un gruppo: una chiave di tipo sbagliato rifiuta tutto il payload, anche le chiavi valide', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        g: { x: { __value: 0, __type: Number }, y: 0 },
    });
    let calls = 0;
    store.watch('g', () => calls++);
    store.set('g', { x: 'a', y: 5 });
    assert.deepEqual(store.getProp('g'), { x: 0, y: 0 });
    assert.equal(calls, 0);
    assert.equal(warnings.length, 1);
    store.destroy();
});

test('errori strutturali rifiutano tutto il payload con warning, __strict scarta solo la chiave in silenzio', (t) => {
    const warnings = captureConsole(t);
    const create = () =>
        mobStore({
            g: {
                typed: { __value: 0, __type: Number },
                strict: {
                    __value: 0,
                    __validate: (v) => v >= 0,
                    __strict: true,
                },
                free: 0,
            },
        });

    /** @type {[string, any][]} */
    const structural = [
        ['valore non oggetto', 5],
        ['chiave inesistente', { missing: 1, free: 5 }],
        ['tipo sbagliato', { typed: 'a', free: 5 }],
        ['profondità', { free: { a: 1 } }],
    ];

    for (const [label, payload] of structural) {
        const store = create();
        let calls = 0;
        store.watch('g', () => calls++);
        warnings.length = 0;
        store.set('g', payload);
        assert.deepEqual(
            store.getProp('g'),
            { typed: 0, strict: 0, free: 0 },
            label
        );
        assert.equal(calls, 0, label);
        assert.ok(warnings.length > 0, `${label}: warning`);
        store.destroy();
    }

    const store = create();
    let calls = 0;
    store.watch('g', () => calls++);
    warnings.length = 0;
    store.set('g', { strict: -1, free: 5 });
    assert.deepEqual(store.getProp('g'), { typed: 0, strict: 0, free: 5 });
    assert.equal(calls, 1);
    assert.deepEqual(warnings, [], '__strict: nessun warning');
    store.destroy();
});

// __strict

test('__strict in un gruppo: se tutte le chiavi falliscono nessuna modifica, nessun watch, validation invariata', () => {
    /** @param {number} v */
    const positive = (v) => v >= 0;
    const store = mobStore({
        g: {
            x: { __value: 0, __validate: positive, __strict: true },
            y: { __value: 0, __validate: positive, __strict: true },
        },
    });
    const calls = record(store, 'g');

    store.set('g', { x: -1, y: -1 });

    assert.deepEqual(store.getProp('g'), { x: 0, y: 0 });
    assert.equal(calls.length, 0);
    assert.deepEqual(
        store.getValidation().g,
        { x: true, y: true },
        'chiavi scartate non rivalidate'
    );
    store.destroy();
});

test('__strict come filtro: la chiave scartata è invisibile al watch, la validation resta quella dell\'ultimo valore accettato', () => {
    const store = mobStore({
        g: {
            x: { __value: 0, __validate: (v) => v >= 0, __strict: true },
            y: 0,
        },
    });
    const calls = record(store, 'g');

    store.set('g', { x: -1, y: 4 });

    assert.deepEqual(calls, [
        [
            { x: 0, y: 4 },
            { x: 0, y: 0 },
            { x: true, y: true },
        ],
    ]);
    store.destroy();
});

test('payload vuoto su un gruppo: no-op silenzioso, nessuna scrittura, nessun watch, validation invariata', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        g: { x: { __value: 1, __validate: (v) => v > 0 }, y: 0 },
    });
    const calls = record(store, 'g');
    const validation = store.getValidation().g;
    const value = store.getProp('g');
    warnings.length = 0;

    store.set('g', {});
    store.update('g', () => ({}));

    assert.equal(store.getProp('g'), value, 'stesso oggetto: nessuna scrittura');
    assert.equal(store.getValidation().g, validation);
    assert.equal(calls.length, 0);
    assert.deepEqual(warnings, []);
    store.destroy();
});

test('__strict su prop singola: validation invariata dopo il blocco (come le chiavi scartate di un gruppo)', () => {
    const store = mobStore({
        n: { __value: 1, __validate: (v) => v > 0, __strict: true },
    });
    store.set('n', -1);
    assert.equal(store.getProp('n'), 1);
    assert.equal(store.getValidation().n, true);
    store.destroy();
});

test('__strict via proxi su un gruppo: la chiave non valida è scartata, le altre scritte', () => {
    const store = mobStore({
        g: {
            x: { __value: 0, __validate: (v) => v >= 0, __strict: true },
            y: 0,
        },
    });
    const proxi = store.getProxi();
    proxi.g = { ...proxi.g, x: -1, y: 4 };
    assert.deepEqual(store.getProp('g'), { x: 0, y: 4 });
    store.destroy();
});

// __skipEqual

test('__skipEqual false su una sotto-chiave: conta solo se la chiave è nel payload', () => {
    const store = mobStore({
        g: { x: { __value: 1, __skipEqual: false }, y: 1 },
    });
    let calls = 0;
    store.watch('g', () => calls++);

    store.set('g', { x: 1 });
    assert.equal(calls, 1, 'x uguale ma skipEqual false');

    store.set('g', { y: 1 });
    assert.equal(calls, 1, 'y uguale, x non passata');

    store.set('g', { x: 1, y: 1 });
    assert.equal(calls, 2, 'basta una chiave con skipEqual false nel payload');
    store.destroy();
});

test('__skipEqual con array: senza __type confronto per riferimento, con __type Array per contenuto (singola e gruppo)', () => {
    const store = mobStore({
        list: [1],
        typedList: { __value: [1], __type: Array },
        g: { list: [1], typedList: { __value: [1], __type: Array } },
    });
    const count = { list: 0, typedList: 0, g: 0 };
    store.watch('list', () => count.list++);
    store.watch('typedList', () => count.typedList++);
    store.watch('g', () => count.g++);

    store.set('list', [1]);
    store.set('typedList', [1]);
    assert.deepEqual(count, { list: 1, typedList: 0, g: 0 });

    store.set('g', { typedList: [1] });
    assert.equal(count.g, 0);
    store.set('g', { list: [1] });
    assert.equal(count.g, 1);
    store.destroy();
});

// computed

test('computed con target un gruppo: il risultato parziale fa merge con le altre chiavi', async () => {
    const store = mobStore({ n: 1, g: { x: 0, y: 0 } });
    store.computed('g', ({ n }) => ({ x: n * 2 }), ['n']);
    assert.deepEqual(store.getProp('g'), { x: 2, y: 0 });

    store.set('n', 5);
    await nextLoop();
    assert.deepEqual(store.getProp('g'), { x: 10, y: 0 });
    store.destroy();
});

// quickSetProp e forma della prop (INCOERENZA 51, corretta il 2026-12-12): nessun controllo su transform, tipo,
// validate, strict, skipEqual, ma la forma dichiarata è preservata (oggetto ↔ non oggetto) e sui gruppi fa merge.

const SHAPE_WARNING = 'quickSetProp';

test('quickSetProp su un gruppo: merge con le chiavi esistenti, watch con (nuovo, vecchio) distinti', () => {
    const store = mobStore({ g: { x: 0, y: 0 } });
    const calls = record(store, 'g');
    store.quickSetProp('g', { x: 1 });
    assert.deepEqual(store.getProp('g'), { x: 1, y: 0 });
    assert.deepEqual(calls, [
        [
            { x: 1, y: 0 },
            { x: 0, y: 0 },
            { x: true, y: true },
        ],
    ]);

    store.set('g', { y: 2 });
    assert.deepEqual(
        store.getProp('g'),
        { x: 1, y: 2 },
        'la chiave y resta utilizzabile'
    );
    store.destroy();
});

test('quickSetProp su un gruppo: nessun controllo su tipo e validate delle chiavi', () => {
    const store = mobStore({
        g: {
            x: {
                __value: 0,
                __type: Number,
                __validate: (v) => v >= 0,
                __strict: true,
            },
        },
    });
    store.quickSetProp('g', { x: 'a' });
    assert.deepEqual(store.getProp('g'), { x: 'a' });
    store.destroy();
});

test('quickSetProp su un gruppo con una chiave non dichiarata: warning, tutto rifiutato, nessun watch', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ g: { x: 0, y: 0 } });
    let calls = 0;
    store.watch('g', () => calls++);
    store.quickSetProp('g', { x: 1, z: 1 });
    assert.deepEqual(store.getProp('g'), { x: 0, y: 0 });
    assert.equal(calls, 0);
    assert.ok(
        warnings.some((w) => w.includes(SHAPE_WARNING) && w.includes("'z'"))
    );
    store.destroy();
});

test('quickSetProp di un valore non oggetto su un gruppo: warning, valore invariato, set successivi senza TypeError', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ g: { x: 0 } });
    let calls = 0;
    store.watch('g', () => calls++);
    store.quickSetProp('g', 5);
    assert.deepEqual(store.getProp('g'), { x: 0 });
    assert.equal(calls, 0);
    assert.ok(warnings.some((w) => w.includes(SHAPE_WARNING)));

    assert.doesNotThrow(() => store.set('g', 7));
    store.set('g', { x: 1 });
    assert.deepEqual(store.getProp('g'), { x: 1 });
    store.destroy();
});

test('quickSetProp di un oggetto su una prop semplice: warning, valore invariato, set successivi senza TypeError', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ count: 0 });
    let calls = 0;
    store.watch('count', () => calls++);
    store.quickSetProp('count', { a: 1 });
    assert.equal(store.getProp('count'), 0);
    assert.equal(calls, 0);
    assert.ok(warnings.some((w) => w.includes(SHAPE_WARNING)));

    assert.doesNotThrow(() => store.set('count', { a: 2 }));
    store.set('count', 5);
    assert.equal(store.getProp('count'), 5);
    store.destroy();
});

// quickSetProp e validation (INCOERENZA 56, corretta il 2026-12-12): la validation `true` passata al watch è scritta
// anche nello stato; sui gruppi un nuovo oggetto (copia alla scrittura) con `true` solo sulle chiavi passate.

test('quickSetProp su prop singola: validation true scritta nello stato, uguale a quella del watch', () => {
    const store = mobStore({ n: { __value: 1, __validate: (v) => v > 0 } });
    /** @type {any[]} */
    const received = [];
    store.watch('n', (_v, _o, validation) => received.push(validation));

    store.set('n', -1);
    assert.equal(store.getValidation().n, false);

    store.quickSetProp('n', 5);
    assert.deepEqual(received, [false, true]);
    assert.equal(store.getValidation().n, true);
    store.destroy();
});

test('quickSetProp su un gruppo: true solo sulle chiavi passate, le altre invariate, nuovo oggetto', () => {
    const store = mobStore({
        g: {
            x: { __value: 1, __validate: (v) => v > 0 },
            y: { __value: 1, __validate: (v) => v > 0 },
        },
    });
    const calls = record(store, 'g');
    store.set('g', { x: -1, y: -1 });
    const before = store.getValidation().g;

    store.quickSetProp('g', { x: 5 });

    assert.deepEqual(before, { x: false, y: false }, 'non mutato');
    assert.deepEqual(store.getValidation().g, { x: true, y: false });
    assert.deepEqual(calls[1][2], { x: true, y: false });
    assert.equal(calls[1][2], store.getValidation().g);
    store.destroy();
});

test('quickSetProp con emit false: validation aggiornata comunque (come il valore)', () => {
    const store = mobStore({
        n: { __value: 1, __validate: (v) => v > 0 },
        g: { x: { __value: 1, __validate: (v) => v > 0 } },
    });
    store.set('n', -1);
    store.set('g', { x: -1 });

    store.quickSetProp('n', 5, { emit: false });
    store.quickSetProp('g', { x: 5 }, { emit: false });

    assert.equal(store.getValidation().n, true);
    assert.deepEqual(store.getValidation().g, { x: true });
    store.destroy();
});

test('quickSetProp rifiutato per la forma: validation invariata', (t) => {
    captureConsole(t);
    const store = mobStore({
        n: { __value: 1, __validate: (v) => v > 0 },
        g: { x: { __value: 1, __validate: (v) => v > 0 } },
    });
    store.set('n', -1);
    store.set('g', { x: -1 });

    store.quickSetProp('n', { a: 1 });
    store.quickSetProp('g', 5);
    store.quickSetProp('g', { z: 1 });

    assert.equal(store.getValidation().n, false);
    assert.deepEqual(store.getValidation().g, { x: false });
    store.destroy();
});

test("quickSetProp su 'any': validation true come booleano", () => {
    const store = mobStore({
        data: { __value: { a: 1 }, __type: 'any', __validate: (v) => v.a > 0 },
    });
    /** @type {any[]} */
    const received = [];
    store.watch('data', (_v, _o, validation) => received.push(validation));
    store.set('data', { a: -1 });
    store.quickSetProp('data', { a: 2 });
    assert.deepEqual(received, [false, true]);
    assert.equal(store.getValidation().data, true);
    store.destroy();
});

test("quickSetProp su 'any': qualunque valore, sostituito senza merge e senza warning", (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        data: { __value: { a: 1, b: 2 }, __type: 'any' },
    });
    store.quickSetProp('data', { a: 3 });
    assert.deepEqual(store.getProp('data'), { a: 3 });
    store.quickSetProp('data', 5);
    assert.equal(store.getProp('data'), 5);
    store.quickSetProp('data', { c: 1 });
    assert.deepEqual(store.getProp('data'), { c: 1 });
    assert.deepEqual(warnings, []);
    store.destroy();
});

test('quickSetProp su prop non oggetto: primitivi, array, Map e funzioni scambiabili senza warning (nessun controllo di tipo)', (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ value: 0 });
    for (const next of ['a', [1], new Map(), () => {}, null, undefined, 3]) {
        store.quickSetProp('value', next);
        assert.equal(store.getProp('value'), next);
    }
    assert.deepEqual(warnings, []);
    store.destroy();
});

// Prop avanzata con __value oggetto senza 'any' (INCOERENZA 50, decisa il 2026-12-12): uso non supportato, warning
// dedicato alla dichiarazione; il comportamento a runtime resta quello di un gruppo con le opzioni ignorate.

const NOT_ANY_WARNING = "has an object as __value without __type 'any'";

test("prop avanzata con __value oggetto senza 'any' (anche __type Object): un warning dedicato alla dichiarazione", (t) => {
    const warnings = captureConsole(t);
    for (const declared of [undefined, Object, 'Object', 'object']) {
        warnings.length = 0;
        const store = mobStore({
            data:
                declared === undefined
                    ? { __value: { a: 1 } }
                    : { __value: { a: 1 }, __type: declared },
        });
        const matching = warnings.filter((w) => w.includes(NOT_ANY_WARNING));
        assert.equal(matching.length, 1, String(declared));
        assert.ok(matching[0].includes('property data'), String(declared));
        store.destroy();
    }
});

test("nessun warning dedicato per 'any' (ogni forma), gruppi, Map, Set, array e prop semplici", (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({
        any1: { __value: { a: 1 }, __type: 'any' },
        any2: { __value: { a: 1 }, __type: 'Any' },
        any3: { __value: { a: 1 }, __type: 'ANY' },
        group: { x: 1, y: { __value: { a: 1 }, __type: 'any' } },
        map: { __value: new Map(), __type: Map },
        set: { __value: new Set(), __type: Set },
        list: { __value: [{ a: 1 }], __type: Array },
        count: { __value: 0 },
        plain: 1,
    });
    assert.deepEqual(
        warnings.filter((w) => w.includes(NOT_ANY_WARNING)),
        []
    );
    store.destroy();
});

test("prop avanzata con __value oggetto senza 'any': si comporta come un gruppo, __skipEqual/__validate/__strict/__transform ignorati", (t) => {
    captureConsole(t);
    const store = mobStore({
        data: {
            __value: { a: 1, b: 2 },
            __validate: (/** @type {{ a: number }} */ v) => v.a > 0,
            __strict: true,
            __transform: () => ({ a: 100, b: 100 }),
        },
    });
    let calls = 0;
    store.watch('data', () => calls++);

    store.set('data', { a: 1 });
    assert.equal(calls, 1, 'skipEqual ignorato: watch con valore uguale');

    store.set('data', { a: -1 });
    assert.deepEqual(
        store.getProp('data'),
        { a: -1, b: 2 },
        'merge, validate/strict/transform ignorati'
    );
    store.destroy();
});

// __validate deve restituire un booleano (INCOERENZA 52, corretta il 2026-12-12): qualunque altro valore dà un warning
// e conta come non valido, per la prop singola e per il gruppo, con e senza __strict. Validate chiamata una volta.

const NOT_BOOLEAN_WARNING = 'must return a boolean';

const VALIDATE_RESULTS = [
    { label: 'undefined', result: undefined, valid: false, warn: true },
    { label: 'null', result: null, valid: false, warn: true },
    { label: '1', result: 1, valid: false, warn: true },
    { label: "'ok'", result: 'ok', valid: false, warn: true },
    { label: '0', result: 0, valid: false, warn: true },
    { label: 'true', result: true, valid: true, warn: false },
    { label: 'false', result: false, valid: false, warn: false },
];

for (const { label, result, valid, warn } of VALIDATE_RESULTS) {
    for (const strict of [false, true]) {
        test(`__validate → ${label}, __strict ${strict}: stesso esito per prop singola e gruppo`, (t) => {
            const warnings = captureConsole(t);
            const store = mobStore({
                n: { __value: 0, __validate: () => result, __strict: strict },
                g: {
                    x: {
                        __value: 0,
                        __validate: () => result,
                        __strict: strict,
                    },
                },
            });
            /** @type {any[]} */
            const received = [];
            store.watch('n', (_v, _o, validation) =>
                received.push(['n', validation])
            );
            store.watch('g', (_v, _o, validation) =>
                received.push(['g', validation.x])
            );
            warnings.length = 0;

            store.set('n', 5);
            store.set('g', { x: 5 });

            const written = !strict || valid;
            assert.equal(
                store.getProp('n'),
                written ? 5 : 0,
                'prop singola: valore'
            );
            assert.equal(
                store.getProp('g').x,
                written ? 5 : 0,
                'gruppo: valore'
            );

            if (written) {
                assert.deepEqual(
                    received,
                    [
                        ['n', valid],
                        ['g', valid],
                    ],
                    'validation booleana nel watch'
                );
                assert.equal(store.getValidation().n, valid);
                assert.equal(store.getValidation().g.x, valid);
            } else {
                assert.deepEqual(received, []);
            }

            const notBoolean = warnings.filter((w) =>
                w.includes(NOT_BOOLEAN_WARNING)
            );
            assert.equal(
                notBoolean.length,
                warn ? 2 : 0,
                'un warning per la prop singola, uno per il gruppo'
            );
            if (warn) {
                assert.ok(notBoolean[0].includes("'n'"));
                assert.ok(notBoolean[1].includes("'g.x'"));
            }
            store.destroy();
        });
    }
}

test('__validate che restituisce un oggetto senza prototipo o una funzione: warning senza errori, non valido', (t) => {
    const warnings = captureConsole(t);
    for (const result of [Object.create(null), () => true, Symbol('s')]) {
        const store = mobStore({
            n: { __value: 0, __validate: () => result, __strict: true },
        });
        warnings.length = 0;
        assert.doesNotThrow(() => store.set('n', 5));
        assert.equal(store.getProp('n'), 0);
        assert.ok(warnings.some((w) => w.includes(NOT_BOOLEAN_WARNING)));
        store.destroy();
    }
});

test('__validate in un gruppo con __strict: chiamata una sola volta per chiave a ogni set', () => {
    let calls = 0;
    const store = mobStore({
        g: {
            x: {
                __value: 0,
                __validate: (v) => {
                    calls++;
                    return v >= 0;
                },
                __strict: true,
            },
        },
    });
    calls = 0;
    store.set('g', { x: 1 });
    store.set('g', { x: -1 });
    assert.equal(calls, 2);
    store.destroy();
});

test("prop avanzata con __value oggetto senza 'any': solo il warning di dichiarazione, nessun warning a ogni scrittura", (t) => {
    const warnings = captureConsole(t);
    const store = mobStore({ data: { __value: { a: 1 } } });
    assert.equal(warnings.length, 1, 'solo il warning dedicato');
    assert.ok(warnings[0].includes(NOT_ANY_WARNING));

    warnings.length = 0;
    store.set('data', { a: 2 });
    store.set('data', { a: 3 });
    assert.deepEqual(warnings, []);
    assert.deepEqual(
        store.getValidation().data,
        { a: true },
        'nessuna validazione: valido'
    );
    store.destroy();
});

// Validation dei gruppi (INCOERENZA 53, 2026-12-12): copia alla scrittura come il valore, il watch riceve un oggetto
// che non cambia più; getValidation resta un riferimento diretto allo stato interno, come get e getProp.

test('validation di un gruppo nel watch: oggetto stabile, i set successivi non lo modificano (come il valore)', () => {
    const store = mobStore({
        g: { x: { __value: 1, __validate: (v) => v > 0 }, y: 0 },
    });
    /** @type {any[]} */
    const values = [];
    /** @type {any[]} */
    const validations = [];
    store.watch('g', (value, _oldValue, validation) => {
        values.push(value);
        validations.push(validation);
    });

    store.set('g', { x: -1 });
    store.set('g', { x: 2 });
    store.set('g', { y: 1 });

    assert.deepEqual(values, [
        { x: -1, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 1 },
    ]);
    assert.deepEqual(validations, [
        { x: false, y: true },
        { x: true, y: true },
        { x: true, y: true },
    ]);
    assert.notEqual(validations[0], validations[1]);
    store.destroy();
});

test('validation di un gruppo ricevuta da emit: non modificata dai set successivi', () => {
    const store = mobStore({
        g: { x: { __value: 1, __validate: (v) => v > 0 } },
    });
    /** @type {any[]} */
    const validations = [];
    store.watch('g', (_value, _oldValue, validation) =>
        validations.push(validation)
    );

    store.emit('g');
    store.set('g', { x: -1 });

    assert.deepEqual(validations, [{ x: true }, { x: false }]);
    store.destroy();
});

test('getValidation restituisce lo stato interno (sola lettura per convenzione, come get e getProp)', () => {
    const store = mobStore({ n: 1, g: { x: 1 } });
    assert.equal(store.getValidation(), store.getValidation());
    assert.equal(store.get(), store.get());
    assert.equal(store.getProp('g'), store.getProp('g'));

    const before = store.getValidation().g;
    store.set('g', { x: 2 });
    assert.notEqual(
        store.getValidation().g,
        before,
        'nuovo oggetto a ogni set del gruppo'
    );
    assert.deepEqual(before, { x: true });
    store.destroy();
});

// Profondità controllata prima della validazione (INCOERENZA 54, corretta il 2026-12-12), come gli altri errori
// strutturali: un set rifiutato non chiama le validate e non tocca la validation, tranne il false sulla chiave profonda.

test('profondità rifiutata: la validation delle altre chiavi resta invariata, false solo sulla chiave profonda', (t) => {
    captureConsole(t);
    const store = mobStore({
        g: { x: 1, y: { __value: 1, __validate: (v) => v > 0 } },
    });
    store.set('g', { x: { a: 1 }, y: -5 });
    assert.deepEqual(store.getProp('g'), { x: 1, y: 1 });
    assert.deepEqual(store.getValidation().g, { x: false, y: true });
    store.destroy();
});

test('profondità rifiutata: nessuna __validate chiamata, nessun warning di validate non booleana', (t) => {
    const warnings = captureConsole(t);
    let calls = 0;
    const store = mobStore({
        g: {
            x: 1,
            y: {
                __value: 1,
                __validate: () => {
                    calls++;
                    return 'not boolean';
                },
            },
        },
    });
    calls = 0;
    warnings.length = 0;

    store.set('g', { x: { a: 1 }, y: 2 });

    assert.equal(calls, 0);
    assert.ok(warnings.some((w) => w.includes('depth > 1')));
    assert.ok(!warnings.some((w) => w.includes('must return a boolean')));
    store.destroy();
});

test('profondità rifiutata: la validation ricevuta prima da un watcher non cambia (copia alla scrittura)', (t) => {
    captureConsole(t);
    const store = mobStore({ g: { x: 1, y: 1 } });
    /** @type {any[]} */
    const validations = [];
    store.watch('g', (_value, _oldValue, validation) =>
        validations.push(validation)
    );

    store.set('g', { y: 2 });
    store.set('g', { x: { a: 1 } });

    assert.deepEqual(validations, [{ x: true, y: true }]);
    assert.deepEqual(store.getValidation().g, { x: false, y: true });
    store.destroy();
});

test('profondità alla dichiarazione: dati nello store, chiavi valide validate, false sulla chiave profonda (voce 3)', (t) => {
    captureConsole(t);
    let calls = 0;
    const store = mobStore({
        g: {
            inner: { deep: 1 },
            ok: {
                __value: 1,
                __validate: (v) => {
                    calls++;
                    return v > 0;
                },
            },
        },
    });
    assert.deepEqual(store.getProp('g'), { inner: { deep: 1 }, ok: 1 });
    assert.deepEqual(store.getValidation().g, { inner: false, ok: true });
    assert.equal(calls, 1);
    store.destroy();
});
