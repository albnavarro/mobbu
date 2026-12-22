/**
 * `delta`: durata reale del frame corrente, passata a tutte le funzioni del loop (INCOERENZA 102,
 * test/docs/INCOERENZE.md). È il passo di spring e lerp: non dipende dalla misura degli fps.
 *
 * Gli fps sono misurati a 120Hz, poi la frequenza cambia: `fps` resta indietro, `delta` no.
 *
 * Spec: src/js/mob/mob-core/events/raf-utils/doc/ARCHITETTURA.md §7.1.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, warmup, pendingFrames } from '../../../infra/fake-browser.js';

const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

const NOMINAL = 1000 / 120;

/** Un solo frame lungo `ms`. */
const frame = (/** @type {number} */ ms) => advance(ms * 0.999, 1000 / ms);

/**
 * Un frame per ogni durata, con il loop sempre acceso. Restituisce i `delta` ricevuti.
 *
 * @param {number[]} durations
 */
const deltasOf = async (durations) => {
    /** @type {number[]} */
    const deltas = [];
    const loop = () =>
        MobCore.useFrame(({ delta }) => {
            deltas.push(delta);
            if (deltas.length < durations.length) MobCore.useNextTick(loop);
        });
    loop();
    for (const duration of durations) await frame(duration);
    assert.equal(pendingFrames(), 0);
    return deltas;
};

/**
 * @param {number[]} actual
 * @param {number[]} expected
 */
const assertClose = (actual, expected) => {
    assert.equal(actual.length, expected.length);
    for (const [index, value] of expected.entries())
        assert.ok(
            Math.abs(actual[index] - value) < 0.001,
            `${actual} invece di ${expected}`
        );
};

before(async () => {
    await warmup(120);
    MobCore.useFrame(() => {});
    await advance(2100, 120);
});

test('alla ripartenza un frame nominale, poi la durata reale di ogni frame', async () => {
    assertClose(await deltasOf([500, 1000 / 60, 1000 / 30, 5, 90]), [
        NOMINAL,
        1000 / 60,
        1000 / 30,
        5,
        90,
    ]);
});

test('un frame oltre 100ms vale un frame nominale, come per time', async () => {
    const [, lag, next] = await deltasOf([10, 300, 10]);
    assertClose([lag, next], [Math.round(NOMINAL), 10]);
});

test('stesso delta in tutte le code del giro', async () => {
    /** @type {Record<string, number>} */
    const deltas = {};
    const save =
        (/** @type {string} */ name) =>
        (/** @type {{ delta: number }} */ { delta }) => {
            deltas[name] = delta;
        };
    MobCore.useFrame(() => MobCore.useNextFrame(save('nextFrame')));
    MobCore.useFrameIndex(save('frameIndex'), 1);
    MobCore.useFrame(() =>
        MobCore.useNextTick(() =>
            MobCore.useFrame((data) => {
                save('frame')(data);
                MobCore.useNextTick(save('nextTick'));
            })
        )
    );
    await frame(10);
    await frame(25);
    assert.deepEqual(Object.keys(deltas).toSorted(), [
        'frame',
        'frameIndex',
        'nextFrame',
        'nextTick',
    ]);
    assertClose(Object.values(deltas), [25, 25, 25, 25]);
    await frame(10);
});
