import { componentMap } from '../../component-map';
import { checkIfStateIsExportable } from './check-if-state-is-exportable';

/**
 * Set state
 *
 * @param {string} id
 * @param {string} prop
 * @param {any} value
 * @param {{ emit?: boolean }} [options]
 * @returns {void}
 */

export const setStateById = (
    id = '',
    prop = '',
    value,
    { emit = true } = {}
) => {
    if (!value && (!id || id === '') && (!prop || prop === '')) return;

    const item = componentMap.get(id);
    const state = item?.state;
    const componentName = item?.componentName ?? '';

    const stateIsExportable = checkIfStateIsExportable({
        componentName,
        propName: prop,
    });

    if (!stateIsExportable) {
        console.warn(
            `setStateById failed ${prop} in: ${componentName} is not exportable, maybe a slot bind state that not exist here?`
        );
        return;
    }

    if (!state) {
        console.warn(`setStateById failed no id found on prop: ${prop}`);
        return;
    }

    /**
     * Freeze: lo applica lo store del componente (`frozenProp`), la scrittura è saltata in silenzio.
     */
    state.set(prop, value, { emit });
};
