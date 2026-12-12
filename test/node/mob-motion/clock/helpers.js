/**
 * Helper condivisi dai test di MobMotion con il clock finto (non è un file di test: non matcha `*.test.js`).
 */
import { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { advance, pendingFrames, warmup } from '../../../infra/fake-browser.js';

/**
 * Il loop rAF è fermo e la cache di MobCore vuota. Controlla anche la causa (`getCacheCounter`), non solo l'effetto: una
 * entry di `useCache` mai consegnata tiene vivo il loop all'infinito (vedi `loop-stop.shared.js`).
 *
 * @param {string} label
 */
export const assertIdle = async (label) => {
    const { MobCore } =
        await import('../../../../src/js/mob/mob-core/index.js');
    assert.equal(
        MobCore.useCache.getCacheCounter(),
        0,
        `${label}: entry di useCache non consegnate`
    );
    assert.equal(pendingFrames(), 0, `${label}: il loop rAF è ancora attivo`);
};

/**
 * Rete di sicurezza: dopo ogni test (che distrugge o ferma le proprie animazioni) il loop deve fermarsi. Fa avanzare il
 * clock solo finché il loop è vivo, al massimo `maxMs` finti: i test già puliti non costano nulla.
 *
 * Va registrato al livello del file (o della funzione condivisa), accanto a `before(() => setupClock(hz))`.
 *
 * @param {number} hz
 * @param {number} [maxMs]
 */
export const guardLoopStop = (hz, maxMs = 5000) => {
    afterEach(async (context) => {
        let elapsed = 0;
        while (pendingFrames() > 0 && elapsed < maxMs) {
            await advance(100, hz);
            elapsed += 100;
        }
        await assertIdle(`dopo "${context.name}"`);
    });
};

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
