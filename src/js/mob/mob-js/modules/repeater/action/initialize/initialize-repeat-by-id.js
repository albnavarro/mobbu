// @ts-check

import { repeatIdsMap } from '../../repeat-ids-map';
import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * Initialize a repeat ( attach the watch ) reading its instance now.
 *
 * - The instance is the only source: `initialized` says if the watch is already attached, a destroyed module has no
 *   instance.
 * - So a module is initialized once and never after its destroy, whoever asks and whenever ( I6 ).
 *
 * @param {object} params
 * @param {string} params.repeatId
 * @returns {void}
 */
export const initializeRepeatById = ({ repeatId }) => {
    const item = repeatInstancesMap.get(repeatId);
    if (!item || item.initialized) return;

    item.initializeModule();
};

/**
 * Initialize all the repeat declared by a component ( end of its parse ), in registration order: outer first.
 *
 * @param {object} params
 * @param {string} params.id - Scope component id.
 * @returns {void}
 */
export const initializeRepeatByScopeId = ({ id }) => {
    const modules = repeatIdsMap.get(id) ?? [];

    for (const { repeatId } of modules) {
        initializeRepeatById({ repeatId });
    }
};
