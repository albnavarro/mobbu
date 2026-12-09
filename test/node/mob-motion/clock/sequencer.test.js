/**
 * Sequencer pilotato a mano con `draw({ partial, useFrame: true })`: valori interpolati a progressi noti.
 *
 * `draw` calcola subito i valori, ma i subscriber ricevono il risultato con `MobCore.useFrame`: serve un frame del clock
 * finto. Senza `useFrame: true`, `draw` passa prima da `useNextTick` (un frame in più).
 *
 * Spec: docs/data/mob-motion/sequencer.json, docs/snippets/mob-motion/sequencer-*.js.
 */
import { advance, warmup } from '../../../infra/fake-browser.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { captureConsole } from '../../mob-core/store/helpers.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');

const HZ = 60;
const frame = () => advance(1000 / HZ, HZ);

before(() => warmup(HZ));

/**
 * Crea il sequencer, registra un subscriber e restituisce `drawAt(partial)` → ultimo valore ricevuto.
 *
 * @param {import('../../../../src/js/mob/mob-motion/animation/sequencer/mob-sequencer.js').default} sequencer
 */
const recorder = (sequencer) => {
    /** @type {Record<string, number>[]} */
    const values = [];
    sequencer.subscribe((value) => values.push({ ...value }));

    /**
     * @param {number} partial
     * @param {Partial<{ isLastDraw: boolean; direction: string }>} [options]
     */
    const drawAt = async (partial, options = {}) => {
        sequencer.draw({ partial, useFrame: true, ...options });
        await frame();
        return values.at(-1);
    };

    return { values, drawAt };
};

test('duration di default 10, valori iniziali da data', async () => {
    const sequencer = MobTween.createSequencer({ data: { x: 5, y: -1 } });
    assert.equal(sequencer.getDuration(), 10);
    const { drawAt } = recorder(sequencer);
    assert.deepEqual(await drawAt(0), { x: 5, y: -1 });
    sequencer.destroy();
});

test('goTo senza range: interpola su tutta la duration', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: 100 });
    const { drawAt } = recorder(sequencer);
    assert.deepEqual(await drawAt(0), { x: 0 });
    assert.deepEqual(await drawAt(5), { x: 50 });
    assert.deepEqual(await drawAt(10), { x: 100 });
    sequencer.destroy();
});

test('goTo con start/end: fermo prima, interpolato dentro, fermo dopo', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: 100 }, { start: 2, end: 6 });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(1))?.x, 0);
    assert.equal((await drawAt(2))?.x, 0);
    assert.equal((await drawAt(3))?.x, 25);
    assert.equal((await drawAt(4))?.x, 50);
    assert.equal((await drawAt(6))?.x, 100);
    assert.equal((await drawAt(9))?.x, 100);
    sequencer.destroy();
});

test('più segmenti sulla stessa prop si concatenano, in avanti e all’indietro', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer
        .goTo({ x: 100 }, { start: 2, end: 6 })
        .goTo({ x: 0 }, { start: 8, end: 10 });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(7))?.x, 100);
    assert.equal((await drawAt(9))?.x, 50);
    assert.equal((await drawAt(10))?.x, 0);
    // Stessi progressi all'indietro: stessi valori.
    assert.equal((await drawAt(9))?.x, 50);
    assert.equal((await drawAt(7))?.x, 100);
    assert.equal((await drawAt(3))?.x, 25);
    assert.equal((await drawAt(0))?.x, 0);
    sequencer.destroy();
});

test('prop indipendenti con ease diversi', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0, y: 0 },
        duration: 10,
    });
    sequencer
        .goTo({ x: 100 }, { start: 0, end: 10 })
        .goTo({ y: 100 }, { start: 0, end: 10, ease: 'easeInQuad' });
    const { drawAt } = recorder(sequencer);
    assert.deepEqual(await drawAt(5), { x: 50, y: 25 });
    assert.deepEqual(await drawAt(10), { x: 100, y: 100 });
    sequencer.destroy();
});

test('ease del costruttore usato come default dei goTo', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
        ease: 'easeOutQuad',
    });
    sequencer.goTo({ x: 100 });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(5))?.x, 75);
    sequencer.destroy();
});

test('i valori sono arrotondati a 4 decimali', async () => {
    const sequencer = MobTween.createSequencer({ data: { x: 0 }, duration: 3 });
    sequencer.goTo({ x: 1 });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(1))?.x, 0.3333);
    sequencer.destroy();
});

test('goFrom: dal valore dato al valore corrente', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goFrom({ x: 50 }, { start: 0, end: 10 });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(0))?.x, 50);
    assert.equal((await drawAt(5))?.x, 25);
    assert.equal((await drawAt(10))?.x, 0);
    sequencer.destroy();
});

test('goFromTo: tra due valori dati; prima di start vale ancora data', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goFromTo({ x: 20 }, { x: 40 }, { start: 5, end: 10 });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(0))?.x, 0);
    assert.equal((await drawAt(5))?.x, 20);
    assert.equal((await drawAt(7.5))?.x, 30);
    assert.equal((await drawAt(10))?.x, 40);
    sequencer.destroy();
});

test('goFromTo con chiavi diverse: warning, ignorato', async (t) => {
    const warnings = captureConsole(t);
    const sequencer = MobTween.createSequencer({
        data: { x: 0, y: 0 },
        duration: 10,
    });
    sequencer.goFromTo({ x: 20 }, { y: 40 });
    const { drawAt } = recorder(sequencer);
    assert.deepEqual(await drawAt(10), { x: 0, y: 0 });
    assert.equal(warnings.length, 1);
    sequencer.destroy();
});

test('goTo con start/end non numerici: warning, ignorato', async (t) => {
    const warnings = captureConsole(t);
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    // @ts-ignore
    sequencer.goTo({ x: 100 }, { start: '2', end: null });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(10))?.x, 0);
    assert.equal(warnings.length, 2);
    sequencer.destroy();
});

test('valori dinamici: funzioni lette a ogni draw', async () => {
    let target = 100;
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: () => target });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(5))?.x, 50);
    target = 200;
    assert.equal((await drawAt(5))?.x, 100);
    sequencer.destroy();
});

test('draw senza useFrame: valori consegnati dopo due frame (nextTick + frame)', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: 10 });
    /** @type {number[]} */
    const values = [];
    sequencer.subscribe(({ x }) => values.push(x));
    sequencer.draw({ partial: 5 });
    assert.deepEqual(values, []);
    await frame();
    assert.deepEqual(values, []);
    await frame();
    assert.deepEqual(values, [5]);
    sequencer.destroy();
});

test('unsubscribe di subscribe', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: 10 });
    let calls = 0;
    const unsubscribe = sequencer.subscribe(() => calls++);
    sequencer.draw({ partial: 5, useFrame: true });
    await frame();
    unsubscribe();
    sequencer.draw({ partial: 6, useFrame: true });
    await frame();
    assert.equal(calls, 1);
    sequencer.destroy();
});

test('onStop scatta solo con isLastDraw', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: 10 });
    /** @type {number[]} */
    const stops = [];
    sequencer.onStop(({ x }) => stops.push(x));
    const { drawAt } = recorder(sequencer);
    await drawAt(5);
    await drawAt(8);
    assert.deepEqual(stops, []);
    await drawAt(10, { isLastDraw: true });
    assert.deepEqual(stops, [10]);
    sequencer.destroy();
});

test('add: forzato al primo draw, poi solo quando si supera la soglia', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    /** @type {[string, number, boolean][]} */
    const calls = [];
    sequencer.add(({ direction, value, isForced }) => {
        calls.push([direction, value, isForced]);
    }, 4);
    const { drawAt } = recorder(sequencer);

    // Primo draw prima della soglia: forzato, backward.
    await drawAt(0);
    assert.deepEqual(calls, [['backward', 0, true]]);

    // Arrivare esattamente sulla soglia non basta: serve superarla.
    await drawAt(4);
    assert.equal(calls.length, 1);
    await drawAt(6);
    assert.deepEqual(calls.at(-1), ['forward', 6, false]);

    // Avanti oltre la soglia: niente.
    await drawAt(8);
    assert.equal(calls.length, 2);

    // Indietro oltre la soglia.
    await drawAt(3);
    assert.deepEqual(calls.at(-1), ['backward', 3, false]);
    assert.equal(calls.length, 3);
    sequencer.destroy();
});

test('add: primo draw oltre la soglia → forzato forward', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    /** @type {[string, number, boolean][]} */
    const calls = [];
    sequencer.add(({ direction, value, isForced }) => {
        calls.push([direction, value, isForced]);
    }, 4);
    const { drawAt } = recorder(sequencer);
    await drawAt(7);
    assert.deepEqual(calls, [['forward', 7, true]]);
    sequencer.destroy();
});

test('add con argomenti non validi: warning, ignorato', (t) => {
    const warnings = captureConsole(t);
    const sequencer = MobTween.createSequencer({ data: { x: 0 } });
    // @ts-ignore
    sequencer.add('nope', 2);
    // @ts-ignore
    sequencer.add(() => {}, '2');
    assert.equal(warnings.length, 2);
    sequencer.destroy();
});

test('label e getLabels', () => {
    const sequencer = MobTween.createSequencer({ data: { x: 0 } });
    sequencer.label('start', 0).label('middle', 5);
    assert.deepEqual(sequencer.getLabels(), [
        { name: 'start', time: 0 },
        { name: 'middle', time: 5 },
    ]);
    sequencer.destroy();
});

test('setStretchFactor scala segmenti, label e add; getDuration invariata', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: 100 }, { start: 2, end: 4 }).label('end', 4);
    /** @type {number[]} */
    const adds = [];
    sequencer.add(({ value }) => adds.push(value), 5);

    sequencer.setStretchFactor(1000);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'end', time: 400 }]);
    assert.equal(sequencer.getDuration(), 10);

    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(200))?.x, 0);
    assert.equal((await drawAt(300))?.x, 50);
    assert.equal((await drawAt(400))?.x, 100);
    // 200: chiamata forzata del primo draw; poi la soglia scalata (500) superata a 600.
    assert.deepEqual(adds, [200]);
    await drawAt(600);
    assert.deepEqual(adds, [200, 600]);
    sequencer.destroy();
});

test('setDuration / getDuration', () => {
    const sequencer = MobTween.createSequencer({ data: { x: 0 } });
    sequencer.setDuration(30);
    assert.equal(sequencer.getDuration(), 30);
    assert.equal(sequencer.getType(), 'sequencer');
    sequencer.destroy();
});

test('destroy: nessun valore consegnato dopo', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: 10 });
    let calls = 0;
    sequencer.subscribe(() => calls++);
    sequencer.destroy();
    sequencer.draw({ partial: 5, useFrame: true });
    await frame();
    assert.equal(calls, 0);
});
