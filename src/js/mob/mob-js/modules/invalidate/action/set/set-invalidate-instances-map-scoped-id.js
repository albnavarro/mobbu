// @ts-check

import { invalidateInstancesMap } from '../../invalidate-id-instances-map';

/**
 * Is the first call to populate placeholderMap. Initialize all the props.
 *
 * Here we have scopeId, content is just render from getParamsForComponent() element: we will wait the end of parse.
 * initialize: we will wait fire function.
 *
 * @param {object} params
 * @param {string} params.invalidateId - InvalidateId
 * @param {string} params.scopeId - ScopeId
 * @param {string[]} params.observe
 * @returns {void}
 */

export const initializeInvalidateInstancesMap = ({
    invalidateId,
    scopeId,
    observe,
}) => {
    invalidateInstancesMap.set(invalidateId, {
        element: undefined,
        host: undefined,
        initialized: false,
        observed: observe,
        scopeId,
        repeatContext: undefined,
        initializeModule: () => {},
        unsubscribe: [() => {}],
    });
};
