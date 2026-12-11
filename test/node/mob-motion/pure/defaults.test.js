/**
 * `MobMotionCore.setDefault` / `getDefault` / `printDefault` e preset delle spring.
 *
 * `setDefault` modifica stato globale del processo e ogni chiamata parte dai valori correnti: ogni test ripristina
 * quello che cambia (`restore`). Breakpoint e preset aggiunti non si possono togliere: i test che li aggiungono non
 * dipendono da quelli successivi.
 *
 * INCOERENZA 7 (test/docs/INCOERENZE.md), corretta il 2026-12-09: prima ogni chiamata ripartiva dai
 * default di fabbrica.
 *
 * Spec: docs/data/mob-motion/defaults.json, docs/snippets/mob-motion/default-*.{js,d.ts}.
 */
import '../../../infra/fake-browser.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureConsole } from '../../mob-core/store/helpers.js';

const { MobMotionCore, MobTween, MobTimeline } =
    await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

const SPRING_PRESETS = {
    default: {
        tension: 20,
        mass: 1,
        friction: 5,
        velocity: 0,
        precision: 0.01,
    },
    gentle: {
        tension: 120,
        mass: 1,
        friction: 14,
        velocity: 0,
        precision: 0.01,
    },
    wobbly: {
        tension: 180,
        mass: 1,
        friction: 12,
        velocity: 0,
        precision: 0.01,
    },
    bounce: {
        tension: 200,
        mass: 3,
        friction: 5,
        velocity: 0,
        precision: 0.01,
    },
    scroller: {
        tension: 10,
        mass: 1,
        friction: 5,
        velocity: 0,
        precision: 0.5,
    },
};

test('valori di default', () => {
    assert.equal(MobMotionCore.getDefault('deferredNextTick'), true);
    assert.equal(MobMotionCore.getDefault('throttle'), 60);
    assert.equal(MobMotionCore.getDefault('usePassive'), false);
    assert.deepEqual(MobMotionCore.getDefault('mq'), {
        xSmall: 320,
        small: 360,
        medium: 600,
        tablet: 768,
        desktop: 992,
        large: 1200,
        xLarge: 1600,
        xxLarge: 1980,
    });
    assert.deepEqual(MobMotionCore.getDefault('defaultMq'), {
        value: 'desktop',
        type: 'min',
    });
    assert.deepEqual(MobMotionCore.getDefault('sequencer'), {
        duration: 10,
        ease: 'easeLinear',
    });
    assert.deepEqual(MobMotionCore.getDefault('syncTimeline'), {
        duration: 1000,
    });
    assert.deepEqual(MobMotionCore.getDefault('scrollTrigger'), {
        springConfig: 'default',
        lerpConfig: 0.06,
        markerColor: { startEnd: '#ff0000', item: '#14df3b' },
    });
    assert.deepEqual(MobMotionCore.getDefault('parallax'), {
        defaultRange: 8,
        springConfig: 'default',
        lerpConfig: 0.06,
    });
    assert.deepEqual(MobMotionCore.getDefault('parallaxTween'), {
        duration: 10,
        ease: 'easeLinear',
    });
    assert.deepEqual(MobMotionCore.getDefault('tween'), {
        duration: 1000,
        ease: 'easeLinear',
        relative: false,
    });
    assert.deepEqual(MobMotionCore.getDefault('spring'), {
        relative: false,
        config: SPRING_PRESETS,
    });
    assert.deepEqual(MobMotionCore.getDefault('lerp'), {
        relative: false,
        precision: 0.01,
        velocity: 0.06,
    });
});

test('getDefault di una chiave inesistente: warning, undefined', (t) => {
    const warnings = captureConsole(t);
    assert.equal(MobMotionCore.getDefault('nope'), undefined);
    assert.equal(warnings.length, 1);
});

/**
 * Applica `values` per la durata del test e poi rimette i valori precedenti dei gruppi toccati.
 *
 * @param {import('node:test').TestContext} t
 * @param {Record<string, any>} values
 */
const setForTest = (t, values) => {
    let previous = snapshots.get(t);
    if (!previous) {
        const saved = /** @type {Record<string, any>} */ ({});
        previous = saved;
        snapshots.set(t, saved);
        t.after(() => MobMotionCore.setDefault(saved));
    }

    // Solo il primo valore di ogni gruppo: è quello da rimettere a fine test.
    for (const key of Object.keys(values)) {
        if (!(key in previous))
            previous[key] = structuredClone(MobMotionCore.getDefault(key));
    }

    MobMotionCore.setDefault(values);
};

/** @type {WeakMap<import('node:test').TestContext, Record<string, any>>} */
const snapshots = new WeakMap();

test('setDefault modifica solo le chiavi passate del gruppo', (t) => {
    setForTest(t, { tween: { duration: 500 } });
    assert.deepEqual(MobMotionCore.getDefault('tween'), {
        duration: 500,
        ease: 'easeLinear',
        relative: false,
    });
});

test('chiamate successive si sommano: una seconda chiamata conserva le modifiche della prima', (t) => {
    setForTest(t, { tween: { duration: 500 } });
    setForTest(t, { lerp: { velocity: 0.2 } });
    setForTest(t, { tween: { ease: 'easeInQuad' } });
    assert.deepEqual(MobMotionCore.getDefault('tween'), {
        duration: 500,
        ease: 'easeInQuad',
        relative: false,
    });
    assert.equal(MobMotionCore.getDefault('lerp').velocity, 0.2);
});

test('il ripristino dei test precedenti ha riportato i default', () => {
    assert.deepEqual(MobMotionCore.getDefault('tween'), {
        duration: 1000,
        ease: 'easeLinear',
        relative: false,
    });
    assert.equal(MobMotionCore.getDefault('lerp').velocity, 0.06);
});

test('setDefault con valori non validi: warning, resta il valore corrente', (t) => {
    setForTest(t, {
        tween: { duration: 500, ease: 'easeOutQuad' },
        lerp: { relative: true },
    });
    const warnings = captureConsole(t);
    MobMotionCore.setDefault({
        tween: { duration: '700', ease: 'easeNope' },
        lerp: { relative: 1 },
    });
    assert.deepEqual(MobMotionCore.getDefault('tween'), {
        duration: 500,
        ease: 'easeOutQuad',
        relative: false,
    });
    assert.equal(MobMotionCore.getDefault('lerp').relative, true);
    assert.equal(warnings.length, 3, warnings.join('\n'));
});

// Le durate di sequencer, syncTimeline e parallaxTween sono divisori: devono essere > 0 anche in setDefault.
// tween.duration resta un numero qualsiasi (0 = tween istantaneo, come nel costruttore).
test('setDefault: durate di sequencer, syncTimeline, parallaxTween <= 0 rifiutate', (t) => {
    setForTest(t, {
        sequencer: { duration: 20 },
        syncTimeline: { duration: 2000 },
        parallaxTween: { duration: 30 },
    });
    const warnings = captureConsole(t);
    MobMotionCore.setDefault({
        sequencer: { duration: 0 },
        syncTimeline: { duration: -100 },
        parallaxTween: { duration: 0 },
    });
    assert.equal(MobMotionCore.getDefault('sequencer').duration, 20);
    assert.equal(MobMotionCore.getDefault('syncTimeline').duration, 2000);
    assert.equal(MobMotionCore.getDefault('parallaxTween').duration, 30);
    assert.equal(warnings.length, 3, warnings.join('\n'));
    assert.match(warnings[0], /sequencer\.duration: 0.*greater than 0/);
});

test('setDefault: tween.duration negativa rifiutata, 0 accettato', (t) => {
    setForTest(t, { tween: { duration: 500 } });
    const warnings = captureConsole(t);
    MobMotionCore.setDefault({ tween: { duration: -1 } });
    assert.equal(MobMotionCore.getDefault('tween').duration, 500);
    assert.equal(warnings.length, 1, warnings.join('\n'));
    assert.match(
        warnings[0],
        /tween\.duration: -1.*greater than or equal to 0/
    );
    MobMotionCore.setDefault({ tween: { duration: 0 } });
    assert.equal(MobMotionCore.getDefault('tween').duration, 0);
    assert.equal(warnings.length, 1);
});

test('mq con valori non numerici: warning, restano i breakpoint correnti', (t) => {
    setForTest(t, { mq: { desktop: 1100 } });
    const warnings = captureConsole(t);
    MobMotionCore.setDefault({ mq: { desktop: '1024px' } });
    assert.equal(MobMotionCore.getDefault('mq').desktop, 1100);
    assert.equal(warnings.length, 1);
});

test('defaultMq resta impostato dopo un setDefault su altre chiavi (caso di main.js + MobPageScroller)', (t) => {
    setForTest(t, {
        deferredNextTick: true,
        throttle: 100,
        defaultMq: { type: 'min', value: 'tablet' },
    });
    setForTest(t, { usePassive: false });
    assert.deepEqual(MobMotionCore.getDefault('defaultMq'), {
        value: 'tablet',
        type: 'min',
    });
    assert.equal(MobMotionCore.getDefault('throttle'), 100);
});

test('mq: si sovrascrivono e si aggiungono breakpoint', (t) => {
    setForTest(t, {
        mq: { desktop: 1024, myBreakpoint: 2200 },
        defaultMq: { value: 'myBreakpoint', type: 'max' },
    });
    const mq = MobMotionCore.getDefault('mq');
    assert.equal(mq.desktop, 1024);
    assert.equal(mq.myBreakpoint, 2200);
    assert.equal(mq.tablet, 768);
    assert.deepEqual(MobMotionCore.getDefault('defaultMq'), {
        value: 'myBreakpoint',
        type: 'max',
    });
});

test('spring.config: un preset custom si aggiunge ai preset esistenti e resta', (t) => {
    const customSpring = {
        friction: 1,
        mass: 1,
        precision: 0.01,
        tension: 180,
        velocity: 0,
    };
    setForTest(t, { spring: { config: { customSpring } } });
    assert.deepEqual(MobMotionCore.getDefault('spring').config, {
        ...SPRING_PRESETS,
        customSpring,
    });
    MobMotionCore.setDefault({ spring: { relative: true } });
    assert.deepEqual(
        MobMotionCore.getDefault('spring').config.customSpring,
        customSpring
    );
});

test('spring.config: un preset esistente si può ridefinire in parte', (t) => {
    setForTest(t, { spring: { config: { gentle: { tension: 999 } } } });
    const { gentle } = MobMotionCore.getDefault('spring').config;
    assert.equal(gentle.tension, 999);
    assert.equal(gentle.friction, 14);
});

test('deferredNextTick, throttle, usePassive aggiornano lo store di MobCore', (t) => {
    setForTest(t, {
        deferredNextTick: false,
        throttle: 100,
        usePassive: true,
    });
    assert.equal(MobCore.store.getProp('deferredNextTick'), false);
    assert.equal(MobCore.store.getProp('throttle'), 100);
    assert.equal(MobCore.store.getProp('usePassive'), true);
});

test('deferredNextTick, throttle, usePassive cambiati direttamente nello store sono rispettati', (t) => {
    t.after(() => MobCore.store.set('throttle', 60));
    MobCore.store.set('throttle', 250);
    MobMotionCore.setDefault({ tween: { duration: 1000 } });
    assert.equal(MobMotionCore.getDefault('throttle'), 250);
    assert.equal(MobCore.store.getProp('throttle'), 250);
});

test('i moduli creati dopo setDefault usano i nuovi default', (t) => {
    setForTest(t, { sequencer: { duration: 25 } });
    assert.equal(
        MobTween.createSequencer({ data: { x: 0 } }).getDuration(),
        25
    );
});

// La durata di default della sync timeline è configurabile; quella passata al costruttore ha la precedenza.
test('sync timeline: senza duration valida usa syncTimeline.duration', (t) => {
    captureConsole(t);
    setForTest(t, {
        sequencer: { duration: 25 },
        syncTimeline: { duration: 2500 },
    });
    // La sync timeline non ha getDuration: la durata si legge dalla label a metà del sequencer, scalata su di essa.
    /** @param {Record<string, any>} data */
    const halfLabel = (data) => {
        const sequencer = MobTween.createSequencer({
            data: { x: 0 },
            duration: 10,
        }).label('half', 5);
        MobTimeline.createSyncTimeline(data).add(sequencer);
        return sequencer.getLabels()[0].time;
    };
    assert.equal(halfLabel({}), 1250);
    assert.equal(halfLabel({ duration: 0 }), 1250);
    assert.equal(halfLabel({ duration: 300 }), 150);
});

test('setDefault syncTimeline.duration non numerica: warning, resta il valore corrente', (t) => {
    const warnings = captureConsole(t);
    setForTest(t, { syncTimeline: { duration: 'abc' } });
    assert.deepEqual(MobMotionCore.getDefault('syncTimeline'), {
        duration: 1000,
    });
    assert.equal(warnings.length, 1);
});

// Lo scroller tween usava il default del sequencer invece di parallaxTween.duration.
test('scroller tween: senza duration usa parallaxTween.duration', (t) => {
    setForTest(t, {
        sequencer: { duration: 25 },
        parallaxTween: { duration: 40 },
    });
    assert.equal(
        MobTween.createScrollerTween({
            from: { x: 0 },
            to: { x: 1 },
        }).getDuration(),
        40
    );
});

test('printDefault stampa i valori correnti', (t) => {
    const logs = captureConsole(t, 'log');
    MobMotionCore.printDefault();
    assert.equal(logs.length, 2);
    assert.match(logs[0], /Writable props/);
});
