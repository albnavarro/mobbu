// @ts-check

import { MobCore } from '../../../../mob-core';
import { DEFAULT_CURRENT_REPEATER_STATE } from '../../../constant';
import { REPATE_PROXI_FAIL, REPEAT_PROXI_INDEX } from '../update/constant';

/**
 * Item of a repeat for a component not yet created: the id is written in the placeholder attribute.
 *
 * - `current` / `index`: the item when the placeholder was rendered.
 * - `proxi`: the `current` proxi of the item, to read value and index again when the component is created.
 *
 * @type {Map<string, { current: object; index: number; proxi?: Record<string, any> }>}
 */
export const currentRepeaterValueMap = new Map();

/**
 * @param {{ current: object; index: number; proxi?: Record<string, any> }} current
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
 * Read once ( the entry is deleted ), when the component is created.
 *
 * @param {string | undefined} id
 * @returns {{ current: object; index: number }}
 */
export const getComponentRepeaterState = (id = '') => {
    if (!id) return DEFAULT_CURRENT_REPEATER_STATE;

    const value = currentRepeaterValueMap.get(id);
    currentRepeaterValueMap.delete(id);
    if (!value) return DEFAULT_CURRENT_REPEATER_STATE;

    const { current, index, proxi } = value;

    /**
     * The placeholder can wait in the DOM ( parse stopped on an async component ) while its repeat updates: value
     * and index of the render are old. Read them now from the proxi of the item, as the repeat does for the
     * components already created ( INCOERENZA 80 ).
     *
     * - Repeat destroyed in the meantime: keep the rendered values, the component is going to be destroyed.
     */
    const freshValue = proxi?.['value'];
    return !proxi || freshValue === REPATE_PROXI_FAIL
        ? { current, index }
        : { current: freshValue, index: proxi[REPEAT_PROXI_INDEX] };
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
