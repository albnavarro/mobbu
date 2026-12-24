// @ts-check

import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * Get the list of the repeat and, with a key, the position of every item.
 *
 * @param {object} params
 * @param {string} params.repeatId
 * @returns {{ alive: boolean; value: any[]; indexByKey: Map<any, number> }}
 */
export const getRepeaterInstancesCurrentData = ({ repeatId }) => {
    const item = repeatInstancesMap.get(repeatId);
    return item
        ? {
              alive: true,
              value: item.currentData,
              indexByKey: item.indexByKey,
          }
        : { alive: false, value: [], indexByKey: new Map() };
};
