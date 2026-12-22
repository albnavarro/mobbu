// @ts-check

import { compareIdOrParentIdRecursive } from '../component/action/parent';
import { invalidateInstancesMap } from './invalidate/invalidate-id-instances-map';
import { repeatInstancesMap } from './repeater/repeat-id-instances-map';

export const MODULE_REPEATER = 'repeater';
export const MODULE_INVALIDATE = 'invalidate';

/**
 * Get all repeat or invalidate inside HTMLElement
 *
 * - Filter modules contained in target component ( componentId )
 * - Optionally skip initialized modules ( to initialize the new ones )
 * - Filter moduled where parentElement is contained in moduleParentElement
 *
 * @param {object} params
 * @param {HTMLElement} params.moduleParentElement - Main module container
 * @param {boolean} [params.skipInitialized] - Used if we want to initialize module. To destroy, all the modules are
 *   returned: a module rendered but not yet initialized ( between first render and watch ) must be destroyed with its
 *   node too, or it is initialized later on a cleared/detached container ( INCOERENZE 77, 78 ).
 * @param {string} [params.componentId] - The component where main module is defined
 * @param {string} params.module - Module type repeat or invalidate
 * @param {boolean} [params.includeParentElement] - Include modules whose container IS `moduleParentElement`. True
 *   only when `moduleParentElement` is a removed repeat item: a module placed directly in the item root has the item
 *   as container and must be destroyed with it. False (default) when an invalidate cleans its own container: it must
 *   not destroy itself or sibling modules in the same container.
 * @returns {{ moduleId: string; unsubscribe: (() => void)[] }[] | []}
 */
export const getRepeatOrInvalidateInsideElement = ({
    moduleParentElement,
    skipInitialized = false,
    componentId,
    module,
    includeParentElement = false,
}) => {
    const entries =
        module === MODULE_REPEATER
            ? repeatInstancesMap.entries()
            : invalidateInstancesMap.entries();

    const result = [];

    for (const item of entries) {
        const [
            moduleId,
            { element: currentModuleParent, initialized, scopeId, unsubscribe },
        ] = item;

        /**
         * Skip 1
         *
         * Check if current scopeId is contained in componentId ( directly or nested )
         */
        if (
            componentId &&
            !compareIdOrParentIdRecursive({
                moduleScopeId: scopeId ?? '',
                targetComponentId: componentId,
            })
        )
            continue;

        /**
         * Skip 2
         *
         * Only not initialized. Use to create nested modules
         */
        if (skipInitialized && initialized) continue;

        /**
         * Last condition, current module container is child main module container ( non only child of component where
         * module is defined ).
         *
         * - The container itself is excluded unless `includeParentElement` ( see params ).
         */
        const condition =
            currentModuleParent &&
            moduleParentElement?.contains(currentModuleParent) &&
            (includeParentElement ||
                moduleParentElement !== currentModuleParent);

        if (condition)
            result.push({
                moduleId,
                unsubscribe:
                    module === MODULE_REPEATER
                        ? [/** @type{() => {}} */ (unsubscribe)]
                        : /** @type{( () => {} )[]} */ (unsubscribe),
            });
    }

    return result;
};
