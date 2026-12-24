// @ts-check

import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * Get the position of every item by the value of its key.
 *
 * - Duplicate keys ( list with some item without key ): the first occurrence wins, as in `getUniqueByKey`.
 *
 * @param {object} params
 * @param {any[]} params.currentData
 * @param {string} params.key
 * @returns {Map<any, number>}
 */
const getIndexByKey = ({ currentData, key }) => {
    /**
     * @type {[any, number][]}
     */
    const positions = currentData.map((item, index) => [item?.[key], index]);
    return new Map(positions.toReversed());
};

/**
 * Save the list of the repeat and, with a key, the position of every item.
 *
 * - Only place where `currentData` is written: list and positions can not diverge.
 *
 * @param {object} params
 * @param {string} params.repeatId
 * @param {any[]} params.currentData
 * @param {string} params.key - Empty string without key.
 * @returns {void}
 */
export const setRepeaterInstancesCurrentData = ({
    repeatId,
    currentData,
    key,
}) => {
    const item = repeatInstancesMap.get(repeatId);
    if (!item) return;

    repeatInstancesMap.set(repeatId, {
        ...item,
        currentData,
        indexByKey: key ? getIndexByKey({ currentData, key }) : new Map(),
    });
};
