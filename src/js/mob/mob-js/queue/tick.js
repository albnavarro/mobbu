import { createTickQueue } from './create-tick-queue';

/**
 * Coda globale: repeat, invalidate, watcher di `bindProps`, `renderComponent`. La attendono eventi, `loadPage` e
 * l'utente (`MobJs.tick()`).
 */
const tickQueue =
    /** @type {ReturnType<typeof createTickQueue<import('./type').TickQueueData>>} */ (
        createTickQueue({ name: 'Tick' })
    );

export const queue = tickQueue.queue;
export const isTickQueueEmpty = tickQueue.isEmpty;
export const incrementTickQueue = tickQueue.increment;

/**
 * Await that all bind props is completed
 */
export const tick = tickQueue.tick;
