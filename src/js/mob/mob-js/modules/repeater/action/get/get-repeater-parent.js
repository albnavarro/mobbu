// @ts-check

import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * - Delete repeater webComponent ( host ) from the DOM and from the instance.
 *
 * @param {object} params
 * @param {string} params.id - Repeat Id
 */
export const removeRepeaterWebComponent = ({ id }) => {
    const item = repeatInstancesMap.get(id);
    if (!item?.host) return;

    // @ts-ignore
    item.host.removeCustomComponent();
    item.host.remove();
    repeatInstancesMap.set(id, { ...item, host: undefined });
};

/**
 * - Get repeat parent by repeat id.
 * - Delete repeater webComponent
 *
 * @param {object} params
 * @param {string} params.id - Repeat Id
 * @returns {HTMLElement | undefined}
 */
export const getRepeatParent = ({ id }) => {
    if (!repeatInstancesMap.has(id)) {
        return;
    }

    /**
     * Remove webComponent after first call to repeaterParent
     */
    removeRepeaterWebComponent({ id });

    const parent = repeatInstancesMap.get(id);
    return parent?.element;
};
