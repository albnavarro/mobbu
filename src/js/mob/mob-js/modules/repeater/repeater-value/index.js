// @ts-check

import { MobCore } from '../../../../mob-core';
import { DEFAULT_CURRENT_REPEATER_STATE } from '../../../constant';

/**
 * @type {Map<string, { current: object; index: number }>}
 */
export const currentRepeaterValueMap = new Map();

/**
 * @param {{ current: object; index: number }} current
 * @returns String
 */
export const setComponentRepeaterState = (current) => {
    /**
     * @type {string}
     */
    const id = MobCore.getUnivoqueId();
    currentRepeaterValueMap.set(id, current);

    return id;
};

/**
 * @param {string | undefined} id
 * @returns {{ current: object; index: number }}
 */
export const getComponentRepeaterState = (id = '') => {
    if (!id) return DEFAULT_CURRENT_REPEATER_STATE;

    const value = currentRepeaterValueMap.get(id);
    currentRepeaterValueMap.delete(id);

    return value ?? DEFAULT_CURRENT_REPEATER_STATE;
};

/**
 * Valori di item i cui segnaposto sono usciti dal DOM prima di essere creati (es. repeat di componenti async distrutto
 * durante il parse): non vengono mai letti. Pulizia di sicurezza al cambio rotta, a code ferme, come le altre mappe
 * legate agli attributi dei segnaposto (`removeOrphanTempIds`).
 *
 * @returns {void}
 */
export const removeOrphansRepeaterValue = () => {
    currentRepeaterValueMap.clear();
};
