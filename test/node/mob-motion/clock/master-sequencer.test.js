/**
 * Master sequencer (`MobTween.createMasterSequencer`): raggruppa più sequencer e inoltra loro draw, duration, stretch,
 * label, onStop, destroy. Pilotato a mano con `draw` e dentro una sync timeline, con createStaggers come nella doc.
 *
 * I valori dei sequencer arrivano con `MobCore.useFrame` (`draw({ useFrame: true })`): un frame del clock finto dopo
 * il draw (vedi sequencer.test.js).
 *
 * Spec: docs/data/mob-motion/sequencer.json ("masterSequencer"), docs/snippets/mob-motion/master-sequencer.js;
 * JSDoc di src/js/mob/mob-motion/animation/sequencer/mob-master-sequencer.js.
 */
import { advance, getNow } from '../../../infra/fake-browser.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { guardLoopStop, setupClock, track } from './helpers.js';

const { MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');

const HZ = 60;
const frame = () => advance(1000 / HZ, HZ);

before(() => setupClock(HZ));
guardLoopStop(HZ);

/**
 * Sequencer lineare 0 → 100 sulla prop `x`, tra `start` e `end`, con l'ultimo valore ricevuto.
 *
 * @param {{ start?: number; end?: number; duration?: number }} [options]
 */
const linear = ({ start = 0, end = 10, duration = 10 } = {}) => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration,
    }).goTo({ x: 100 }, { start, end });
    /** @type {number[]} */
    const values = [];
    sequencer.subscribe(({ x }) => values.push(x));
    return { sequencer, values, last: () => values.at(-1) };
};

test('draw: inoltrato a tutti i sequencer aggiunti, ognuno con i suoi segmenti', async () => {
    const master = MobTween.createMasterSequencer();
    const a = linear();
    const b = linear({ start: 5, end: 10 });
    master.add(a.sequencer);
    master.add(b.sequencer);

    master.draw({ partial: 5, isLastDraw: false, useFrame: true });
    await frame();
    assert.deepEqual([a.last(), b.last()], [50, 0]);

    master.draw({ partial: 7.5, isLastDraw: false, useFrame: true });
    await frame();
    assert.deepEqual([a.last(), b.last()], [75, 50]);

    master.destroy();
});

test('getType: "sequencer" (accettato da syncTimeline/scrollTrigger come un sequencer)', () => {
    const master = MobTween.createMasterSequencer();
    assert.equal(master.getType(), 'sequencer');
});

test('getDuration: quella del primo sequencer, 0 senza figli; setDuration inoltrata a tutti', () => {
    const master = MobTween.createMasterSequencer();
    assert.equal(master.getDuration(), 0);
    const a = linear({ duration: 10 });
    const b = linear({ duration: 20, end: 20 });
    master.add(a.sequencer);
    master.add(b.sequencer);
    assert.equal(master.getDuration(), 10);
    master.setDuration(40);
    assert.deepEqual(
        [a.sequencer.getDuration(), b.sequencer.getDuration()],
        [40, 40]
    );
    assert.equal(master.getDuration(), 40);
    master.destroy();
});

test('getLabels: label di tutti i figli in ordine; setStretchFactor inoltrato (label scalate)', () => {
    const master = MobTween.createMasterSequencer();
    const a = linear();
    const b = linear();
    a.sequencer.label('a-half', 5);
    b.sequencer.label('b-end', 10);
    master.add(a.sequencer);
    master.add(b.sequencer);
    assert.deepEqual(
        master.getLabels().map(({ name, time }) => [name, time]),
        [
            ['a-half', 5],
            ['b-end', 10],
        ]
    );
    // Il parametro è la durata di destinazione (fattore = valore / duration): 20 su 10 raddoppia.
    master.setStretchFactor(20);
    assert.deepEqual(
        master.getLabels().map(({ name, time }) => [name, time]),
        [
            ['a-half', 10],
            ['b-end', 20],
        ]
    );
    master.destroy();
});

test('isLastDraw: onStop di ogni figlio', async () => {
    const master = MobTween.createMasterSequencer();
    const a = linear();
    const b = linear();
    /** @type {string[]} */
    const stops = [];
    a.sequencer.onStop(({ x }) => stops.push(`a:${x}`));
    b.sequencer.onStop(({ x }) => stops.push(`b:${x}`));
    master.add(a.sequencer);
    master.add(b.sequencer);
    master.draw({ partial: 5, isLastDraw: false, useFrame: true });
    await frame();
    assert.deepEqual(stops, []);
    master.draw({ partial: 10, isLastDraw: true, useFrame: true });
    await frame();
    await frame();
    assert.deepEqual(stops.sort(), ['a:100', 'b:100']);
    master.destroy();
});

test('con createStaggers: un sequencer per item, ciascuno animato nella sua finestra start/end', async () => {
    const items = [{ id: 0 }, { id: 1 }, { id: 2 }];
    const master = MobTween.createMasterSequencer();
    const rows = MobTween.createStaggers({
        items,
        duration: 10,
        stagger: { each: 2 },
    }).map(({ item, start, end }) => {
        const row = linear({ start, end });
        master.add(row.sequencer);
        return { id: item.id, start, end, ...row };
    });
    assert.equal(rows.length, 3);
    // Finestre diverse: l'item 0 parte per primo.
    assert.ok(rows[0].start < rows[2].start, JSON.stringify(rows));

    for (const partial of [0, 2.5, 5, 7.5, 10]) {
        master.draw({ partial, isLastDraw: false, useFrame: true });
        await frame();
        for (const { id, start, end, last } of rows) {
            const progress = Math.min(
                1,
                Math.max(0, (partial - start) / (end - start))
            );
            assert.ok(
                Math.abs((last() ?? NaN) - progress * 100) < 0.001,
                `item ${id} a ${partial}: ${last()} (finestra ${start}–${end})`
            );
        }
    }
    master.destroy();
});

test('dentro una sync timeline: la timeline pilota tutti i figli fino ai valori finali', async () => {
    const master = MobTween.createMasterSequencer();
    const a = linear();
    const b = linear({ start: 5, end: 10 });
    master.add(a.sequencer);
    master.add(b.sequencer);
    const timeline = MobTimeline.createSyncTimeline({ duration: 1000 }).add(
        master
    );
    const start = getNow();
    const play = track(timeline.play());
    await advance(500, HZ);
    // Metà timeline: a circa a metà (3 frame di avvio, più uno di margine), b appena partito.
    const elapsed = getNow() - start;
    assert.ok(
        Math.abs((a.last() ?? NaN) - elapsed / 10) <= 4000 / HZ / 10,
        `a a ${elapsed}ms: ${a.last()}`
    );
    assert.ok((b.last() ?? NaN) <= 8, `b a ${elapsed}ms: ${b.last()}`);
    await advance(1000, HZ);
    assert.equal(play.state, 'resolved');
    assert.deepEqual([a.last(), b.last()], [100, 100]);
    timeline.destroy();
});

test('destroy: distrugge i figli (nessun valore dopo) e svuota la lista', async () => {
    const master = MobTween.createMasterSequencer();
    const a = linear();
    master.add(a.sequencer);
    master.draw({ partial: 5, isLastDraw: false, useFrame: true });
    await frame();
    const count = a.values.length;
    master.destroy();
    assert.equal(master.getDuration(), 0);
    a.sequencer.draw({ partial: 8, isLastDraw: false, useFrame: true });
    await frame();
    assert.equal(a.values.length, count);
});
