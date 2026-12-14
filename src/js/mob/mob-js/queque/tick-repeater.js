import { createTickQueue } from './create-tick-queue';

/**
 * Coda dei repeat. La attendono i moduli bind e l'invalidate dentro un item.
 */
const repeaterTickQueue =
    /** @type {ReturnType<typeof createTickQueue<import('./type').RepeaterTickQuequeData>>} */ (
        createTickQueue({ name: 'RepeaterTick' })
    );

export const repeaterQueque = repeaterTickQueue.queue;
export const isRepeaterQuequeEmpty = repeaterTickQueue.isEmpty;
export const incrementRepeaterTickQueuque = repeaterTickQueue.increment;
export const repeaterTick = repeaterTickQueue.tick;
