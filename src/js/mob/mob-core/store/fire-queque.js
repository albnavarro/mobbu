import { useNextLoop } from '../utils/next-tick';

/**
@type {import('./type').MobStoreWatchWaintList}
*/
const waitMap = new Map();

/**
 * Check if prop exist in waitMap exist
 *
 * - Undefined && null is valid value
 */
const WAIT_PROP_MISSED = '__MOB_CORE_WAIT_PROP_MISSED';

/**
 * Clean waitMap when component is destroyed
 *
 * - WaitMap is global
 * - Component should be destroyed before useNextLoop is called.
 *
 * @type {(id: string) => void}
 */
export const removeIdFromWaitMap = (id) => {
    waitMap.delete(id);
};

/**
 * Toglie un callback `wait` già in coda per una prop.
 *
 * - Usata al destroy di uno store che osserva una prop di uno store collegato: la voce in coda è sotto l'id dello store
 *   che possiede la prop, `removeIdFromWaitMap` del proprio id non la raggiunge.
 * - La voce resta: gli altri callback in coda girano normalmente.
 *
 * @param {object} params
 * @param {string} params.id
 * @param {string} params.prop
 * @param {(...args: any[]) => void} params.fn
 * @returns {void}
 */
export const removeCallbackFromWaitMap = ({ id, prop, fn }) => {
    const entry = waitMap.get(id)?.get(prop);
    if (!entry) return;

    entry.callbacks = entry.callbacks.filter(
        (/** @type {Function} */ callback) => callback !== fn
    );
};

/**
 * Fire callback on state update ( setState, emit ). Used to fire callback in watch function.
 *
 * - Wait: ( fire next event loop )
 * - Why : before next loop prop maybe change
 * - WaitMap is global all instance add prop to this map.
 * - Save Prop ( key ) invoked in current loop inside `waitMap` ( track instance id for each key ).
 * - Inside next loop get each invoked prop for all instance and get the updated value ( maybe changed ).
 * - Then fire normally.
 * - Prop is deleted from waitMap before its callbacks are fired, so when multiple runCallbackQueqe is inked only one
 *   callback is fired, and a set/emit of the same prop inside a callback is queued for the next loop.
 * - `wait` watchers are queued before the synchronous ones are fired: a nested set of the same prop in a synchronous
 *   callback updates the queued value, it is never overwritten by the outer ( older ) one ( INCOERENZA 84 ).
 *
 * @param {import('./type').MobStoreCallbackQueue} param
 * @returns {void}
 */
export const runCallbackQueqe = ({
    watcherByProp,
    prop,
    newValue,
    oldValue,
    validationValue,
    instanceId,
}) => {
    const propWatchers = watcherByProp?.get(prop);
    if (!propWatchers || propWatchers.size === 0) return;

    for (const { fn, wait } of propWatchers.values()) {
        if (!instanceId || !wait) continue;

        /**
         * Wait next loop &&
         * Get all props for current instanceId.
         */
        const queueByInstanceId =
            waitMap.get(instanceId) ??
            /** @type{Map<string, any>} */ (new Map());

        /**
         * Props is in queue ?
         */
        const isFirstCycle = !queueByInstanceId.has(prop);

        /**
         * With multiple watch with multiple wait we should stare every single callback.
         */
        const callbacksAccumulated = isFirstCycle
            ? []
            : (queueByInstanceId.get(prop)?.callbacks ?? []);

        /**
         * Preserve old value before tick
         */
        const existing = queueByInstanceId.get(prop);

        /**
         * Update or initialize single prop value to last.
         */
        queueByInstanceId.set(prop, {
            newValue,

            /**
             * Preserve old value before tick
             *
             * - Check the entry, not its value: null and undefined are valid old values ( INCOERENZA 87 ).
             */
            oldValue: existing ? existing.oldValue : oldValue,
            validationValue,

            /**
             * NOTE: for more efficence consider to push `fn` instead use spread.
             */
            callbacks: [...new Set([...callbacksAccumulated, fn])],
        });

        /**
         * Update main instanceId map
         */
        waitMap.set(instanceId, queueByInstanceId);

        /**
         * Fire callback one tick after.
         *
         * - Fire only one time nextLoop is fired on first watch with wait props setteld.
         */
        if (isFirstCycle) {
            useNextLoop(() => {
                /**
                 * Get last updated value.
                 *
                 * - Undefined && null is a valid value.
                 */
                const currentPropsPerId = waitMap.get(instanceId);
                const current = currentPropsPerId?.has(prop)
                    ? currentPropsPerId.get(prop)
                    : WAIT_PROP_MISSED;

                /**
                 * Remove prop in instanceId map before firing.
                 *
                 * - A set/emit of the same prop inside a callback find no entry and schedule a new loop.
                 */
                currentPropsPerId?.delete(prop);

                /**
                 * If instanceId has no more prop in queque delete.
                 */
                if (currentPropsPerId?.size === 0) {
                    waitMap.delete(instanceId);
                }

                if (current !== WAIT_PROP_MISSED) {
                    /**
                     * Fire every single callback related to every watch with wait props active.
                     */
                    for (const currentFunction of current.callbacks) {
                        currentFunction(
                            current.newValue,
                            current.oldValue,
                            current.validationValue
                        );
                    }
                }
            });
        }
    }

    /**
     * Synchronous watchers.
     */
    for (const { fn, wait } of propWatchers.values()) {
        if (!wait) fn(newValue, oldValue, validationValue);
    }
};

/**
 * @param {import('./type').MobStoreCallbackQueue} param
 * @returns {Promise<any>}
 */
export const runCallbackQueqeAsync = async ({
    watcherByProp,
    prop,
    newValue,
    oldValue,
    validationValue,
}) => {
    const propWatchers = watcherByProp?.get(prop);
    if (!propWatchers || propWatchers.size === 0) return;

    for (const { fn, wait } of propWatchers.values()) {
        /**
         * Wait watcher works only with emit ( no async )
         */
        if (wait) continue;

        await fn(newValue, oldValue, validationValue);
    }
};
