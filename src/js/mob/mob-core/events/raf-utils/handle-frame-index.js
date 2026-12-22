import { eventStore } from '../event-store.js';
import { getCurrentFrame, sanitizeFrame } from './frame-state.js';

/**
 * @type {Map<number, import('./type.js').HandleFrameCallback[]>}
 */
const indexCallbackMap = new Map();

/**
 * Last frame whose callbacks have been fired, -1 when the frame counter starts again from 0.
 *
 * While `currentFrame` is still this frame (handleFrameIndex / handleCache phase of the same render) a callback added
 * for it would get a key already fired and never reached again: it would stay in the map and keep the loop running.
 *
 * @type {number}
 */
let firedFrame = -1;

/**
 * Frame counter starts again from 0 (loop stopped or frame limit reached).
 *
 * @returns {void}
 */
const resetFiredFrame = () => {
    firedFrame = -1;
};

/**
 * Update each callback's frame when handleFrame resets its index to avoid too large numbers>
 *
 * @param {number} currentFrameLimit
 */
const updateKeys = (currentFrameLimit) => {
    const oldMapToArray = indexCallbackMap.entries().toArray();
    indexCallbackMap.clear();

    for (const [index, value] of oldMapToArray) {
        indexCallbackMap.set(index - currentFrameLimit, value);
    }

    resetFiredFrame();
};

/**
 * Fire callback.
 *
 * Se una funzione lancia l'errore non è intercettato: quelle dopo di lei restano sulla stessa chiave e `runFrame`
 * (handle-frame.js) le riprende al loop successivo.
 *
 * @example
 *     ```javascript
 *     handleFrameIndex.fire({ currentFrame, fps, time, delta });
 *     ```;
 *
 * @param {Object} obj
 * @param {number} obj.currentFrame
 * @param {number} obj.time
 * @param {number} obj.fps
 * @param {number} obj.delta
 * @returns {void}
 */
const fire = ({ currentFrame, time, fps, delta }) => {
    firedFrame = currentFrame;

    /**
     * Get arrays of callback related to the current currentFrame indexCb is a 'global' variables instead constant to
     * reduce garbage collector
     */
    const callbacks = indexCallbackMap.get(currentFrame) ?? [];
    if (!callbacks || callbacks.length === 0) return;

    let fired = 0;

    try {
        for (const item of callbacks) {
            fired++;
            item({ time, fps, delta });
        }
    } finally {
        const remaining = callbacks.slice(fired);

        if (remaining.length > 0) {
            indexCallbackMap.set(currentFrame, remaining);
        } else {
            indexCallbackMap.delete(currentFrame);
        }
    }
};

/**
 * Add callback to a specific frame.
 *
 * @memberof module:handleFrameIndex
 * @example
 *     ```javascript
 *     handleFrameIndex.add(({ fps, time, delta }) => {
 *         // code ...
 *     }, 5);
 *
 *     ```;
 *
 * @param {import('./type.js').HandleFrameCallback} callback - Callback function
 * @param {number} index - Decimali arrotondati, `NaN` e `Infinity` valgono 0 con un warning (`sanitizeFrame`).
 */
const add = (callback, index) => {
    const currentFrame = getCurrentFrame();

    /**
     * Current frame already fired (added by a handleFrameIndex / handleCache callback): run at the next frame.
     */
    const minIndex = currentFrame === firedFrame ? 1 : 0;
    const indexSanitize = sanitizeFrame(index, minIndex);

    /**
     * @type {number}
     */
    const frameIndex = indexSanitize + currentFrame;

    /**
     * Add callback to array related to specific index if exist or create in a bigger set of callback
     */
    const callbacks = indexCallbackMap.get(frameIndex) ?? [];
    indexCallbackMap.set(frameIndex, [...callbacks, callback]);
    eventStore.emit('requestFrame');
};

/**
 * Get callback array length
 *
 * @returns {number}
 */
const getAmountOfFrameToFire = () => {
    return indexCallbackMap.size;
};

/**
 * Execute a callback at a specific frame.
 */
export const handleFrameIndex = (() => {
    return {
        add,
        fire,
        updateKeys,
        getAmountOfFrameToFire,
        resetFiredFrame,
    };
})();
