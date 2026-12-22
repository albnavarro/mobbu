import { createTickQueue } from './create-tick-queue';

/**
 * Coda dei repeat. La attendono i moduli bind e l'invalidate dentro un item.
 */
const repeaterTickQueue =
    /** @type {ReturnType<typeof createTickQueue<import('./type').RepeaterTickQueueData>>} */ (
        createTickQueue({ name: 'RepeaterTick' })
    );

export const repeaterQueque = repeaterTickQueue.queue;
export const isRepeaterQueueEmpty = repeaterTickQueue.isEmpty;
export const incrementRepeaterTickQueue = repeaterTickQueue.increment;
export const repeaterTick = repeaterTickQueue.tick;
