/**
 * Metodi di lettura dello stato di time tween, spring e lerp: `get`, `getInitialData`, `getFrom`, `getTo`,
 * `getFromNativeType`, `getToNativeType`, `getType`, `getId`, `getRelative`, `isActive`.
 *
 * Contratto comune ai tre tween, una sola frequenza (60Hz): i getter non dipendono dagli fps. Le differenze tra i tipi
 * sono dichiarate nei singoli test.
 *
 * Spec: docs/data/mob-motion/tween-spring-lerp.json (sezione "State getters").
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance } from '../../../infra/fake-browser.js';
import { guardLoopStop, setupClock, track } from './helpers.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');

const HZ = 60;
const run = (/** @type {number} */ ms) => advance(ms, HZ);

/** Tempo sufficiente perché ogni tween arrivi a destinazione. */
const SETTLE = 4000;

/** @type {Record<string, { type: string; create: (data: Record<string, number>, options?: Record<string, any>) => any }>} */
const KINDS = {
    'time tween': {
        type: 'TWEEN',
        create: (data, options = {}) =>
            MobTween.createTimeTween({ data, duration: 200, ...options }),
    },
    spring: {
        type: 'SPRING',
        create: (data, options = {}) =>
            MobTween.createSpring({ data, ...options }),
    },
    lerp: {
        type: 'LERP',
        create: (data, options = {}) =>
            MobTween.createLerp({ data, ...options }),
    },
};

/**
 * Tutti i getter in un oggetto, per confronti compatti.
 *
 * @param {any} tween
 */
const state = (tween) => ({
    get: tween.get(),
    from: tween.getFrom(),
    to: tween.getTo(),
    initial: tween.getInitialData(),
});

before(() => setupClock(HZ));
guardLoopStop(HZ);

for (const [kind, { type, create }] of Object.entries(KINDS)) {
    test(`${kind}: prima di ogni chiamata tutti i getter restituiscono data`, () => {
        const tween = create({ x: 10, y: 0 });
        const data = { x: 10, y: 0 };
        assert.deepEqual(state(tween), {
            get: data,
            from: data,
            to: data,
            initial: data,
        });
        assert.deepEqual(tween.getFromNativeType(), data);
        assert.deepEqual(tween.getToNativeType(), data);
        assert.equal(tween.isActive(), false);
        tween.destroy();
    });

    test(`${kind}: getType e getId (stringa univoca per istanza)`, () => {
        const a = create({ x: 0 });
        const b = create({ x: 0 });
        assert.equal(a.getType(), type);
        assert.equal(typeof a.getId(), 'string');
        assert.ok(a.getId().length > 0);
        assert.notEqual(a.getId(), b.getId());
        assert.equal(a.getId(), a.getId());
        a.destroy();
        b.destroy();
    });

    test(`${kind}: i getter restituiscono copie, modificarle non cambia il tween`, () => {
        const tween = create({ x: 10 });
        for (const getter of [
            'get',
            'getFrom',
            'getTo',
            'getInitialData',
            'getFromNativeType',
            'getToNativeType',
        ]) {
            tween[getter]().x = 999;
        }
        assert.deepEqual(state(tween), {
            get: { x: 10 },
            from: { x: 10 },
            to: { x: 10 },
            initial: { x: 10 },
        });
        tween.destroy();
    });

    test(`${kind}: goTo, stato alla chiamata, in corsa e all'arrivo`, async () => {
        const tween = create({ x: 10, y: 0 });
        const promise = track(tween.goTo({ x: 100 }));

        // Alla chiamata: destinazione già impostata, il movimento parte dal frame successivo.
        assert.deepEqual(tween.getTo(), { x: 100, y: 0 });
        assert.deepEqual(tween.get(), { x: 10, y: 0 });
        assert.equal(tween.isActive(), false);

        await run(50);
        const { x } = tween.get();
        assert.ok(x > 10 && x < 100, `x in corsa: ${x}`);
        assert.deepEqual(tween.getFrom(), { x: 10, y: 0 });
        assert.deepEqual(tween.getTo(), { x: 100, y: 0 });
        assert.equal(tween.isActive(), true);

        await run(SETTLE);
        assert.equal(promise.state, 'resolved');
        assert.deepEqual(state(tween), {
            get: { x: 100, y: 0 },
            from: { x: 100, y: 0 },
            to: { x: 100, y: 0 },
            initial: { x: 10, y: 0 },
        });
        assert.equal(tween.isActive(), false);
        tween.destroy();
    });

    test(`${kind}: goFrom salta subito al valore di partenza, getTo è il valore corrente`, async () => {
        const tween = create({ x: 10 });
        track(tween.goFrom({ x: 40 }));
        assert.deepEqual(tween.get(), { x: 40 });
        assert.deepEqual(tween.getFrom(), { x: 40 });
        assert.deepEqual(tween.getTo(), { x: 10 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 10 });
        tween.destroy();
    });

    test(`${kind}: goFromTo imposta partenza e destinazione, salta subito alla partenza`, async () => {
        const tween = create({ x: 10 });
        track(tween.goFromTo({ x: 1 }, { x: 2 }));
        assert.deepEqual(tween.get(), { x: 1 });
        assert.deepEqual(tween.getFrom(), { x: 1 });
        assert.deepEqual(tween.getTo(), { x: 2 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 2 });
        assert.deepEqual(tween.getInitialData(), { x: 10 });
        tween.destroy();
    });

    test(`${kind}: set e setImmediate allineano valore, from e to`, async () => {
        const tween = create({ x: 10 });
        tween.setImmediate({ x: 3 });
        assert.deepEqual(state(tween), {
            get: { x: 3 },
            from: { x: 3 },
            to: { x: 3 },
            initial: { x: 10 },
        });
        track(tween.set({ x: 4 }));
        assert.deepEqual(tween.get(), { x: 4 });
        await run(100);
        assert.deepEqual(state(tween), {
            get: { x: 4 },
            from: { x: 4 },
            to: { x: 4 },
            initial: { x: 10 },
        });
        tween.destroy();
    });

    test(`${kind}: stop allinea from e to al valore raggiunto`, async () => {
        const tween = create({ x: 0 });
        track(tween.goTo({ x: 100 }));
        await run(50);
        tween.stop();
        const { x } = tween.get();
        assert.ok(x > 0 && x < 100, `x allo stop: ${x}`);
        assert.deepEqual(tween.getFrom(), { x });
        assert.deepEqual(tween.getTo(), { x });
        assert.equal(tween.isActive(), false);
        tween.destroy();
    });

    test(`${kind}: reverse inverte from e to delle sole chiavi passate`, async () => {
        const tween = create({ x: 100, y: 7 });
        track(tween.goTo({ x: 50 }, { reverse: true }));
        assert.deepEqual(tween.getFrom(), { x: 50, y: 7 });
        assert.deepEqual(tween.getTo(), { x: 100, y: 7 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 100, y: 7 });
        tween.destroy();
    });

    test(`${kind}: getInitialData non cambia con le animazioni, resetData ci riporta tutti i getter`, async () => {
        const tween = create({ x: 10, y: 0 });
        track(tween.goTo({ x: 50, y: 20 }));
        await run(SETTLE);
        assert.deepEqual(tween.getInitialData(), { x: 10, y: 0 });
        tween.resetData();
        assert.deepEqual(state(tween), {
            get: { x: 10, y: 0 },
            from: { x: 10, y: 0 },
            to: { x: 10, y: 0 },
            initial: { x: 10, y: 0 },
        });
        tween.destroy();
    });

    // Contratto delle timeline (`isActive()` = non fermata): in pausa la corsa è ancora viva (Promise pendente).
    // INCOERENZA 32 (corretta): spring e lerp restituivano false.
    test(`${kind}: isActive resta true in pausa, false dopo stop o senza corsa`, async () => {
        const tween = create({ x: 0 });
        tween.pause();
        assert.equal(tween.isActive(), false, 'pausa senza corsa');
        tween.resume();

        track(tween.goTo({ x: 100 }));
        await run(50);
        tween.pause();
        assert.equal(tween.isActive(), true, 'in pausa');
        await run(100);
        assert.equal(tween.isActive(), true, 'in pausa, frame dopo');
        tween.resume();
        await run(SETTLE);
        assert.equal(tween.isActive(), false, 'arrivato');

        track(tween.goTo({ x: 0 }));
        await run(50);
        tween.pause();
        tween.stop();
        assert.equal(tween.isActive(), false, 'stop in pausa');
        tween.destroy();
    });

    // relative: ogni valore della chiamata è uno spostamento dal valore corrente al momento della chiamata, solo per le
    // chiavi passate (INCOERENZA 30, corretta); getFrom/getTo sono sempre assoluti (INCOERENZA 31, corretta).
    test(`${kind}: relative goTo agisce solo sulle chiavi passate, getTo è la destinazione assoluta`, async () => {
        const tween = create({ x: 10, y: 0 });
        track(tween.goTo({ y: 5 }, { relative: true }));
        assert.deepEqual(tween.getTo(), { x: 10, y: 5 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 10, y: 5 });

        track(tween.goTo({ x: 5 }, { relative: true }));
        assert.deepEqual(tween.getFrom(), { x: 10, y: 5 });
        assert.deepEqual(tween.getTo(), { x: 15, y: 5 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 15, y: 5 });
        tween.destroy();
    });

    // INCOERENZA 33 (corretta): set e setImmediate sommavano il valore a sé stesso o ignoravano relative.
    test(`${kind}: relative con set e setImmediate somma al valore corrente`, async () => {
        const tween = create({ x: 10, y: 0 });
        tween.setImmediate({ x: 5 }, { relative: true });
        assert.deepEqual(tween.get(), { x: 15, y: 0 });
        assert.deepEqual(tween.getTo(), { x: 15, y: 0 });
        track(tween.set({ x: 5 }, { relative: true }));
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 20, y: 0 });
        tween.destroy();
    });

    test(`${kind}: relative con goFrom parte da corrente + valore e torna al corrente`, async () => {
        const tween = create({ x: 10 });
        track(tween.goFrom({ x: 5 }, { relative: true }));
        assert.deepEqual(tween.get(), { x: 15 });
        assert.deepEqual(tween.getFrom(), { x: 15 });
        assert.deepEqual(tween.getTo(), { x: 10 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 10 });
        tween.destroy();
    });

    test(`${kind}: relative con goFromTo, partenza e destinazione relative al corrente`, async () => {
        const tween = create({ x: 10 });
        track(tween.goFromTo({ x: 5 }, { x: 20 }, { relative: true }));
        assert.deepEqual(tween.get(), { x: 15 });
        assert.deepEqual(tween.getFrom(), { x: 15 });
        assert.deepEqual(tween.getTo(), { x: 30 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 30 });
        tween.destroy();
    });

    test(`${kind}: relative con reverse e con valori come funzioni`, async () => {
        const tween = create({ x: 10 });
        track(tween.goTo({ x: 5 }, { relative: true, reverse: true }));
        assert.deepEqual(tween.getFrom(), { x: 15 });
        assert.deepEqual(tween.getTo(), { x: 10 });
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 10 });

        let offset = 3;
        const destination = { x: () => offset };
        track(tween.goTo(destination, { relative: true }));
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 13 });
        offset = 7;
        track(tween.goTo(destination, { relative: true }));
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 20 });
        tween.destroy();
    });

    // getRelative: il valore del costruttore; quello passato a una singola chiamata non lo cambia.
    test(`${kind}: getRelative restituisce relative del costruttore, non quello della singola chiamata`, async () => {
        const plain = create({ x: 10 });
        assert.equal(plain.getRelative(), false);
        track(plain.goTo({ x: 5 }, { relative: true }));
        assert.equal(plain.getRelative(), false);
        await run(SETTLE);
        assert.equal(plain.getRelative(), false);
        plain.destroy();

        const relative = create({ x: 10 }, { relative: true });
        assert.equal(relative.getRelative(), true);
        track(relative.goTo({ x: 5 }, { relative: false }));
        assert.equal(relative.getRelative(), true);
        await run(SETTLE);
        assert.equal(relative.getRelative(), true);
        relative.setImmediate({ x: 0 }, { relative: false });
        assert.equal(relative.getRelative(), true);
        relative.destroy();
    });

    // relative dal costruttore: vale per ogni chiamata; le chiavi non passate restano ferme anche con setImmediate.
    test(`${kind}: relative da costruttore, setImmediate e goTo parziali`, async () => {
        const tween = create({ x: 10, y: 0 }, { relative: true });
        tween.setImmediate({ y: 5 });
        assert.deepEqual(tween.get(), { x: 10, y: 5 });
        track(tween.goTo({ x: 5 }));
        await run(SETTLE);
        assert.deepEqual(tween.get(), { x: 15, y: 5 });
        tween.destroy();
    });
}

// Il time tween interpola tra from e to nel tempo: in pausa conserva la partenza. Spring e lerp non usano from per il
// movimento e in pausa lo allineano al valore corrente.
test('pausa: getFrom conserva la partenza nel time tween, diventa il valore corrente in spring e lerp', async () => {
    for (const [kind, { create }] of Object.entries(KINDS)) {
        const tween = create({ x: 10 });
        track(tween.goTo({ x: 100 }));
        await run(50);
        tween.pause();
        const expected = kind === 'time tween' ? { x: 10 } : tween.get();
        assert.deepEqual(tween.getFrom(), expected, kind);
        assert.deepEqual(tween.getTo(), { x: 100 }, kind);
        tween.resume();
        await run(SETTLE);
        tween.destroy();
    }
});
