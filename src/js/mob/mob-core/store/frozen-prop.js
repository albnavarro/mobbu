// @ts-check

import { getStateFromMainMap, updateMainMap } from './store-map';
import { recoverComputedSkippedByFreeze } from './store-set';

/**
 * Prop congelate: `set`, `update` e le scritture via proxi le saltano in silenzio (nessun warning, nessun watch).
 * Usato da MobJs per `freezeProp`/`unFreezeProp` del componente e durante il render di repeat/invalidate.
 *
 * @param {object} params
 * @param {string} params.instanceId
 * @param {string} params.prop
 * @param {boolean} params.frozen
 * @returns {void}
 */
export const setFrozenPropEntryPoint = ({ instanceId, prop, frozen }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    if (frozen) {
        state.frozenProp.add(prop);
    } else {
        state.frozenProp.delete(prop);
    }

    updateMainMap(instanceId, state);

    /**
     * Un computed ricalcolato durante il freeze non ha potuto scrivere: la prop torna allineata alle dipendenze.
     */
    if (!frozen) recoverComputedSkippedByFreeze({ instanceId, prop });
};

/**
 * Elenco delle prop congelate (copia: modificarlo non tocca lo store).
 *
 * @param {object} params
 * @param {string} params.instanceId
 * @returns {string[]}
 */
export const getFrozenPropsEntryPoint = ({ instanceId }) => {
    const state = getStateFromMainMap(instanceId);
    return state ? [...state.frozenProp] : [];
};
