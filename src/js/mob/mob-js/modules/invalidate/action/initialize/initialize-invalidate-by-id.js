// @ts-check

import { invalidateIdsMap } from '../../invalidate-ids-map';
import { invalidateInstancesMap } from '../../invalidate-id-instances-map';

/**
 * Initialize an invalidate ( attach the watch ) reading its instance now.
 *
 * - The instance is the only source: `initialized` says if the watch is already attached, a destroyed module has no
 *   instance.
 * - So a module is initialized once and never after its destroy, whoever asks and whenever ( I6 ).
 *
 * @param {object} params
 * @param {string} params.invalidateId
 * @returns {void}
 */
export const initializeInvalidateById = ({ invalidateId }) => {
    const item = invalidateInstancesMap.get(invalidateId);
    if (!item || item.initialized) return;

    item.initializeModule();
};

/**
 * Initialize all the invalidate declared by a component ( end of its parse ), in registration order: outer first.
 *
 * @param {object} params
 * @param {string} params.id - Scope component id.
 * @returns {void}
 */
export const initializeInvalidateByScopeId = ({ id }) => {
    const modules = invalidateIdsMap.get(id) ?? [];

    for (const { invalidateId } of modules) {
        initializeInvalidateById({ invalidateId });
    }
};
