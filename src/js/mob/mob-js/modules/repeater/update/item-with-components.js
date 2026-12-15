// @ts-check

import { destroyComponentInsideNodeById } from '../../../component/action/remove-and-destroy/destroy-component-inside-node-by-id';
import { removeAndDestroyById } from '../../../component/action/remove-and-destroy/remove-and-destroy-by-id';
import { getRepeaterInnerWrap } from '../../../component/action/repeater';
import { destroyNestedInvalidate } from '../../invalidate/action/remove/remove-nested-invalidate';
import { destroyNestedRepeat } from '../action/remove/remove-nested-repeat';

/**
 * Item of a repeat with at least one component: operations shared by `addWithKey` and `addWithoutKey`.
 *
 * - The components come from `getElementsGroupedByKey` / `getElementsGroupedByIndex`.
 * - Item without components: see `native-item.js`.
 */

/**
 * Get the root node of the item.
 *
 * - The wrapper, if the components are inside another node.
 * - Without wrapper the item has only one component: its element is the root.
 *
 * @param {object} params
 * @param {{ id: string; element: HTMLElement }[]} params.components - Components of the item, at least one.
 * @returns {HTMLElement}
 */
export const getItemWithComponentsRoot = ({ components }) => {
    const [{ id, element }] = components;
    return /** @type {HTMLElement} */ (getRepeaterInnerWrap({ id }) ?? element);
};

/**
 * Destroy the item: nested modules, components, DOM ( I8 ).
 *
 * @param {object} params
 * @param {string} params.id - Component id where repeater is contained.
 * @param {{ id: string; element: HTMLElement }[]} params.components - Components of the item, at least one.
 * @returns {void}
 */
export const destroyItemWithComponents = ({ id, components }) => {
    /**
     * Read before the destroy, it clears the wrapper of the components.
     */
    const root = getItemWithComponentsRoot({ components });

    destroyNestedInvalidate({
        id,
        invalidateParent: root,
        includeParentElement: true,
    });

    destroyNestedRepeat({
        id,
        repeatParent: root,
        includeParentElement: true,
    });

    for (const { id: componentId } of components) {
        removeAndDestroyById({ id: componentId });
    }

    /**
     * Components of nested modules (repeat/invalidate inside the item) are not children of the item components:
     * destroy every component of the scope still inside the item, as for items without components ( INCOERENZA 65 ).
     */
    destroyComponentInsideNodeById({ id, container: root });

    root.remove();
};
