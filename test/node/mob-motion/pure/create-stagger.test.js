/**
 * `MobTween.createStaggers`: start/end precalcolati per coordinare più sequencer. Calcolo puro, nessun clock.
 *
 * Spec: docs/data/mob-motion/create-stagger.json, docs/snippets/mob-motion/create-stagger.js. Valori attesi fissati dal
 * codice (`mob-create-stagger.js`): la doc descrive solo la forma delle curve.
 */
import '../../../infra/fake-browser.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureConsole } from '../../mob-core/store/helpers.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');

/** @param {number} length */
const makeItems = (length) => Array.from({ length }, (_, id) => ({ id }));

/**
 * Risultato come `[id, start, end, index]`, nell'ordine restituito.
 *
 * @param {Record<string, any>} options
 */
const rows = (options) =>
    MobTween.createStaggers(options).map(({ item, start, end, index }) => [
        item.id,
        start,
        end,
        index,
    ]);

test('ogni item compare una volta con start/end dentro [0, duration]', () => {
    const items = makeItems(7);
    for (const type of ['equal', 'start', 'end', 'center']) {
        for (const each of [1, 3, 7, 10]) {
            const result = MobTween.createStaggers({
                items,
                duration: 20,
                stagger: { type, each },
            });
            assert.equal(result.length, 7);
            assert.deepEqual(
                result.map(({ item }) => item.id).toSorted((a, b) => a - b),
                [0, 1, 2, 3, 4, 5, 6]
            );
            for (const { start, end } of result) {
                assert.ok(
                    start >= 0 && end <= 20 && start <= end,
                    `${type}/${each}`
                );
            }
        }
    }
});

test('senza stagger (each 0): tutti da 0 a duration, index 0', () => {
    assert.deepEqual(rows({ items: makeItems(3), duration: 10 }), [
        [0, 0, 10, 0],
        [1, 0, 10, 0],
        [2, 0, 10, 0],
    ]);
});

test('type "equal", each 1: segmenti uguali in sequenza', () => {
    assert.deepEqual(
        rows({ items: makeItems(4), duration: 10, stagger: { each: 1 } }),
        [
            [0, 0, 2.5, 0],
            [1, 2.5, 5, 1],
            [2, 5, 7.5, 2],
            [3, 7.5, 10, 3],
        ]
    );
});

test('type "equal", each > 1: stessa durata, sovrapposizione crescente', () => {
    const each5 = rows({
        items: makeItems(4),
        duration: 10,
        stagger: { each: 5 },
    });
    assert.deepEqual(each5, [
        [0, 0, 5, 0],
        [1, 1.6667, 6.6667, 1],
        [2, 3.3333, 8.3333, 2],
        [3, 5, 10, 3],
    ]);

    // each 10 (massimo): sovrapposizione totale.
    const each10 = rows({
        items: makeItems(4),
        duration: 10,
        stagger: { each: 10 },
    });
    for (const [, start, end] of each10)
        assert.deepEqual([start, end], [0, 10]);
});

test('type "start": partenza comune, fine scalata', () => {
    assert.deepEqual(
        rows({
            items: makeItems(4),
            duration: 10,
            stagger: { type: 'start', each: 1 },
        }),
        [
            [0, 0, 10, 0],
            [1, 0, 7.75, 1],
            [2, 0, 5.5, 2],
            [3, 0, 3.25, 3],
        ]
    );
});

test('type "end": partenza scalata, fine comune', () => {
    assert.deepEqual(
        rows({
            items: makeItems(4),
            duration: 10,
            stagger: { type: 'end', each: 1 },
        }),
        [
            [0, 0, 10, 0],
            [1, 2.25, 10, 1],
            [2, 4.5, 10, 2],
            [3, 6.75, 10, 3],
        ]
    );
});

test('type "center": intervalli centrati che si restringono', () => {
    const result = rows({
        items: makeItems(4),
        duration: 10,
        stagger: { type: 'center', each: 1 },
    });
    assert.deepEqual(result, [
        [0, 0, 10, 0],
        [1, 1.125, 8.875, 1],
        [2, 2.25, 7.75, 2],
        [3, 3.375, 6.625, 3],
    ]);
    for (const [, start, end] of result) assert.equal(start + end, 10);
});

test('type "start"/"end"/"center": each più alto riduce le differenze', () => {
    for (const type of ['start', 'end', 'center']) {
        const spread = (/** @type {number} */ each) => {
            const durations = rows({
                items: makeItems(4),
                duration: 10,
                stagger: { type, each },
            }).map(([, start, end]) => end - start);
            return Math.max(...durations) - Math.min(...durations);
        };
        assert.ok(spread(1) > spread(5), type);
        assert.ok(spread(5) > spread(10), type);
        assert.equal(spread(10), 0, type);
    }
});

test('from "end": l’ultimo item parte per primo', () => {
    assert.deepEqual(
        rows({
            items: makeItems(4),
            duration: 10,
            stagger: { each: 1, from: 'end' },
        }),
        [
            [0, 7.5, 10, 3],
            [1, 5, 7.5, 2],
            [2, 2.5, 5, 1],
            [3, 0, 2.5, 0],
        ]
    );
});

test('from "center": gli item con lo stesso frame condividono lo stesso segmento', () => {
    const result = rows({
        items: makeItems(5),
        duration: 9,
        stagger: { each: 1, from: 'center' },
    });
    // frame [2,1,0,1,2] → 3 gruppi
    assert.deepEqual(
        result.map(([id, start, end, index]) => [id, index, start, end]),
        [
            [0, 2, 6, 9],
            [1, 1, 3, 6],
            [2, 0, 0, 3],
            [3, 1, 3, 6],
            [4, 2, 6, 9],
        ]
    );
});

test('griglia: gli item della stessa colonna hanno lo stesso segmento', () => {
    const result = rows({
        items: makeItems(6),
        duration: 6,
        stagger: { each: 1, grid: { col: 3, row: 2, direction: 'col' } },
    });
    assert.deepEqual(result, [
        [0, 0, 2, 0],
        [1, 2, 4, 1],
        [2, 4, 6, 2],
        [3, 0, 2, 0],
        [4, 2, 4, 1],
        [5, 4, 6, 2],
    ]);
});

test('each fuori da [1, 10]: warning, usa 1', (t) => {
    const warnings = captureConsole(t);
    const expected = rows({
        items: makeItems(4),
        duration: 10,
        stagger: { each: 1 },
    });
    assert.deepEqual(
        rows({ items: makeItems(4), duration: 10, stagger: { each: 20 } }),
        expected
    );
    assert.equal(warnings.length, 1);
});

test('items vuoto: warning, array vuoto', (t) => {
    const warnings = captureConsole(t);
    assert.deepEqual(MobTween.createStaggers({ items: [], duration: 10 }), []);
    assert.ok(warnings.length > 0);
});

test('items non oggetti: warning, fallback 0 → duration per tutti', (t) => {
    const warnings = captureConsole(t);
    const result = MobTween.createStaggers({
        items: [1, 2, 3],
        duration: 10,
        stagger: { each: 1 },
    });
    assert.deepEqual(
        result.map(({ item, start, end, index }) => [item, start, end, index]),
        [
            [1, 0, 10, 0],
            [2, 0, 10, 1],
            [3, 0, 10, 2],
        ]
    );
    assert.ok(warnings.length > 0);
});

test('duration omessa: usa il default del sequencer (10)', () => {
    const result = MobTween.createStaggers({
        items: makeItems(2),
        stagger: { each: 1 },
    });
    assert.equal(result.at(-1)?.end, 10);
});
