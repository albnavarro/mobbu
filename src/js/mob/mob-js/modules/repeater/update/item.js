// @ts-check

import { destroyComponentInsideNodeById } from '../../../component/action/remove-and-destroy/destroy-component-inside-node-by-id';
import { removeAndDestroyById } from '../../../component/action/remove-and-destroy/remove-and-destroy-by-id';
import { getRepeaterInnerWrap } from '../../../component/action/repeater';
import { destroyNestedInvalidate } from '../../invalidate/action/remove/remove-nested-invalidate';
import { destroyNestedRepeat } from '../action/remove/remove-nested-repeat';

/**
 * Item of a repeat: operations shared by `addWithKey` and `addWithoutKey`.
 *
 * - Item with components: they come from `getElementsGroupedByKey` / `getElementsGroupedByIndex`.
 * - Native item: no component, the root node comes from `getRepeaterNativeDOMChildren`.
 */

/**
 * Get the root node of the item.
 *
 * - With components: the wrapper, if the components are inside another node. Without wrapper the item has only one
 *   component: its element is the root.
 * - Without components: the node saved at the end of the last update.
 *
 * @param {object} params
 * @param {{ id: string; element: HTMLElement }[]} params.components - Components of the item, empty for a native item.
 * @param {HTMLElement | undefined} params.nativeRoot
 * @returns {HTMLElement | undefined}
 */
export const getItemRoot = ({ components, nativeRoot }) => {
    if (components.length === 0) return nativeRoot;

    const [{ id, element }] = components;
    return /** @type {HTMLElement} */ (getRepeaterInnerWrap({ id }) ?? element);
};

/**
 * Destroy the removed items: nested modules, components, DOM ( I8 ).
 *
 * - All the items together: the components not tracked by the repeat are searched once for the whole list, not once for
 *   each item.
 * - The roots are read by the caller before the destroy, that clears the wrapper of the components.
 *
 * @param {object} params
 * @param {string} params.id - Component id where repeater is contained.
 * @param {{ root: HTMLElement | undefined; components: { id: string; element: HTMLElement }[] }[]} params.items
 * @returns {void}
 */
export const destroyItems = ({ id, items }) => {
    const roots = items
        .map(({ root }) => root)
        .filter((root) => root !== undefined);

    const components = items.flatMap((item) => item.components);

    for (const root of roots) {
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
    }

    for (const { id: componentId } of components) {
        removeAndDestroyById({ id: componentId });
    }

    /**
     * Components of nested modules (repeat/invalidate inside the item) are not children of the item components:
     * destroy every component of the scope still inside the items ( INCOERENZA 65 ).
     */
    destroyComponentInsideNodeById({ id, containers: roots });

    for (const root of roots) root.remove();
};
