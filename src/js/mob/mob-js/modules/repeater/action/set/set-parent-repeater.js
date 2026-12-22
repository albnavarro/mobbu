// @ts-check

import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * Store parent repeat block from repeat webComponent.
 *
 * @param {object} params
 * @param {string} params.repeatId - Repeat id
 * @param {HTMLElement} params.host - WebComponent root
 */

export const setParentRepeater = ({ repeatId, host }) => {
    const item = repeatInstancesMap.get(repeatId);
    if (!item) return;

    const parent = /** @type {HTMLElement} */ (host.parentNode);

    /**
     * Container = parent of the host. The host stays in the instance until the first access to the container.
     */

    repeatInstancesMap.set(repeatId, {
        ...item,
        element: parent,
        host,
    });
};
