/**
 * Helper condivisi dai test di MobMotion con il clock finto (non è un file di test: non matcha `*.test.js`).
 */
import { advance, warmup } from '../../../infra/fake-browser.js';

/**
 * Warm-up degli fps e primo avvio del loop di MobCore, oltre i 2000ms di `firstRunDuration` (in cui `fps` vale
 * `instantFps` e non quello misurato dal loop). I test delle animazioni partono dopo, a regime.
 *
 * Il primo avvio del loop è coperto a parte da `test/node/mob-core/raf/first-run.shared.js` (INCOERENZA 8, corretta).
 *
 * @param {number} hz
 */
export const setupClock = async (hz) => {
    await warmup(hz);
    const { MobCore } =
        await import('../../../../src/js/mob/mob-core/index.js');
    MobCore.useFrame(() => {});
    await advance(2100, hz);
};

/**
 * Stato osservabile di una Promise senza `await` (che bloccherebbe il clock finto). Cattura sempre il rifiuto: in Node
 * un rifiuto `animationStop` non gestito fa fallire il file.
 *
 * @param {Promise<any> | undefined | void} promise
 */
export const track = (promise) => {
    /** @type {{ state: 'pending' | 'resolved' | 'rejected'; reason?: any }} */
    const result = { state: 'pending' };
    promise?.then(
        () => (result.state = 'resolved'),
        (reason) => {
            result.state = 'rejected';
            result.reason = reason;
        }
    );
    return result;
};

/** Microtask e timer pendenti (senza far avanzare il clock). */
export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
