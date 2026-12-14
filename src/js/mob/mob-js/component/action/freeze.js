import { componentMap } from '../component-map.js';

/**
 * Congela una prop dello stato del componente.
 *
 * L'unica fonte del freeze è lo store del componente (`frozenProp` di MobStore): `set`, `update` e le scritture via
 * proxi sono saltate lì, quindi valgono per tutte le vie di scrittura (`setState`, `updateState`, `setStateById`,
 * `updateStateById`, proxi). Elenco corrente: `state.getFrozenProps()`.
 *
 * @param {object} obj
 * @param {string} obj.id
 * @param {string} obj.prop
 * @returns {void}
 */
export const freezePropById = ({ id = '', prop }) => {
    if (!id || id === '') return;

    componentMap.get(id)?.state?.freezeProp(prop);
};

/**
 * Scongela una prop dello stato del componente.
 *
 * @param {object} obj
 * @param {string} obj.id
 * @param {string} obj.prop
 * @returns {void}
 */
export const unFreezePropById = ({ id = '', prop }) => {
    if (!id || id === '') return;

    componentMap.get(id)?.state?.unFreezeProp(prop);
};
