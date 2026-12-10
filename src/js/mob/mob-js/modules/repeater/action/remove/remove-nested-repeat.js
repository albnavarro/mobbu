import {
    getRepeatOrInvalidateInsideElement,
    MODULE_REPEATER,
} from '../../../common-repeat-invalidate';
import { removeRepeatByRepeatId } from './remove-repeat-by-repeat-id';

/**
 * Destroy nester repeat.
 *
 * @param {object} params
 * @param {string} params.id
 * @param {HTMLElement} params.repeatParent
 * @param {boolean} [params.includeParentElement] - Destroy also repeat whose container is `repeatParent` ( removed
 *   repeat item ). See `getRepeatOrInvalidateInsideElement`.
 * @returns {void}
 */
export const destroyNestedRepeat = ({
    id,
    repeatParent,
    includeParentElement = false,
}) => {
    /**
     * PlaceholderMap
     *
     * - Find module to destroy from modulePlaceholderMap
     * - Module must contained in moduleParent element
     */
    const repeatToDelete = getRepeatOrInvalidateInsideElement({
        moduleParentElement: repeatParent,
        skipInitialized: false,
        onlyInitialized: true,
        componentId: id,
        module: MODULE_REPEATER,
        includeParentElement,
    });

    for (const { unsubscribe, moduleId } of repeatToDelete) {
        /**
         * Repeat does not use an array to store unsubscribe function.
         *
         * - But invalidate doas it.
         * - For consistency in common function unsubscribe is wrapped in a array.
         */
        for (const fn of unsubscribe) {
            fn();
        }

        removeRepeatByRepeatId({ id, repeatId: moduleId });
    }
};
