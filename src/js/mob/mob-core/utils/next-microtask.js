/**
@type{Set<() => any>}
*/
const microtaskQueue = new Set();

/**
 * Lavoriamo su una copia della coda.
 * Ripuliamo la coda prima di eseguirla.
 */
const flush = () => {
    const current = [...microtaskQueue];
    microtaskQueue.clear();

    for (const fn of current) {
        fn();
    }
};

/**
 * @param {() => void} fn
 * @returns {void}
 */
export const useMicrotask = (fn) => {
    microtaskQueue.add(fn);

    if (microtaskQueue.size === 1) {
        queueMicrotask(flush);
    }
};
