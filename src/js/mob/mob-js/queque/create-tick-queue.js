import { MobCore } from '../../mob-core';
import { awaitNextLoop } from './utils';

/**
 * Limite di default di una coda. Oltre questa dimensione si assume un loop infinito di watch.
 *
 * - Una lista con un repeat/invalidate per riga mette in coda un aggiornamento per riga con un solo `setState`: il
 *   limite deve stare ben sopra il numero di moduli aggiornati insieme (1000 dava falsi allarmi, ARCHITETTURA §14 O7).
 */
export const DEFAULT_MAX_QUEUE_SIZE = 100_000;

/**
 * Crea una coda di aggiornamenti asincroni: chi aggiorna il DOM entra con `increment` e ne esce con la funzione
 * restituita; chi deve leggere un DOM stabile aspetta `tick`. Usata da `tick`, `repeaterTick` e `invalidateTick`
 * (`queque/readme.md`).
 *
 * @template T
 * @param {object} params
 * @param {string} params.name - Nome nel warning di overflow.
 * @param {number} [params.maxSize]
 * @returns {{
 *     queue: Map<string, T>;
 *     isEmpty: () => boolean;
 *     increment: (props: T) => () => void;
 *     tick: (params?: {
 *         debug?: boolean;
 *         previousResolve?: (value: void | PromiseLike<void>) => void;
 *     }) => Promise<void>;
 * }}
 */
export const createTickQueue = ({ name, maxSize = DEFAULT_MAX_QUEUE_SIZE }) => {
    /**
     * @type {Map<string, T>}
     */
    const queue = new Map();

    const isEmpty = () => queue.size === 0;

    /**
     * @param {T} props
     * @returns {() => void}
     */
    const increment = (props) => {
        /**
         * Quando la coda cresce troppo possiamo essere nella condizione di un loop infinito.
         *
         * - Lanciamo un avvertimento.
         * - Risolviamo l'esecuzione cancellando la coda.
         */
        if (queue.size >= maxSize) {
            console.warn(
                `${name}: maximum queue size reached (${maxSize}). Likely an infinite watch loop. Queue force-cleared. `
            );

            queue.clear();
            return () => {};
        }

        const id = MobCore.getUnivoqueId();
        queue.set(id, props);

        return () => queue.delete(id);
    };

    /**
     * Si risolve quando la coda resta vuota alla fine di un `useNextLoop`.
     *
     * @param {object} params
     * @param {boolean} [params.debug]
     * @param {(value: void | PromiseLike<void>) => void} [params.previousResolve]
     * @returns {Promise<void>}
     */
    const tick = async ({ debug = false, previousResolve } = {}) => {
        if (debug) {
            for (const value of queue) {
                console.log(value);
            }
        }

        await awaitNextLoop();

        /**
         * After first cycle use previousResolve.
         */
        if (previousResolve && isEmpty()) {
            previousResolve();
            return;
        }

        return new Promise((resolve) => {
            /**
             * First loop resolve here if there is no queque.
             *
             * - This check should be true only in first loop.
             * - The other loop is resolved inside previous conditional
             */
            if (isEmpty()) {
                resolve();
                return;
            }

            tick({ debug, previousResolve: previousResolve ?? resolve });
        });
    };

    return { queue, isEmpty, increment, tick };
};
