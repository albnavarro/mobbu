// @ts-check

import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * @returns {number}
 */

export const getNumberOfActiveRepeater = () => {
    return repeatInstancesMap.size;
};
