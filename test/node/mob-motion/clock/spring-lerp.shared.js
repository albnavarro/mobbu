/**
 * Spring e lerp con il clock finto, condiviso da `spring-lerp-<hz>hz.test.js` (una frequenza per processo).
 *
 * Entrambi avanzano della durata reale del frame, `delta` (spring: Eulero semi-implicito; lerp: quota
 * `1 - (1 - velocity) ** (delta / 16.67)`). Invarianza: la traiettoria, allineata al primo valore emesso e interpolata a 100, 200, 300,
 * 500, 800ms, deve coincidere con quella di riferimento misurata a 60Hz (`REFERENCE`, fissata dal codice il
 * 2026-12-09) entro una tolleranza. La differenza residua tra 60 e 120Hz è errore di discretizzazione: al massimo ~5
 * unità su 100 per le spring rigide nei primi 100ms, < 2 per il lerp. Non si confronta con la soluzione continua: a
 * 60Hz Eulero se ne discosta già del 10–15% nei primi 100ms per `wobbly`. Il tempo di assestamento di una spring
 * oscillante non è un buon indicatore (dipende da dove cade la soglia nell'oscillazione).
 *
 * Spec: docs/data/mob-motion/tween-spring-lerp.json, docs/snippets/mob-motion/{spring,lerp}*.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, getNow, pendingFrames } from '../../../infra/fake-browser.js';
import { captureConsole } from '../../mob-core/store/helpers.js';
import { guardLoopStop, setupClock, track, flush } from './helpers.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/**
 * @param {{ subscribe: (cb: (value: any) => void) => () => void }} tween
 */
const record = (tween) => {
    const start = getNow();
    /** @type {[number, number][]} */
    const values = [];
    tween.subscribe(({ x }) => values.push([getNow() - start, x]));
    return values;
};

/** Istanti (ms) a cui si confrontano le traiettorie. */
const TIMES = [100, 200, 300, 500, 800];

/** Valori di riferimento (0 → 100) a `TIMES`, misurati a 60Hz. */
const REFERENCE = {
    default: [9.99, 30.31, 53.52, 91.34, 111.15],
    gentle: [43.19, 86.81, 103.76, 102.12, 99.78],
    wobbly: [64.32, 114.79, 114.09, 96.51, 100.5],
    gentleTension60: [22.85, 52.47, 73.87, 93.59, 99.47],
    wobblyFriction20: [53.06, 90.4, 100.36, 100.35, 100],
    lerp006: [31.01, 52.41, 67.17, 84.37, 94.87],
    lerp01: [46.86, 71.76, 84.99, 95.76, 99.36],
    lerp02: [73.79, 93.13, 98.2, 99.88, 100],
};

const SPRING_TOLERANCE = 6;
const LERP_TOLERANCE = 2.5;

/** @param {number} hz */
export const springLerp = (hz) => {
    const frameMs = 1000 / hz;
    const run = (/** @type {number} */ ms) => advance(ms, hz);

    /**
     * Confronta la traiettoria con `reference` a `TIMES`. Il primo valore emesso è già un passo di integrazione:
     * l'istante 0 è un frame prima. Tra due frame si interpola linearmente.
     *
     * @param {[number, number][]} values
     * @param {number[]} reference
     * @param {number} tolerance
     * @param {string} label
     */
    const assertTrajectory = (values, reference, tolerance, label) => {
        const t0 = values[0][0] - frameMs;
        for (const [index, target] of TIMES.entries()) {
            const next = values.findIndex(([t]) => t - t0 >= target);
            let actual;
            if (next === -1) {
                actual = values.at(-1)?.[1];
            } else if (next === 0) {
                actual = values[0][1];
            } else {
                const [ta, xa] = values[next - 1];
                const [tb, xb] = values[next];
                actual = xa + ((xb - xa) * (target - (ta - t0))) / (tb - ta);
            }
            assert.ok(actual !== undefined);
            assert.ok(
                Math.abs(actual - reference[index]) <= tolerance,
                `${label} a ${target}ms: ${actual.toFixed(2)}, riferimento ${reference[index]}`
            );
        }
    };

    before(() => setupClock(hz));

    guardLoopStop(hz);

    test(`@${hz}Hz il loop usa gli fps della frequenza`, async () => {
        /** @type {number[]} */
        const fps = [];
        MobCore.useFrame(({ fps: value }) => fps.push(value));
        await run(frameMs * 2);
        assert.deepEqual(fps, [hz]);
    });

    for (const name of /** @type {const} */ (['default', 'gentle', 'wobbly'])) {
        test(`@${hz}Hz spring "${name}": traiettoria di riferimento, arrivo esatto, Promise risolta`, async () => {
            const spring = MobTween.createSpring({
                data: { x: 0 },
                config: name,
            });
            const values = record(spring);
            const promise = track(spring.goTo({ x: 100 }));
            await run(5000);
            assert.equal(promise.state, 'resolved');
            assert.equal(values.at(-1)?.[1], 100);
            assert.deepEqual(spring.get(), { x: 100 });
            assertTrajectory(
                values,
                REFERENCE[name],
                SPRING_TOLERANCE,
                `spring ${name}`
            );
            spring.destroy();
        });
    }

    test(`@${hz}Hz spring: overshoot per i preset oscillanti, nessuno per uno smorzato`, async () => {
        const peak = async (/** @type {Record<string, any>} */ options) => {
            const spring = MobTween.createSpring({
                data: { x: 0 },
                ...options,
            });
            const values = record(spring);
            track(spring.goTo({ x: 100 }));
            await run(4000);
            spring.destroy();
            return Math.max(...values.map(([, x]) => x));
        };
        assert.ok((await peak({ config: 'wobbly' })) > 115);
        assert.ok((await peak({ config: 'gentle' })) > 103);
        // friction alta: smorzamento oltre il critico (2·√(tension·mass) ≈ 26.8 per wobbly).
        assert.equal(
            await peak({ config: 'wobbly', configProps: { friction: 40 } }),
            100
        );
    });

    test(`@${hz}Hz spring: configProps sovrascrive i valori del preset`, async () => {
        const spring = MobTween.createSpring({
            data: { x: 0 },
            config: 'gentle',
            configProps: { tension: 60 },
        });
        const values = record(spring);
        track(spring.goTo({ x: 100 }));
        await run(4000);
        assertTrajectory(
            values,
            REFERENCE.gentleTension60,
            SPRING_TOLERANCE,
            'gentle tension 60'
        );
        spring.destroy();
    });

    test(`@${hz}Hz spring: updateConfig e updateConfigProp`, async () => {
        const spring = MobTween.createSpring({ data: { x: 0 } });
        spring.updateConfig('wobbly');
        spring.updateConfigProp({ friction: 20 });
        const values = record(spring);
        track(spring.goTo({ x: 100 }));
        await run(4000);
        assertTrajectory(
            values,
            REFERENCE.wobblyFriction20,
            SPRING_TOLERANCE,
            'wobbly friction 20'
        );
        spring.destroy();
    });

    test(`@${hz}Hz spring: config per singola chiamata`, async () => {
        const spring = MobTween.createSpring({ data: { x: 0 } });
        const values = record(spring);
        track(spring.goTo({ x: 100 }, { config: 'gentle' }));
        await run(4000);
        assertTrajectory(
            values,
            REFERENCE.gentle,
            SPRING_TOLERANCE,
            'gentle per chiamata'
        );
        spring.destroy();
    });

    test(`@${hz}Hz spring: preset inesistente → warning, preset di default`, async (t) => {
        const warnings = captureConsole(t);
        const spring = MobTween.createSpring({
            data: { x: 0 },
            config: 'nope',
        });
        assert.ok(warnings.length > 0);
        const values = record(spring);
        track(spring.goTo({ x: 100 }));
        await run(5000);
        assertTrajectory(
            values,
            REFERENCE.default,
            SPRING_TOLERANCE,
            'fallback default'
        );
        spring.destroy();
    });

    for (const [velocity, reference] of /** @type {const} */ ([
        [0.06, REFERENCE.lerp006],
        [0.1, REFERENCE.lerp01],
        [0.2, REFERENCE.lerp02],
    ])) {
        test(`@${hz}Hz lerp velocity ${velocity}: traiettoria di riferimento, arrivo esatto`, async () => {
            const lerp = MobTween.createLerp({ data: { x: 0 }, velocity });
            const values = record(lerp);
            const promise = track(lerp.goTo({ x: 100 }));
            await run(4000);
            assert.equal(promise.state, 'resolved');
            assert.equal(values.at(-1)?.[1], 100);
            for (let i = 1; i < values.length; i++)
                assert.ok(values[i][1] >= values[i - 1][1]);
            assertTrajectory(
                values,
                reference,
                LERP_TOLERANCE,
                `lerp ${velocity}`
            );
            lerp.destroy();
        });
    }

    test(`@${hz}Hz lerp: precision più alta → arrivo anticipato`, async () => {
        const arrival = async (/** @type {number} */ precision) => {
            const lerp = MobTween.createLerp({ data: { x: 0 }, precision });
            const start = getNow();
            let doneAt = 0;
            track(
                lerp.goTo({ x: 100 }).then(() => (doneAt = getNow() - start))
            );
            await run(4000);
            lerp.destroy();
            return doneAt;
        };
        const fine = await arrival(0.01);
        const coarse = await arrival(1);
        assert.ok(coarse > 0 && coarse < fine - 500, `${coarse} vs ${fine}`);
    });

    test(`@${hz}Hz lerp: updateVelocity e updatePrecision`, async () => {
        const lerp = MobTween.createLerp({ data: { x: 0 } });
        lerp.updateVelocity(0.2);
        lerp.updatePrecision(0.01);
        const values = record(lerp);
        track(lerp.goTo({ x: 100 }));
        await run(2000);
        assertTrajectory(values, REFERENCE.lerp02, LERP_TOLERANCE, 'lerp 0.2');
        lerp.destroy();
    });

    /**
     * INCOERENZA 45: updatePrecision scriveva la precisione in `#velocity` e salvava in `#defaultProps` la precisione
     * precedente.
     */
    test(`@${hz}Hz lerp: updatePrecision vale come precision del costruttore`, async () => {
        const arrival = async (
            /** @type {(lerp: any) => void} */ setup,
            /** @type {number} */ precision = 0.01
        ) => {
            const lerp = MobTween.createLerp({ data: { x: 0 }, precision });
            setup(lerp);
            const start = getNow();
            let doneAt = 0;
            track(
                lerp.goTo({ x: 100 }).then(() => (doneAt = getNow() - start))
            );
            await run(4000);
            lerp.destroy();
            return doneAt;
        };
        const fine = await arrival(() => {});
        const constructor = await arrival(() => {}, 1);
        const updated = await arrival((lerp) => lerp.updatePrecision(1));
        assert.ok(constructor < fine - 500, `${constructor} vs ${fine}`);
        assert.equal(updated, constructor);
    });

    test(`@${hz}Hz lerp: updatePrecision durante la corsa non cambia la velocità`, async () => {
        const reference = MobTween.createLerp({ data: { x: 0 } });
        const lerp = MobTween.createLerp({ data: { x: 0 } });
        track(reference.goTo({ x: 100 }));
        track(lerp.goTo({ x: 100 }));
        await run(100);
        lerp.updatePrecision(0.01);
        await run(200);
        assert.equal(lerp.get().x, reference.get().x);
        reference.destroy();
        lerp.destroy();
    });

    for (const kind of ['spring', 'lerp']) {
        const create = () =>
            kind === 'spring'
                ? MobTween.createSpring({ data: { x: 0 }, config: 'gentle' })
                : MobTween.createLerp({ data: { x: 0 } });

        // Una Promise per corsa (decisione 2026-12-09): le chiamate in corsa aggiornano la destinazione e seguono la
        // Promise della corsa (risolta all'arrivo), invece di restituire una Promise già risolta.
        test(`@${hz}Hz ${kind}: goTo in corsa aggiorna la destinazione; tutte le chiamate si risolvono all’arrivo`, async () => {
            const tween = create();
            const values = record(tween);
            const first = track(tween.goTo({ x: 100 }));
            await run(200);
            const atChange = tween.get().x;
            const second = track(tween.goTo({ x: 50 }));
            await flush();
            assert.equal(second.state, 'pending');
            assert.equal(first.state, 'pending');
            const count = values.length;
            await run(5000);
            assert.equal(first.state, 'resolved');
            assert.equal(second.state, 'resolved');
            assert.equal(tween.get().x, 50);
            // Nessun salto: continua dal valore corrente.
            assert.ok(
                Math.abs(values[count][1] - atChange) < 10,
                `${values[count][1]} vs ${atChange}`
            );
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: stop esplicito rifiuta anche le chiamate fatte in corsa`, async () => {
            const tween = create();
            const first = track(tween.goTo({ x: 100 }));
            await run(100);
            const second = track(tween.goTo({ x: 30 }));
            await run(100);
            tween.stop();
            await flush();
            assert.equal(first.state, 'rejected');
            assert.equal(second.state, 'rejected');
            assert.equal(second.reason, MobCore.ANIMATION_STOP_REJECT);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: goTo e stop nello stesso tick: Promise rifiutata, nessun frame`, async () => {
            const tween = create();
            const values = record(tween);
            const state = track(tween.goTo({ x: 100 }));
            tween.stop();
            await run(500);
            assert.equal(state.state, 'rejected');
            assert.equal(values.length, 0);
            tween.destroy();
        });

        // Regressione: al primo avvio (fps in caricamento) `#startRaf` scartava resolve/reject della seconda corsa.
        test(`@${hz}Hz ${kind}: goTo, stop e goTo nello stesso tick: la seconda Promise si risolve all'arrivo`, async () => {
            const tween = create();
            const first = track(tween.goTo({ x: 100 }));
            tween.stop();
            const second = track(tween.goTo({ x: 50 }));
            await run(5000);
            assert.equal(first.state, 'rejected');
            assert.equal(second.state, 'resolved');
            assert.equal(tween.get().x, 50);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: goTo immediate in corsa risolve la Promise della corsa`, async () => {
            const tween = create();
            const state = track(tween.goTo({ x: 100 }));
            await run(150);
            tween.goTo({ x: 70 }, { immediate: true });
            await flush();
            assert.equal(state.state, 'resolved');
            assert.equal(tween.get().x, 70);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: stop rifiuta la Promise e ferma il valore`, async () => {
            const tween = create();
            const promise = track(tween.goTo({ x: 100 }));
            await run(150);
            tween.stop();
            await flush();
            assert.equal(promise.state, 'rejected');
            assert.equal(promise.reason, MobCore.ANIMATION_STOP_REJECT);
            assert.equal(tween.isActive(), false);
            const stopped = tween.get().x;
            await run(500);
            assert.equal(tween.get().x, stopped);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: pause ferma il valore, le chiamate in pausa sono rifiutate, resume riprende`, async () => {
            const tween = create();
            const promise = track(tween.goTo({ x: 100 }));
            await run(150);
            tween.pause();
            await run(2 * frameMs);
            const paused = tween.get().x;
            await run(1000);
            assert.equal(tween.get().x, paused);
            assert.equal(promise.state, 'pending');

            const duringPause = track(tween.goTo({ x: 3 }));
            await flush();
            assert.equal(duringPause.state, 'rejected');

            tween.resume();
            await run(5000);
            assert.equal(promise.state, 'resolved');
            assert.equal(tween.get().x, 100);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: set applica il valore e risolve; setImmediate è sincrono`, async () => {
            const tween = create();
            const values = record(tween);
            const promise = track(tween.set({ x: 7 }));
            await run(100);
            assert.equal(promise.state, 'resolved');
            assert.deepEqual(tween.get(), { x: 7 });
            assert.ok(values.every(([, x]) => x === 7));

            tween.setImmediate({ x: 9 });
            assert.deepEqual(tween.get(), { x: 9 });
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: goFrom, goFromTo, relative`, async () => {
            const tween = create();
            const values = record(tween);
            track(tween.goFrom({ x: 40 }));
            await run(4000);
            assert.equal(values[0][1] > 30, true, `${values[0][1]}`);
            assert.equal(tween.get().x, 0);

            track(tween.goFromTo({ x: 10 }, { x: 20 }));
            await run(4000);
            assert.equal(tween.get().x, 20);

            track(tween.goTo({ x: 5 }, { relative: true }));
            await run(4000);
            assert.equal(tween.get().x, 25);
            tween.destroy();
        });

        // Come il time tween (e diversamente dal sequencer): la funzione è letta alla chiamata, non a ogni frame.
        test(`@${hz}Hz ${kind}: valori come funzioni letti alla chiamata, non durante la corsa`, async () => {
            let target = 40;
            const tween = create();
            const destination = { x: () => target };
            track(tween.goTo(destination));
            await run(100);
            target = 80;
            await run(4000);
            assert.equal(tween.get().x, 40);

            track(tween.goTo(destination));
            await run(4000);
            assert.equal(tween.get().x, 80);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: set, goFrom, goFromTo con funzioni; NativeType restituisce la funzione`, async () => {
            let from = 10;
            const to = () => 30;
            const tween = create();

            track(tween.set({ x: () => from }));
            await run(100);
            assert.equal(tween.get().x, 10);

            from = 60;
            track(tween.goFromTo({ x: () => from }, { x: to }));
            assert.equal(tween.getToNativeType().x, to);
            assert.equal(typeof tween.getFromNativeType().x, 'function');
            assert.deepEqual(tween.getFrom(), { x: 60 });
            assert.deepEqual(tween.getTo(), { x: 30 });
            await run(4000);
            assert.equal(tween.get().x, 30);

            const values = record(tween);
            track(tween.goFrom({ x: () => from }));
            await run(4000);
            assert.ok(values[0][1] > 40, `${values[0][1]}`);
            assert.equal(tween.get().x, 30);
            tween.destroy();
        });

        test(`@${hz}Hz ${kind}: onComplete con il valore finale, loop fermo a fine animazione`, async () => {
            const tween = create();
            /** @type {number[]} */
            const completes = [];
            tween.onComplete(({ x }) => completes.push(x));
            track(tween.goTo({ x: 10 }));
            await run(4000);
            assert.deepEqual(completes, [10]);
            assert.equal(pendingFrames(), 0);
            tween.destroy();
        });
    }
};
