import { getUnivoqueId } from '../utils';
import { removeCallbackFromWaitMap } from './fire-queque';
import { getLogStyle } from './log-style';
import { getStateFromMainMap, updateMainMap } from './store-map';
import { storeWatchWarning } from './store-warining';

/**
 * @param {import('./type').MobStoreWatchAction} param
 * @returns {import('./type').MobStoreWatchReturnObject}
 */
const subscribeWatch = ({ state, prop, callback, wait }) => {
    const { store, watcherByProp, watcherMetadata } = state;

    if (!store)
        return {
            state: undefined,
            unsubscribeId: '',
        };

    if (!Object.hasOwn(store, prop)) {
        storeWatchWarning(prop, getLogStyle());

        return {
            state: undefined,
            unsubscribeId: '',
        };
    }

    const id = getUnivoqueId();

    /**
     * Check if watcherByProp has current prop, if not create.
     */
    if (!watcherByProp.has(prop)) watcherByProp.set(prop, new Map());

    /**
     * Add data ( callback && wait value ) to current callbacks quque by prop.
     */
    watcherByProp.get(prop)?.set(id, { fn: callback, wait });

    /**
     * Add reference id ( unsubscribeId ) -> prop for fast unsubscribe.
     *
     * - Get prop from id
     * - Clean from watcherByProp record inside prop subMap.
     */
    watcherMetadata.set(id, prop);

    return {
        state: { ...state, watcherByProp, watcherMetadata },
        unsubscribeId: id,
    };
};

/**
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string} param.unsubscribeId
 */
const unsubScribeWatch = ({ instanceId, unsubscribeId }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const { watcherByProp, watcherMetadata } = state;
    if (!watcherByProp || !watcherMetadata) return;

    /**
     * Get reference prop by unsubscribeId
     */
    const prop = watcherMetadata.get(unsubscribeId);

    if (!prop) {
        return;
    }

    /**
     * - Delete record from watcherByProp.
     * - Remove record from watcherMetadata.
     */
    watcherByProp.get(prop)?.delete(unsubscribeId);
    watcherMetadata.delete(unsubscribeId);

    /**
     * - In case there is no more prop active remove main record from watcherByProp.
     */
    if (watcherByProp.get(prop)?.size === 0) {
        watcherByProp.delete(prop);
    }

    updateMainMap(instanceId, { ...state, watcherByProp, watcherMetadata });
};

/**
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string} param.prop
 * @param {boolean} param.wait
 * @param {(current: any, previous: any, validate: boolean | { [key: string]: boolean }) => void} param.callback
 * @returns {{ unwatch: (options?: { removeQueued?: boolean }) => void; success: boolean }}
 */
const watchMobStore = ({ instanceId, prop, callback, wait }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return { unwatch: () => {}, success: false };

    const { state: newState, unsubscribeId } = subscribeWatch({
        state,
        prop,
        callback,
        wait,
    });

    if (!newState) return { unwatch: () => {}, success: false };
    updateMainMap(instanceId, newState);

    /**
     * `removeQueued`: toglie anche il callback `wait` già in coda. Usato solo dal destroy dello store che ha messo il
     * watcher su uno store collegato; un unsubscribe normale non ferma un callback già in coda.
     */
    const unwatch = ({ removeQueued = false } = {}) => {
        unsubScribeWatch({ instanceId, unsubscribeId });

        if (removeQueued && wait) {
            removeCallbackFromWaitMap({ id: instanceId, prop, fn: callback });
        }
    };

    return { unwatch, success: true };
};

/**
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string} param.prop
 * @param {(current: any, previous: any, validate: boolean | { [key: string]: boolean }) => void} param.callback
 * @param {boolean} param.wait
 * @returns {{ unwatch: () => void; success: boolean }} - `success: false` se il watcher non è registrato (prop
 *   inesistente, store distrutto): `index.js` non prenota l'`emit` di `immediate` ( INCOERENZA 96 ).
 */
export const watchEntryPoint = ({ instanceId, prop, callback, wait }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return { unwatch: () => {}, success: false };

    /**
     * Prioritá agli store propi ( itself )
     */
    if (Object.hasOwn(state.store, prop)) {
        return watchMobStore({ instanceId, prop, callback, wait });
    }

    /**
     * Se la prop non é nello store itself controlliamo gli store bounded.
     */
    const { bindInstance, unsubscribeBindInstance } = state;

    const currentBindId =
        bindInstance.find((id) => {
            const store = getStateFromMainMap(id)?.store;
            return store && Object.hasOwn(store, prop);
        }) ?? '';

    /**
     * Prop non presente né nello store né negli store collegati: avvisa e non registra nulla (nessun unsubscribe
     * vuoto accumulato in `unsubscribeBindInstance`).
     */
    if (!currentBindId) {
        storeWatchWarning(prop, getLogStyle());
        return { unwatch: () => {}, success: false };
    }

    const { unwatch: innerUnsubscribe, success } = watchMobStore({
        instanceId: currentBindId,
        prop,
        callback,
        wait,
    });

    /**
     * WatchMobStore get/update store,
     *
     * - If prop is in current instanceId watchMobStore update state.
     * - So reload fresh state.
     */
    const stateAfterWatchInit = getStateFromMainMap(instanceId);
    if (!success || !stateAfterWatchInit)
        return { unwatch: () => {}, success: false };

    updateMainMap(instanceId, {
        ...stateAfterWatchInit,
        unsubscribeBindInstance: [...unsubscribeBindInstance, innerUnsubscribe],
    });

    const unwatch = () => {
        innerUnsubscribe();

        const stateAfterUnsubscribe = getStateFromMainMap(instanceId);
        if (!stateAfterUnsubscribe) return;

        updateMainMap(instanceId, {
            ...stateAfterUnsubscribe,
            unsubscribeBindInstance:
                stateAfterUnsubscribe.unsubscribeBindInstance.filter(
                    (unsubscribe) => unsubscribe !== innerUnsubscribe
                ),
        });
    };
    return { unwatch, success: true };
};
