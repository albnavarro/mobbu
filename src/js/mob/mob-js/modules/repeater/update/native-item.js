// @ts-check

import { destroyComponentInsideNodeById } from '../../../component/action/remove-and-destroy/destroy-component-inside-node-by-id';
import { destroyNestedInvalidate } from '../../invalidate/action/remove/remove-nested-invalidate';
import { destroyNestedRepeat } from '../action/remove/remove-nested-repeat';

/**
 * Item of a repeat without components: operations shared by `addWithKey` and `addWithoutKey`.
 *
 * - The root node comes from `getRepeaterNativeDOMChildren`: there is no component to ask it to.
 * - Item with components: see `item-with-components.js`.
 */

/**
 * Destroy the item: nested modules, their components, DOM ( I8 ).
 *
 * @param {object} params
 * @param {string} params.id - Component id where repeater is contained.
 * @param {HTMLElement} params.element - Root node of the item.
 * @returns {void}
 */
export const destroyNativeItem = ({ id, element }) => {
    destroyNestedInvalidate({
        id,
        invalidateParent: element,
        includeParentElement: true,
    });

    destroyNestedRepeat({
        id,
        repeatParent: element,
        includeParentElement: true,
    });

    /**
     * The item has no components of this repeat, but a nested repeat can have its own.
     */
    destroyComponentInsideNodeById({ id, container: element });

    element.remove();
};
