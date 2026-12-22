/**
 * Tempo reale con cui spring e lerp arrivano a metà corsa, con una durata a scelta per ogni frame (non è un file di
 * test). Il riferimento è il valore a 60Hz a regime. Tra due frame si interpola: con frame lunghi l'istante del valore
 * emesso dipenderebbe da dove cade il frame.
 */
import assert from 'node:assert/strict';
import { advance, getNow } from '../../../infra/fake-browser.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');

/** Metà corsa (ms) a 60Hz con i default. */
const REFERENCE = { spring: 318, lerp: 220 };

/** Un solo frame lungo `ms`. */
export const frame = (/** @type {number} */ ms) =>
    advance(ms * 0.999, 1000 / ms);

/**
 * @param {(index: number) => number} duration - Durata (ms) del frame.
 * @returns {Promise<{ spring: number; lerp: number }>}
 */
export const halfTimes = async (duration) => {
    const start = getNow();
    const result = { spring: Number.NaN, lerp: Number.NaN };
    const tweens = {
        spring: MobTween.createSpring({ data: { x: 0 } }),
        lerp: MobTween.createLerp({ data: { x: 0 } }),
    };
    for (const name of /** @type {const} */ (['spring', 'lerp'])) {
        let last = { at: 0, x: 0 };
        tweens[name].subscribe(({ x }) => {
            const at = getNow() - start;
            if (x >= 50 && Number.isNaN(result[name]))
                result[name] =
                    last.at + ((at - last.at) * (50 - last.x)) / (x - last.x);
            last = { at, x };
        });
        tweens[name].goTo({ x: 100 });
    }
    let index = 0;
    while (getNow() - start < 6000) await frame(duration(index++));
    tweens.spring.destroy();
    tweens.lerp.destroy();
    return result;
};

/**
 * @param {{ spring: number; lerp: number }} actual
 * @param {number} [frameMs] - Tolleranza: due frame (avvio e discretizzazione).
 */
export const assertHalfTimes = (actual, frameMs = 1000 / 60) => {
    for (const name of /** @type {const} */ (['spring', 'lerp']))
        assert.ok(
            Math.abs(actual[name] - REFERENCE[name]) <= frameMs * 2,
            `${name} a metà in ${actual[name].toFixed(0)}ms, atteso ${REFERENCE[name]}`
        );
};
