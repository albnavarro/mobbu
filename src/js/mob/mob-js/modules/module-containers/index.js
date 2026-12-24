import { componentMap } from '../../component/component-map';
import { invalidateInstancesMap } from '../invalidate/invalidate-id-instances-map';
import { repeatInstancesMap } from '../repeater/repeat-id-instances-map';

/**
 * Container DOM node → ids of the repeat/invalidate that render inside it.
 *
 * @type {WeakMap<Node, Set<string>>}
 */
const moduleContainers = new WeakMap();

/**
 * Called by setParentRepeater / setParentInvalidate, when the container of the module is known.
 *
 * @param {object} params
 * @param {string} params.moduleId
 * @param {HTMLElement} params.container
 * @param {HTMLElement | undefined} params.previous - Container already saved in the instance, if any.
 * @returns {void}
 */
export const setModuleContainer = ({ moduleId, container, previous }) => {
    if (previous) moduleContainers.get(previous)?.delete(moduleId);

    const ids = moduleContainers.get(container) ?? new Set();
    ids.add(moduleId);
    moduleContainers.set(container, ids);
};

/**
 * @param {object} params
 * @param {string} params.id - Scope id.
 * @param {string} params.moduleId
 * @returns {string[]}
 */
const getObservedByModuleId = ({ id, moduleId }) => {
    const instance =
        repeatInstancesMap.get(moduleId) ??
        invalidateInstancesMap.get(moduleId);

    return instance?.scopeId === id ? [instance.observed].flat() : [];
};

/**
 * Props observed by the modules of the scope that contain the node.
 *
 * - Walk from the node up to the root of the scope.
 * - Only these modules can remove the node: their props keep the bind clean.
 *
 * @param {object} params
 * @param {string} params.id - Scope id.
 * @param {Node | null} params.node
 * @returns {string[]}
 */
export const getEnclosingObserved = ({ id, node }) => {
    if (!node) return [];

    const observed = [...(moduleContainers.get(node) ?? [])].flatMap(
        (moduleId) => getObservedByModuleId({ id, moduleId })
    );

    return node === componentMap.get(id)?.element
        ? observed
        : [...observed, ...getEnclosingObserved({ id, node: node.parentNode })];
};
