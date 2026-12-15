// @ts-check

import {
    getRepeatOrInvalidateInsideElement,
    MODULE_INVALIDATE,
} from '../../../common-repeat-invalidate';
import { initializeInvalidateById } from './initialize-invalidate-by-id';

/**
 * Initialize watch function of nested invalidate.
 *
 * Start initialize from older one, so child invalidate is render after parent invalidate
 *
 * @param {object} params
 * @param {HTMLElement | undefined} params.invalidateParent - Module parent HTMLElement
 * @param {string} params.id - Component id witch contain moduleParent is defined.
 * @returns {void}
 */

export const inizializeNestedInvalidate = ({ invalidateParent, id }) => {
    if (!invalidateParent) return;

    /**
     * PlaceholderMap
     *
     * - Find module to initialize from modulePlaceholderMap
     * - Module must contained in moduleParent element
     */
    const invalidateToInitialize = getRepeatOrInvalidateInsideElement({
        moduleParentElement: invalidateParent,
        skipInitialized: true,
        componentId: id,
        module: MODULE_INVALIDATE,
    });

    for (const { moduleId } of invalidateToInitialize) {
        initializeInvalidateById({ invalidateId: moduleId });
    }
};
