/**
 * Harness dei test browser. Gira NEL BROWSER (bundle esbuild), non in Node.
 *
 * `test()` raccoglie i risultati, `done()` li pubblica in `globalThis.__TEST_RESULTS__`, che il runner
 * (`browser-runner.js`) legge via CDP. Gli errori non gestiti della pagina (`error`, `unhandledrejection`) diventano
 * test falliti.
 *
 * Vedi test/docs/MOB-JS.md §2–§4, STRUTTURA.md §7.
 */
import { MobJs } from '@mobJs';

/** @typedef {{ name: string; ok: boolean; error?: string; todo?: string; duration?: number }} TestResult */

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

/** @type {(() => any)[]} */
const afterEachHooks = [];

/**
 * Registra una funzione eseguita dopo ogni `test()` successivo del file, solo se il test è passato: se lancia, il test
 * fallisce con il suo messaggio. Per i controlli di coerenza dello stato interno (es. `assertModulesConsistent`).
 *
 * @param {() => any} fn
 */
export const afterEach = (fn) => {
    afterEachHooks.push(fn);
};

/**
 * Come in `node:test`, un test `todo` che fallisce non fa fallire il file: il runner lo conta a parte. Si usa per le
 * incoerenze (`todo: 'INCOERENZA <n> (test/docs/INCOERENZE.md): …'`, STRUTTURA.md §8).
 *
 * @param {string} name
 * @param {() => any} fn
 * @param {{ todo?: string }} [options]
 */
export const test = async (name, fn, { todo } = {}) => {
    const start = performance.now();
    try {
        await fn();
        for (const hook of afterEachHooks) await hook();
        results.push({
            name,
            ok: true,
            todo,
            duration: performance.now() - start,
        });
    } catch (error) {
        results.push({
            name,
            ok: false,
            error: format(error),
            todo,
            duration: performance.now() - start,
        });
    }
};

/**
 * Sostituisce `console.warn`/`console.error` per la durata di `fn` e restituisce i messaggi catturati (gli argomenti
 * uniti con uno spazio). I warning delle librerie non sporcano l'output e si possono verificare.
 *
 * @param {() => any} fn
 * @returns {Promise<{ warn: string[]; error: string[] }>}
 */
export const captureConsole = async (fn) => {
    const captured = {
        warn: /** @type {string[]} */ ([]),
        error: /** @type {string[]} */ ([]),
    };
    const { warn, error } = console;
    console.warn = (...args) => captured.warn.push(args.map(String).join(' '));
    console.error = (...args) =>
        captured.error.push(args.map(String).join(' '));
    try {
        await fn();
    } finally {
        console.warn = warn;
        console.error = error;
    }
    return captured;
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
