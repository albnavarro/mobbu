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

const { MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');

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

// A differenza di time tween, spring e lerp (funzione letta una volta per chiamata), il sequencer conserva la funzione e
// la rilegge a ogni draw, anche quando il valore è fermo a un estremo del segmento.
test('valori dinamici: funzione riletta a ogni draw anche fuori dal segmento', async () => {
    let target = 100;
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goTo({ x: () => target }, { start: 0, end: 5 });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(8))?.x, 100);
    target = 30;
    assert.equal((await drawAt(8))?.x, 30);
    sequencer.destroy();
});

test('valori dinamici: goFrom rilegge la funzione di partenza a ogni draw', async () => {
    let from = 100;
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goFrom({ x: () => from });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(0))?.x, 100);
    assert.equal((await drawAt(5))?.x, 50);
    from = 200;
    assert.equal((await drawAt(0))?.x, 200);
    assert.equal((await drawAt(5))?.x, 100);
    sequencer.destroy();
});

test('valori dinamici: goFromTo rilegge entrambe le funzioni a ogni draw', async () => {
    let from = 0;
    let to = 100;
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    sequencer.goFromTo({ x: () => from }, { x: () => to });
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(5))?.x, 50);
    from = 100;
    to = 300;
    assert.equal((await drawAt(5))?.x, 200);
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

// Getter: getType, getDuration, getLabels. Il sequencer non espone i valori (solo subscribe/draw).

test('getDuration: duration del costruttore; non numerica → warning e default 10', (t) => {
    const warnings = captureConsole(t);
    assert.equal(
        MobTween.createSequencer({
            data: { x: 0 },
            duration: 40,
        }).getDuration(),
        40
    );
    assert.equal(
        MobTween.createSequencer({
            data: { x: 0 },
            duration: 2.5,
        }).getDuration(),
        2.5
    );
    assert.deepEqual(warnings, []);
    assert.equal(
        // @ts-ignore
        MobTween.createSequencer({
            data: { x: 0 },
            duration: 'x',
        }).getDuration(),
        10
    );
    assert.equal(warnings.length, 1);
});

test('getLabels: vuoto senza label, ordine di inserimento, duplicati conservati', () => {
    const sequencer = MobTween.createSequencer({ data: { x: 0 } });
    assert.deepEqual(sequencer.getLabels(), []);
    sequencer.label('b', 6).label('a', 2).label('b', 8);
    assert.deepEqual(sequencer.getLabels(), [
        { name: 'b', time: 6 },
        { name: 'a', time: 2 },
        { name: 'b', time: 8 },
    ]);
    sequencer.destroy();
});

test('setDuration cambia la base di setStretchFactor', () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    }).label('m', 10);
    sequencer.setDuration(20);
    sequencer.setStretchFactor(40);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 20 }]);
    assert.equal(sequencer.getDuration(), 20);
    sequencer.destroy();
});

test('setDuration dopo syncTimeline.add: il fattore è ricalcolato sulla nuova durata del sequencer', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    })
        .goTo({ x: 100 }, { start: 0, end: 10 })
        .label('m', 5);
    const { drawAt } = recorder(sequencer);
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(sequencer);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 500 }]);
    // Durata doppia: le stesse unità occupano metà della timeline.
    sequencer.setDuration(20);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 250 }]);
    assert.deepEqual(await drawAt(250), { x: 50 });
    assert.deepEqual(await drawAt(500), { x: 100 });
    sequencer.destroy();
});

test('syncTimeline.setDuration: i sequencer già aggiunti sono scalati sulla nuova durata', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    })
        .goTo({ x: 100 }, { start: 0, end: 10 })
        .label('m', 5);
    const { drawAt } = recorder(sequencer);
    const timeline = MobTimeline.createSyncTimeline({ duration: 1000 }).add(
        sequencer
    );
    timeline.setDuration(2000);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 1000 }]);
    assert.deepEqual(await drawAt(1000), { x: 50 });
    assert.deepEqual(await drawAt(2000), { x: 100 });
    timeline.destroy();
});

test('syncTimeline.setDuration non valida (0, negativa, non numerica): warning, durata e scala invariate', (t) => {
    const warnings = captureConsole(t);
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    }).label('m', 5);
    const timeline = MobTimeline.createSyncTimeline({ duration: 1000 }).add(
        sequencer
    );
    for (const value of [0, -5, 'abc']) {
        // @ts-ignore
        assert.equal(timeline.setDuration(value), timeline);
    }
    assert.equal(warnings.length, 3);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 500 }]);
    timeline.destroy();
});

test('sync timeline: add scala le label sulla durata della timeline', () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    }).label('m', 5);
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(sequencer);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 500 }]);
    assert.equal(sequencer.getDuration(), 10);
    sequencer.destroy();
});

// INCOERENZA 34 (corretta): restituiva l’array interno.
test('getLabels restituisce una copia: modificarla non cambia le label', () => {
    const sequencer = MobTween.createSequencer({ data: { x: 0 } });
    sequencer.label('a', 2);
    const labels = sequencer.getLabels();
    labels.push({ name: 'hack', time: 9 });
    labels[0].time = 99;
    assert.deepEqual(sequencer.getLabels(), [{ name: 'a', time: 2 }]);
    sequencer.destroy();
});

// INCOERENZA 35 (corretta): ogni chiamata scalava i valori già scalati; quanto aggiunto dopo restava non scalato.
// Il sequencer conserva segmenti, label e add in unità sue e ricalcola i valori scalati con l'ultimo fattore.
test('setStretchFactor ripetuto (stesso sequencer in due timeline) scala dai valori originali', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    })
        .goTo({ x: 100 }, { start: 0, end: 10 })
        .label('m', 5);
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(sequencer);
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(sequencer);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 500 }]);
    const { drawAt } = recorder(sequencer);
    assert.equal((await drawAt(500))?.x, 50);
    sequencer.destroy();
});

test('due timeline di durata diversa: vale l’ultima', () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    }).label('m', 5);
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(sequencer);
    MobTimeline.createSyncTimeline({ duration: 200 }).add(sequencer);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 100 }]);
    sequencer.destroy();
});

test('goTo, label e add dopo syncTimeline.add sono scalati come quelli precedenti', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0, y: 0 },
        duration: 10,
    });
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(sequencer);
    /** @type {number[]} */
    const adds = [];
    // goTo senza range: tutta la duration del sequencer, quindi tutta la timeline.
    sequencer
        .goTo({ x: 100 })
        .goTo({ y: 100 }, { start: 5, end: 10 })
        .label('m', 5)
        .add(({ value }) => adds.push(value), 5);
    assert.deepEqual(sequencer.getLabels(), [{ name: 'm', time: 500 }]);

    const { drawAt } = recorder(sequencer);
    assert.deepEqual(await drawAt(250), { x: 25, y: 0 });
    assert.deepEqual(await drawAt(750), { x: 75, y: 50 });
    assert.deepEqual(await drawAt(1000), { x: 100, y: 100 });
    // 250: chiamata forzata del primo draw (prima della soglia, nessuna direzione in avanti); poi 500 superata a 750.
    assert.deepEqual(adds, [250, 750]);
    sequencer.destroy();
});

test('master sequencer: figlio aggiunto dopo syncTimeline.add riceve la scala', () => {
    const master = MobTween.createMasterSequencer();
    const first = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    }).label('a', 2);
    master.add(first);
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(master);
    const late = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    }).label('b', 4);
    master.add(late);
    assert.deepEqual(master.getLabels(), [
        { name: 'a', time: 200 },
        { name: 'b', time: 400 },
    ]);
    first.destroy();
    late.destroy();
});

// INCOERENZA 43 (corretta): dopo destroy() il master applicava ancora la scala della timeline ai figli nuovi.
test('master sequencer: dopo destroy un figlio nuovo non riceve la scala precedente', () => {
    const master = MobTween.createMasterSequencer();
    MobTimeline.createSyncTimeline({ duration: 1000 }).add(master);
    master.destroy();
    const late = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    }).label('b', 4);
    master.add(late);
    assert.deepEqual(master.getLabels(), [{ name: 'b', time: 4 }]);
    late.destroy();
});

// INCOERENZA 43 (corretta): dopo setDuration un goTo senza `end` si fermava alla durata precedente.
test('setDuration: un goTo senza end arriva alla nuova durata, i segmenti già aggiunti restano', async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0, y: 0 },
        duration: 10,
    }).goTo({ x: 100 });
    sequencer.setDuration(20);
    sequencer.goTo({ y: 100 });
    const { drawAt } = recorder(sequencer);
    assert.deepEqual(await drawAt(10), { x: 100, y: 50 });
    assert.deepEqual(await drawAt(20), { x: 100, y: 100 });
    sequencer.destroy();
});

// INCOERENZA 36 (corretta): duration 0/negativa e setDuration non numerica erano accettate senza warning.
test('duration 0 o negativa, setDuration non numerica: warning, valore non accettato', (t) => {
    const warnings = captureConsole(t);
    assert.equal(
        MobTween.createSequencer({
            data: { x: 0 },
            duration: 0,
        }).getDuration(),
        10
    );
    assert.equal(
        MobTween.createSequencer({
            data: { x: 0 },
            duration: -5,
        }).getDuration(),
        10
    );
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        duration: 10,
    });
    // @ts-ignore
    sequencer.setDuration('abc');
    assert.equal(sequencer.getDuration(), 10);
    assert.equal(warnings.length, 3);
});

// INCOERENZA 37 (corretta): label() accettava qualsiasi valore.
test('label con nome non stringa o tempo non numerico: warning, label scartata (come add)', (t) => {
    const warnings = captureConsole(t);
    const sequencer = MobTween.createSequencer({ data: { x: 0 } });
    // @ts-ignore
    sequencer.label(5, 3);
    // @ts-ignore
    sequencer.label('a', 'x');
    assert.deepEqual(sequencer.getLabels(), []);
    assert.equal(warnings.length, 2);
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

/**
 * Frame in cui ogni subscriber riceve il primo valore dopo un `draw`.
 *
 * @param {any} sequencer
 * @param {number[][]} received
 */
const firstFrames = async (sequencer, received) => {
    for (const list of received) list.length = 0;
    sequencer.draw({ partial: 5, useFrame: true });
    for (let i = 0; i < 12; i++) {
        await frame();
        for (const list of received)
            if (list.length > 0 && list.length < 2) list.push(i);
    }
    return received.map(([, at]) => at);
};

// INCOERENZA 117 (test/docs/INCOERENZE.md), corretta: "cb is not a function" a ogni draw.
test("stagger a griglia per righe incompleta: nessun errore, una riga dopo l'altra", async () => {
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        stagger: { each: 2, grid: { col: 3, row: 2, direction: 'row' } },
    });
    sequencer.goTo({ x: 100 });
    const received = Array.from(
        { length: 5 },
        () => /** @type {number[]} */ ([])
    );
    for (const list of received) sequencer.subscribe(({ x }) => list.push(x));
    sequencer.initializeStagger();
    const [first, , , second] = await firstFrames(sequencer, received);
    assert.deepEqual(await firstFrames(sequencer, received), [
        first,
        first,
        first,
        second,
        second,
    ]);
    assert.equal(second - first, 2);
    sequencer.destroy();
});

test('stagger con più colonne che subscriber: warning, applicato quando i subscriber bastano', async (t) => {
    const warnings = captureConsole(t);
    const sequencer = MobTween.createSequencer({
        data: { x: 0 },
        stagger: { each: 2, grid: { col: 3, row: 1, direction: 'col' } },
    });
    sequencer.goTo({ x: 100 });
    const received = Array.from(
        { length: 3 },
        () => /** @type {number[]} */ ([])
    );
    sequencer.subscribe(({ x }) => received[0].push(x));
    sequencer.subscribe(({ x }) => received[1].push(x));
    sequencer.initializeStagger();
    assert.equal(warnings.length, 1);

    sequencer.subscribe(({ x }) => received[2].push(x));
    sequencer.initializeStagger();
    assert.equal(warnings.length, 1);
    const [a, b, c] = await firstFrames(sequencer, received);
    assert.deepEqual([b - a, c - b], [2, 2]);
    sequencer.destroy();
});
