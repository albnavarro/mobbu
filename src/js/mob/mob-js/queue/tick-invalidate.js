import { createTickQueue } from './create-tick-queue';

/**
 * Coda degli invalidate. La attendono i moduli bind.
 */
const invalidateTickQueue =
    /** @type {ReturnType<typeof createTickQueue<import('./type').InvalidateTickQueueData>>} */ (
        createTickQueue({ name: 'InvalidateTick' })
    );

export const invalidateQueque = invalidateTickQueue.queue;
export const isInvalidateQueueEmpty = invalidateTickQueue.isEmpty;
export const incrementInvalidateTickQueue = invalidateTickQueue.increment;
export const invalidateTick = invalidateTickQueue.tick;
