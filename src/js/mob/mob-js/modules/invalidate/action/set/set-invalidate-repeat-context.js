// @ts-check

import { ATTR_INVALIDATE } from '../../../../constant';
import { invalidateInstancesMap } from '../../invalidate-id-instances-map';

/**
 * Give to every invalidate found in a rendered element the repeater item that contains it.
 *
 * - Called by the repeater on every item render, and by an invalidate inside a repeater item on every re-render
 *   (nested invalidates are created again outside the repeater render).
 * - Add the context only if there is no correspondence: with nested repeaters the first render() fired is the
 *   deepest, same rule of `setRepeatAttribute`.
 * - The context holds what never changes for the life of the item (repeat id, observed state, key and the `current`
 *   proxi of the item): current value and index are read from the proxi when needed.
 *
 * @param {object} params
 * @param {Element | DocumentFragment} params.element - Rendered element, not yet parsed.
 * @param {import('../../type').InvalidateRepeatContext} params.repeatContext
 * @returns {void}
 */
export const setInvalidateRepeatContext = ({ element, repeatContext }) => {
    const placeholders = element?.querySelectorAll?.(
        `[${CSS.escape(ATTR_INVALIDATE)}]`
    );
    if (!placeholders) return;

    for (const placeholder of placeholders) {
        const invalidateId = placeholder.getAttribute(ATTR_INVALIDATE) ?? '';
        const item = invalidateInstancesMap.get(invalidateId);
        if (!item || item.repeatContext) continue;

        invalidateInstancesMap.set(invalidateId, { ...item, repeatContext });
    }
};

/**
 * @param {object} params
 * @param {string} params.invalidateId
 * @returns {import('../../type').InvalidateRepeatContext | undefined}
 */
export const getInvalidateRepeatContext = ({ invalidateId }) => {
    return invalidateInstancesMap.get(invalidateId)?.repeatContext;
};
