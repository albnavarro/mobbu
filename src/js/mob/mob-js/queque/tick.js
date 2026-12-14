import { createTickQueue } from './create-tick-queue';

/**
 * Coda globale: repeat, invalidate, watcher di `bindProps`, `renderComponent`. La attendono eventi, `loadPage` e
 * l'utente (`MobJs.tick()`).
 */
const tickQueue =
    /** @type {ReturnType<typeof createTickQueue<import('./type').TickQuequeData>>} */ (
        createTickQueue({ name: 'Tick' })
    );

export const queque = tickQueue.queue;
export const isTickQuequeEmpty = tickQueue.isEmpty;
export const incrementTickQueuque = tickQueue.increment;

/**
 * Await that all bind props is completed
 */
export const tick = tickQueue.tick;
