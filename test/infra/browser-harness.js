/**
 * Harness dei test browser. Gira NEL BROWSER (bundle esbuild), non in Node.
 *
 * `test()` raccoglie i risultati, `done()` li pubblica in `globalThis.__TEST_RESULTS__`, che il runner
 * (`browser-runner.js`) legge via CDP. Gli errori non gestiti della pagina (`error`, `unhandledrejection`) diventano
 * test falliti.
 *
 * Vedi src/js/todo/test-concept/MOB-JS.md §2–§4, STRUTTURA.md §7.
 */
import { MobJs } from '@mobJs';

/** @typedef {{ name: string; ok: boolean; error?: string }} TestResult */

/** @type {TestResult[]} */
const results = [];

/** @param {any} error */
const format = (error) => String(error?.stack ?? error);

globalThis.addEventListener('error', (event) => {
    results.push({
        name: 'errore non gestito',
        ok: false,
        error: format(event.error ?? event.message),
    });
});

globalThis.addEventListener('unhandledrejection', (event) => {
    results.push({
        name: 'promise rifiutata non gestita',
        ok: false,
        error: format(event.reason),
    });
});

/**
 * @param {string} name
 * @param {() => any} fn
 */
export const test = async (name, fn) => {
    try {
        await fn();
        results.push({ name, ok: true });
    } catch (error) {
        results.push({ name, ok: false, error: format(error) });
    }
};

/**
 * Uguaglianza stretta (`Object.is`).
 *
 * @param {any} actual
 * @param {any} expected
 * @param {string} [message]
 */
export const eq = (actual, expected, message) => {
    if (!Object.is(actual, expected)) {
        throw new Error(
            `${message ? `${message}: ` : ''}expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`
        );
    }
};

/**
 * Uguaglianza con tolleranza per numeri in virgola mobile.
 *
 * @param {number} actual
 * @param {number} expected
 * @param {number} [eps]
 * @param {string} [message]
 */
export const close = (actual, expected, eps = 1e-6, message) => {
    if (!(Math.abs(actual - expected) <= eps)) {
        throw new Error(
            `${message ? `${message}: ` : ''}expected ${expected} ±${eps} got ${actual}`
        );
    }
};

/**
 * @param {any} value
 * @param {string} [message]
 */
export const ok = (value, message = 'expected truthy') => {
    if (!value) throw new Error(`${message}: got ${JSON.stringify(value)}`);
};

/**
 * Attende N requestAnimationFrame.
 *
 * @param {number} [n]
 * @returns {Promise<void>}
 */
export const frames = (n = 2) =>
    new Promise((resolve) => {
        const step = () => (--n ? requestAnimationFrame(step) : resolve());
        requestAnimationFrame(step);
    });

/**
 * Attende che il DOM sia stabile dopo una mutazione di stato: coda di MobJs (tick), poi bindText/bindObject/
 * bindEffect che passano da `useNextLoop` → `useFrame` (MOB-JS.md §3).
 */
export const settle = async () => {
    await MobJs.tick();
    await frames(2);
};

/** Pubblica i risultati per il runner. Da chiamare una volta, alla fine del file. */
export const done = () => {
    // @ts-ignore
    globalThis.__TEST_RESULTS__ = results;
};
