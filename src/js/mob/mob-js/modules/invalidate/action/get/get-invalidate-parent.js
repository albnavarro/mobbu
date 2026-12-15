// @ts-check

import { invalidateInstancesMap } from '../../invalidate-id-instances-map';

/**
 * Get invalidate parent by invalidate id.
 *
 * @param {object} params
 * @param {string} params.id
 * @returns {HTMLElement | undefined}
 */
export const getInvalidateParent = ({ id }) => {
    const item = invalidateInstancesMap.get(id);
    if (!item) return;

    /**
     * Remove webComponent ( host ) after first call to invalidateParent: from the DOM and from the instance.
     */
    if (item.host) {
        // @ts-ignore
        item.host.removeCustomComponent();
        item.host.remove();
        invalidateInstancesMap.set(id, { ...item, host: undefined });
    }

    return item.element;
};
