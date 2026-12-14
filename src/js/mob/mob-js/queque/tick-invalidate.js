import { createTickQueue } from './create-tick-queue';

/**
 * Coda degli invalidate. La attendono i moduli bind.
 */
const invalidateTickQueue =
    /** @type {ReturnType<typeof createTickQueue<import('./type').InvalidateTickQuequeData>>} */ (
        createTickQueue({ name: 'InvalidateTick' })
    );

export const invalidateQueque = invalidateTickQueue.queue;
export const isInvalidateQuequeEmpty = invalidateTickQueue.isEmpty;
export const incrementInvalidateTickQueuque = invalidateTickQueue.increment;
export const invalidateTick = invalidateTickQueue.tick;
