// @ts-check

import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * Is the first call to populate placeholderMap. Initialize all the props.
 *
 * Here we have scopeId, content is just render from getParamsForComponent() element: we will wait the end of parse.
 * initialize: we will wait fire function.
 *
 * @param {object} params
 * @param {string} params.repeatId
 * @returns {{ alive: boolean; value: any[] }}
 */
export const getRepeaterInstancesCurrentData = ({ repeatId }) => {
    const item = repeatInstancesMap.get(repeatId);
    return item
        ? { alive: true, value: item.currentData }
        : { alive: false, value: [] };
};
