/**
 * Helper condivisi dai test dello store (non è un file di test: non matcha `*.test.js`).
 */

import { storeMap } from '../../../../src/js/mob/mob-core/store/store-map.js';

/**
 * Fotografia dello stato interno di uno store nella mappa globale `storeMap` (per i test di pulizia).
 *
 * - `watchers`: watcher attivi per prop (`watcherByProp`, prop → numero). Una prop senza watcher non deve comparire.
 * - `metadata`: voci in `watcherMetadata` (unsubscribeId → prop), deve coincidere con la somma di `watchers`.
 * - `boundUnsubscribe`: unsubscribe dei watch su prop di store collegati (`unsubscribeBindInstance`).
 * - `bindInstance` / `bindInstanceBy`: id degli store collegati / che collegano questo store.
 *
 * Restituisce `undefined` se lo store non è più in `storeMap`.
 *
 * @param {{ getId: () => string }} store
 */
export const mapSnapshot = (store) => {
    const state = storeMap.get(store.getId());
    if (!state) return;

    return {
        watchers: Object.fromEntries(
            [...state.watcherByProp].map(([prop, map]) => [prop, map.size])
        ),
        metadata: state.watcherMetadata.size,
        boundUnsubscribe: state.unsubscribeBindInstance.length,
        bindInstance: [...state.bindInstance],
        bindInstanceBy: [...state.bindInstanceBy],
    };
};

/**
 * Snapshot di uno store "vuoto": nessun watcher, nessun bind.
 *
 * @param {Partial<ReturnType<typeof mapSnapshot>>} [override]
 */
export const emptySnapshot = (override = {}) => ({
    watchers: {},
    metadata: 0,
    boundUnsubscribe: 0,
    bindInstance: [],
    bindInstanceBy: [],
    ...override,
});

/**
 * Attende `n` giri di `useNextLoop` (= `setTimeout(0)`). Un livello per ogni `useNextLoop` annidato (computed a
 * cascata, `wait` dentro un computed, ...). Vedi test/docs/MOB-CORE.md §4.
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
