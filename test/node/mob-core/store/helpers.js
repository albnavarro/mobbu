/**
 * Helper condivisi dai test dello store (non è un file di test: non matcha `*.test.js`).
 */

/**
 * Attende `n` giri di `useNextLoop` (= `setTimeout(0)`). Un livello per ogni `useNextLoop` annidato (computed a
 * cascata, `wait` dentro un computed, ...). Vedi src/js/todo/test-concept/MOB-CORE.md §4.
 *
 * @param {number} [n]
 */
export const nextLoop = async (n = 1) => {
    for (let i = 0; i < n; i++)
        await new Promise((resolve) => setTimeout(resolve, 0));
};

/**
 * Cattura (e silenzia) `console[method]` per la durata del test. `t.mock` ripristina da solo a fine test.
 *
 * @param {import('node:test').TestContext} t
 * @param {'warn' | 'log'} [method]
 * @returns {string[]} Messaggi catturati, argomenti uniti da spazio.
 */
export const captureConsole = (t, method = 'warn') => {
    /** @type {string[]} */
    const messages = [];
    t.mock.method(console, method, (/** @type {any[]} */ ...args) => {
        messages.push(args.map(String).join(' '));
    });
    return messages;
};
