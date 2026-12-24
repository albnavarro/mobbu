import { componentMap } from '../../component-map';
import { removeAndDestroyById } from './remove-and-destroy-by-id';

/**
 * Check if the element is inside one of the containers, the container itself is excluded.
 *
 * Walk up from the element: the cost depends on the depth of the element, not on the number of containers.
 *
 * @param {object} params
 * @param {HTMLElement} params.element
 * @param {Set<Node>} params.containers
 * @returns {boolean}
 */
const isInsideContainers = ({ element, containers }) => {
    let node = element.parentNode;

    while (node) {
        if (containers.has(node)) return true;
        node = node.parentNode;
    }

    return false;
};

/**
 * @param {object} params
 * @param {string} params.id
 * @param {Set<Node>} params.containers
 * @returns {void}
 */
const destroyChildrenInside = ({ id, containers }) => {
    const child = componentMap.get(id)?.child;
    if (!child) return;

    for (const childId of Object.values(child).flat()) {
        const element = componentMap.get(childId)?.element;

        if (element && isInsideContainers({ element, containers })) {
            removeAndDestroyById({ id: childId });
            continue;
        }

        /**
         * Case: no children component found && nested repeater with a repeater without component. Component can be in a
         * nested repeater
         */
        destroyChildrenInside({ id: childId, containers });
    }
};

/**
 * Remove all children of component inside specific nodes.
 *
 * One scan of the components for all the nodes: to clean many nodes of the same component use one call.
 *
 * @param {Object} param
 * @param {string} param.id
 * @param {Node[]} param.containers
 * @returns {void}
 */
export const destroyComponentInsideNodeById = ({ id, containers }) => {
    if (containers.length === 0) return;
    destroyChildrenInside({ id, containers: new Set(containers) });
};
