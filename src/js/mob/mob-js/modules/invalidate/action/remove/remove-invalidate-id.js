// @ts-check

import { invalidateIdsMap } from '../../invalidate-ids-map';
import { invalidateInstancesMap } from '../../invalidate-id-instances-map';
import { invalidateIdHostMap } from '../../invalidate-id-host-map';

/**
 * Clean the two utils map on component destroy. Remove by componentId.
 *
 * @param {object} params
 * @param {string} params.id - Component id
 * @returns {void}
 */

export const removeInvalidateId = ({ id }) => {
    if (!invalidateIdsMap.has(id)) {
        return;
    }

    const value = invalidateIdsMap.get(id);

    if (!value) return;

    /**
     * Remove reference to parent Id taken from invalidate web component.
     */
    for (const { invalidateId } of value) {
        if (invalidateInstancesMap.has(invalidateId)) {
            invalidateInstancesMap.delete(invalidateId);
        }

        /**
         * Host non ancora consumato: componente distrutto prima di inizializzare il modulo (INCOERENZA 73).
         */
        invalidateIdHostMap.delete(invalidateId);
    }

    /**
     * Delete all
     */
    invalidateIdsMap.delete(id);
};
