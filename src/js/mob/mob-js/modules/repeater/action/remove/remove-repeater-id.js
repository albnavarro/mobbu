// @ts-check

import { repeatIdsMap } from '../../repeat-ids-map';
import { repeatInstancesMap } from '../../repeat-id-intances-map';
import { repeatIdHostMap } from '../../repeat-id-host-map';

/**
 * Clean the two utils map on component destroy. Remove by componentId.
 *
 * @param {object} params
 * @param {string} params.id - Component id
 * @returns {void}
 */

export const removeRepeaterId = ({ id }) => {
    if (!repeatIdsMap.has(id)) {
        return;
    }

    const value = repeatIdsMap.get(id);
    if (!value) return;

    /**
     * Remove reference to parent Id taken from repeat web component.
     */
    for (const { repeatId } of value) {
        if (repeatInstancesMap.has(repeatId)) {
            repeatInstancesMap.delete(repeatId);
        }

        /**
         * Host non ancora consumato: componente distrutto prima di inizializzare il modulo (INCOERENZA 73).
         */
        repeatIdHostMap.delete(repeatId);
    }

    /**
     * Delete all
     */
    repeatIdsMap.delete(id);
};
