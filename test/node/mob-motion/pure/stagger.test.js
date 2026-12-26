/**
 * Calcolo dello stagger: frame di ritardo per ogni subscriber, senza clock.
 *
 * Si usa la stessa catena di tween/spring/sequencer: `getStaggerFromProps` (validazione e default) → `setStagger`. Il
 * calcolo vero e proprio è interno (`setStagger`); l'API pubblica lo applica solo con il clock (`clock/`).
 *
 * `each` è scalato sugli fps (`getEachByFps`: `each * instantFps / 60`): senza warm-up `instantFps` vale 60, quindi i
 * frame sono multipli esatti di `each`.
 *
 * Spec: docs/data/mob-motion/stagger.json, docs/snippets/mob-motion/{stagger-interface,from,grid,each}.js.
 */
import '../../../infra/fake-browser.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureConsole } from '../../mob-core/store/helpers.js';

const STAGGER = '../../../../src/js/mob/mob-motion/animation/utils/stagger/';
const { setStagger } = await import(`${STAGGER}set-stagger.js`);
const { getStaggerFromProps } = await import(`${STAGGER}stagger-utils.js`);
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/**
 * @param {number} length
 * @param {Record<string, any>} [stagger] - Come la prop `stagger` di tween/spring/sequencer.
 */
const run = (length, stagger = {}) => {
    /** @type {{ id: number; frame?: number; index?: number }[]} */
    const items = Array.from({ length }, (_, id) => ({ id }));
    /** @type {{ id: number; frame?: number }[]} */
    const onStop = Array.from({ length }, (_, id) => ({ id }));

    const result = setStagger({
        arrayDefault: items,
        arrayOnStop: onStop,
        stagger: getStaggerFromProps({ stagger }),
        slowestStagger: { index: 0, frame: 0 },
        fastestStagger: { index: 0, frame: 0 },
    });

    return {
        /** Frame per id (ordine originale dei subscriber). */
        frames: items.map(({ frame }) => frame),
        /** Ordine degli id nell'array restituito. */
        order: result.staggerArray.map(({ id }) => id),
        onStopFrames: result.staggerArrayOnComplete.map(({ frame }) => frame),
        slowest: result.slowestStagger,
        fastest: result.fastestStagger,
        result,
    };
};

/**
 * @param {number} fps
 * @param {() => void} fn
 */
const withInstantFps = (fps, fn) => {
    const previous = MobCore.store.getProp('instantFps');
    MobCore.store.set('instantFps', fps);
    try {
        fn();
    } finally {
        MobCore.store.set('instantFps', previous);
    }
};

test('default di getStaggerFromProps', () => {
    assert.deepEqual(getStaggerFromProps({}), {
        type: 'equal',
        each: 0,
        from: 'start',
        grid: { col: 1, row: 1, direction: 'col' },
        waitComplete: false,
    });
});

test('valori non validi: warning e default', (t) => {
    const warnings = captureConsole(t);
    const stagger = getStaggerFromProps({
        stagger: {
            each: '2',
            from: 'middle',
            waitComplete: 1,
            grid: { col: 'a', row: null, direction: 'diagonal' },
        },
    });
    assert.equal(stagger.each, 0);
    assert.equal(stagger.from, 'start');
    assert.equal(stagger.waitComplete, false);
    assert.deepEqual(stagger.grid, { col: 1, row: 1, direction: 'col' });
    assert.ok(warnings.length >= 4, warnings.join('\n'));
});

test('from: 0 è normalizzato a "start"', () => {
    assert.equal(getStaggerFromProps({ stagger: { from: 0 } }).from, 'start');
    assert.deepEqual(run(4, { each: 2, from: 0 }).frames, [0, 2, 4, 6]);
});

test('from "start": ritardo crescente', () => {
    const { frames, order, slowest, fastest } = run(5, { each: 2 });
    assert.deepEqual(frames, [0, 2, 4, 6, 8]);
    assert.deepEqual(order, [0, 1, 2, 3, 4]);
    assert.deepEqual(slowest, { index: 4, frame: 8 });
    assert.deepEqual(fastest, { index: 0, frame: 0 });
});

test('from "end": ritardo decrescente', () => {
    const { frames, slowest, fastest } = run(5, { each: 2, from: 'end' });
    assert.deepEqual(frames, [8, 6, 4, 2, 0]);
    assert.deepEqual(slowest, { index: 0, frame: 8 });
    assert.deepEqual(fastest, { index: 4, frame: 0 });
});

test('from "center": parte dal centro (dispari) o dai due centrali (pari)', () => {
    assert.deepEqual(
        run(5, { each: 2, from: 'center' }).frames,
        [4, 2, 0, 2, 4]
    );
    assert.deepEqual(run(4, { each: 2, from: 'center' }).frames, [2, 0, 0, 2]);
});

test('from "edges": parte dai due estremi', () => {
    assert.deepEqual(
        run(5, { each: 2, from: 'edges' }).frames,
        [0, 2, 4, 2, 0]
    );
    assert.deepEqual(run(4, { each: 2, from: 'edges' }).frames, [0, 2, 2, 0]);
});

test('from numerico: parte dall’indice dato; oltre la lunghezza usa l’ultimo', () => {
    assert.deepEqual(run(5, { each: 2, from: 1 }).frames, [2, 0, 2, 4, 6]);
    assert.deepEqual(run(4, { each: 1, from: 99 }).frames, [3, 2, 1, 0]);
});

test('from "random": permutazione dei frame di "start"', () => {
    for (let i = 0; i < 20; i++) {
        const { frames } = run(6, { each: 3, from: 'random' });
        assert.deepEqual(
            frames.toSorted((a, b) => a - b),
            [0, 3, 6, 9, 12, 15]
        );
    }
});

test('i callback di onStop ricevono gli stessi frame dei subscriber', () => {
    for (const from of ['start', 'end', 'center', 'edges', 2]) {
        const { frames, onStopFrames } = run(5, { each: 2, from });
        assert.deepEqual(onStopFrames, frames, String(from));
    }
});

test('each è scalato sugli fps: a 120fps i frame raddoppiano', () => {
    withInstantFps(120, () => {
        assert.deepEqual(run(4, { each: 2 }).frames, [0, 4, 8, 12]);
        assert.deepEqual(
            run(4, { each: 2, from: 'end' }).frames,
            [12, 8, 4, 0]
        );
    });
    withInstantFps(30, () => {
        assert.deepEqual(run(3, { each: 4 }).frames, [0, 2, 4]);
        // each 1 a fps bassi resta 1 (altrimenti sarebbe 0).
        assert.deepEqual(run(3, { each: 1 }).frames, [0, 1, 2]);
    });
});

// INCOERENZA 6 (test/docs/INCOERENZE.md), corretta il 2026-12-09: from numerico e "random" usavano
// `each` non scalato sugli fps.
test('ogni from (anche numerico, random e radial) scala each sugli fps allo stesso modo', () => {
    /** @type {[string, Record<string, any>, number][]} */
    const cases = [
        ['start', { from: 'start' }, 5],
        ['end', { from: 'end' }, 5],
        ['center', { from: 'center' }, 5],
        ['edges', { from: 'edges' }, 5],
        ['numerico', { from: 1 }, 5],
        ['numerico oltre la lunghezza', { from: 99 }, 5],
        ['griglia', { grid: { col: 3, row: 2, direction: 'col' } }, 6],
        [
            'radial',
            {
                from: { x: 1, y: 1 },
                grid: { col: 3, row: 3, direction: 'radial' },
            },
            9,
        ],
    ];

    for (const [label, stagger, length] of cases) {
        const at60 = run(length, { each: 2, ...stagger }).frames;
        for (const [fps, factor] of [
            [120, 2],
            [30, 0.5],
        ]) {
            withInstantFps(fps, () => {
                assert.deepEqual(
                    run(length, { each: 2, ...stagger }).frames,
                    at60.map((frame) => (frame ?? 0) * factor),
                    `${label} @${fps}fps`
                );
            });
        }
    }
});

test('from numerico a 120fps: frame raddoppiati', () => {
    withInstantFps(120, () => {
        assert.deepEqual(run(4, { each: 2, from: 1 }).frames, [4, 0, 4, 8]);
    });
});

test('from "random" a 120fps: permutazione dei frame scalati', () => {
    withInstantFps(120, () => {
        for (let i = 0; i < 20; i++) {
            const { frames } = run(4, { each: 2, from: 'random' });
            assert.deepEqual(
                frames.toSorted((a, b) => a - b),
                [0, 4, 8, 12]
            );
        }
    });
});

test('griglia direction "col": lo stagger scorre lungo le colonne, ogni riga uguale', () => {
    // 3 colonne × 2 righe: [0 1 2] / [3 4 5]
    const { frames, order } = run(6, {
        each: 1,
        grid: { col: 3, row: 2, direction: 'col' },
    });
    assert.deepEqual(frames, [0, 1, 2, 0, 1, 2]);
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
});

test('griglia direction "row": lo stagger scorre lungo le righe, ogni colonna uguale', () => {
    const { frames, order } = run(6, {
        each: 1,
        grid: { col: 3, row: 2, direction: 'row' },
    });
    assert.deepEqual(frames, [0, 0, 0, 1, 1, 1]);
    // L'array restituito è riordinato per colonna.
    assert.deepEqual(order, [0, 3, 1, 4, 2, 5]);
});

// INCOERENZA 117 (test/docs/INCOERENZE.md), corretta: i posti vuoti finivano nell'array, senza callback.
test('griglia direction "row" con l\'ultima riga incompleta: solo gli elementi reali, stessi frame', () => {
    // 3 colonne: [0 1 2] / [3 4]
    const { frames, order, onStopFrames } = run(5, {
        each: 1,
        grid: { col: 3, row: 2, direction: 'row' },
    });
    assert.deepEqual(frames, [0, 0, 0, 1, 1]);
    assert.deepEqual(order, [0, 3, 1, 4, 2]);
    assert.deepEqual(onStopFrames, [0, 1, 0, 1, 0]);
});

test('griglia "row" incompleta: slowest e fastest sono elementi reali', () => {
    /** @type {[number, number, number, string][]} */
    const cases = [
        [5, 3, 2, 'start'],
        [4, 3, 4, 'start'],
        [4, 3, 4, 'end'],
        [7, 5, 6, 'center'],
        [7, 5, 6, 'edges'],
        [13, 12, 5, 'start'],
        [3, 2, 1, 'end'],
    ];
    for (const [length, col, row, from] of cases) {
        const label = `${length} elementi, col ${col}, row ${row}, ${from}`;
        const { frames, order, slowest, fastest } = run(length, {
            each: 1,
            from,
            grid: { col, row, direction: 'row' },
        });
        const values = frames.map((frame) => frame ?? NaN);
        assert.equal(order.length, length, label);
        assert.equal(slowest.frame, Math.max(...values), label);
        assert.equal(fastest.frame, Math.min(...values), label);
        assert.equal(values[order[slowest.index]], slowest.frame, label);
        assert.equal(values[order[fastest.index]], fastest.frame, label);
    }
});

test('griglia con from "end" in direction "col"', () => {
    const { frames } = run(6, {
        each: 2,
        from: 'end',
        grid: { col: 3, row: 2, direction: 'col' },
    });
    assert.deepEqual(frames, [4, 2, 0, 4, 2, 0]);
});

/**
 * Radial: il frame è `each` × distanza di Chebyshev dalla cella `from` (anelli quadrati).
 *
 * @param {number} col
 * @param {number} row
 * @param {{ x: number; y: number }} from
 * @param {number} each
 */
const expectedRadial = (col, row, from, each) =>
    Array.from({ length: col * row }, (_, id) => {
        const x = id % col;
        const y = Math.floor(id / col);
        return each * Math.max(Math.abs(x - from.x), Math.abs(y - from.y));
    });

test('radial: anelli concentrici attorno a from {x, y}', () => {
    /** @type {[number, number, { x: number; y: number }][]} */
    const cases = [
        [3, 3, { x: 1, y: 1 }],
        [3, 3, { x: 0, y: 0 }],
        [5, 5, { x: 2, y: 2 }],
        [4, 3, { x: 3, y: 0 }],
        [6, 4, { x: 2, y: 3 }],
    ];

    for (const [col, row, from] of cases) {
        const { frames, order } = run(col * row, {
            each: 2,
            from,
            grid: { col, row, direction: 'radial' },
        });
        assert.deepEqual(
            frames,
            expectedRadial(col, row, from, 2),
            `${col}×${row} da ${JSON.stringify(from)}`
        );
        // Ogni item compare una e una sola volta.
        assert.deepEqual(
            order.toSorted((a, b) => a - b),
            Array.from({ length: col * row }, (_, i) => i)
        );
    }
});

test('radial: index progressivo nell’ordine degli anelli, slowest sull’ultimo anello', () => {
    const { result, slowest, fastest } = run(9, {
        each: 1,
        from: { x: 1, y: 1 },
        grid: { col: 3, row: 3, direction: 'radial' },
    });
    assert.deepEqual(
        result.staggerArray.map(({ index }) => index),
        [0, 1, 2, 3, 4, 5, 6, 7, 8]
    );
    assert.equal(result.staggerArray[0].id, 4);
    assert.deepEqual(slowest, { index: 8, frame: 1 });
    assert.deepEqual(fastest, { index: 0, frame: 0 });
});

test('radial con from non oggetto: parte da {x: 0, y: 0}', () => {
    const { frames } = run(9, {
        each: 1,
        from: 'center',
        grid: { col: 3, row: 3, direction: 'radial' },
    });
    assert.deepEqual(frames, expectedRadial(3, 3, { x: 0, y: 0 }, 1));
});
