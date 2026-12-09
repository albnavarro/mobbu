/**
 * Easing di `tween-config.js`: firma `(elapsed, initialValue, amountOfChange, duration)`.
 *
 * Spec: src/js/mob/mob-motion/animation/tween/tween-config.js, docs/snippets/mob-motion/default-type.d.ts (lista degli
 * ease), docs/data/mob-motion/tween-spring-lerp.json.
 */
import '../../../infra/fake-browser.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureConsole } from '../../mob-core/store/helpers.js';

const { tweenConfig, getTweenFn } =
    await import('../../../../src/js/mob/mob-motion/animation/tween/tween-config.js');
const { easeReference } =
    await import('../../../../src/js/mob/mob-motion/animation/utils/set-up/set-up-validation.js');

const EPS = 1e-9;
const names = Object.keys(easeReference);

/**
 * Campiona l'ease normalizzato su [0, 1] (`steps + 1` punti).
 *
 * @param {string} name
 * @param {number} [steps]
 */
const sample = (name, steps = 1000) =>
    Array.from({ length: steps + 1 }, (_, i) =>
        tweenConfig[name](i, 0, 1, steps)
    );

test('i 31 ease di easeReference esistono tutti in tweenConfig', () => {
    assert.equal(names.length, 31);
    assert.deepEqual(Object.keys(tweenConfig).toSorted(), names.toSorted());
});

for (const name of names) {
    test(`${name}: f(0) = valore iniziale, f(duration) = valore finale`, () => {
        const ease = tweenConfig[name];
        assert.ok(Math.abs(ease(0, 10, 100, 1000) - 10) < EPS);
        assert.ok(Math.abs(ease(1000, 10, 100, 1000) - 110) < EPS);
        // Variazione negativa.
        assert.ok(Math.abs(ease(0, 50, -40, 500) - 50) < EPS);
        assert.ok(Math.abs(ease(500, 50, -40, 500) - 10) < EPS);
    });
}

test('valori intermedi noti (0→1)', () => {
    /** @type {[string, number, number][]} */
    const cases = [
        ['easeLinear', 0.25, 0.25],
        ['easeInQuad', 0.5, 0.25],
        ['easeOutQuad', 0.5, 0.75],
        ['easeInCubic', 0.5, 0.125],
        ['easeOutCubic', 0.5, 0.875],
        ['easeInQuart', 0.5, 0.0625],
        ['easeInQuint', 0.5, 0.031_25],
        ['easeInSine', 0.5, 1 - Math.cos(Math.PI / 4)],
        ['easeOutSine', 0.5, Math.sin(Math.PI / 4)],
        ['easeInExpo', 0.5, 2 ** -5],
        ['easeInCirc', 0.5, 1 - Math.sqrt(0.75)],
        ['easeOutBounce', 0.5, 0.765_625],
    ];

    for (const [name, t, expected] of cases) {
        const actual = tweenConfig[name](t * 1000, 0, 1, 1000);
        assert.ok(
            Math.abs(actual - expected) < 1e-6,
            `${name}(${t}) = ${actual}, atteso ${expected}`
        );
    }
});

test('gli ease InOut simmetrici valgono 0.5 a metà', () => {
    for (const name of names.filter((name) => name.startsWith('easeInOut'))) {
        const actual = tweenConfig[name](500, 0, 1, 1000);
        assert.ok(Math.abs(actual - 0.5) < 1e-9, `${name}: ${actual}`);
    }
});

test('ease monotoni restano in [0, 1] e non decrescono', () => {
    const monotonic = names.filter((name) => !/Elastic|Back|Bounce/.test(name));
    assert.equal(monotonic.length, 22);

    for (const name of monotonic) {
        const values = sample(name);
        for (const [i, value] of values.entries()) {
            assert.ok(value >= -EPS && value <= 1 + EPS, `${name}[${i}]`);
            if (i > 0) assert.ok(value >= values[i - 1] - EPS, `${name}[${i}]`);
        }
    }
});

test('Back ed Elastic escono da [0, 1] (overshoot), Bounce no', () => {
    const range = (/** @type {string} */ name) => {
        const values = sample(name);
        return { min: Math.min(...values), max: Math.max(...values) };
    };

    assert.ok(range('easeInBack').min < -0.09);
    assert.ok(range('easeOutBack').max > 1.09);
    assert.ok(range('easeInOutBack').min < 0 && range('easeInOutBack').max > 1);
    assert.ok(range('easeInElastic').min < -0.3);
    assert.ok(range('easeOutElastic').max > 1.3);
    assert.ok(
        range('easeInOutElastic').min < 0 && range('easeInOutElastic').max > 1
    );

    for (const name of ['easeInBounce', 'easeOutBounce', 'easeInOutBounce']) {
        const { min, max } = range(name);
        assert.ok(min >= -EPS && max <= 1 + EPS, name);
    }
});

test('ease In e Out sono speculari: in(t) = 1 - out(1 - t)', () => {
    const families = [
        'Quad',
        'Cubic',
        'Quart',
        'Quint',
        'Sine',
        'Expo',
        'Circ',
        'Back',
        'Bounce',
    ];
    for (const family of families) {
        for (const t of [0.1, 0.3, 0.7]) {
            const easeIn = tweenConfig[`easeIn${family}`](t * 1000, 0, 1, 1000);
            const easeOut = tweenConfig[`easeOut${family}`](
                (1 - t) * 1000,
                0,
                1,
                1000
            );
            assert.ok(
                Math.abs(easeIn - (1 - easeOut)) < 1e-6,
                `${family} t=${t}: ${easeIn} vs ${1 - easeOut}`
            );
        }
    }
});

test('getTweenFn restituisce la funzione per nome', () => {
    for (const name of names) assert.equal(getTweenFn(name), tweenConfig[name]);
});

test('getTweenFn con un nome sconosciuto: warning e ease di default (easeLinear)', (t) => {
    const warnings = captureConsole(t);
    assert.equal(getTweenFn('easeNope'), tweenConfig.easeLinear);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /easeNope/);
});
