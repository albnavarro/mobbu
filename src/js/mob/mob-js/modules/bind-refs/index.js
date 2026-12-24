//@ts-check

import { componentMap } from '../../component/component-map';
import { ATTR_BIND_REFS_ID, ATTR_BIND_REFS_NAME } from '../../constant';

/**
 * Get all simple node HTMLElement from track id ( trackRefsCollection ). All ref has parent id so is possible to get it
 * at the end of current parse
 *
 * @param {object} params
 * @param {HTMLElement | import('../../web-component/type').UserComponent} params.element
 * @returns {{ [key: string]: { element: HTMLElement; scopeId: string }[] }}
 */
export const getBindRefs = ({ element }) => {
    const refs = element.querySelectorAll(`[${CSS.escape(ATTR_BIND_REFS_ID)}]`);

    /**
    @type{Record<string, any>}
    */
    const initialValue = {};

    return [...refs].reduce((previous, current) => {
        const refId = current.getAttribute(ATTR_BIND_REFS_ID);
        const refName = current.getAttribute(ATTR_BIND_REFS_NAME);
        current.removeAttribute(ATTR_BIND_REFS_ID);
        current.removeAttribute(ATTR_BIND_REFS_NAME);

        if (!refName) return previous;

        const newRefsByName = Object.hasOwn(previous, refName)
            ? [...previous[refName], { element: current, scopeId: refId }]
            : [{ element: current, scopeId: refId }];

        return { ...previous, [refName]: newRefsByName };
    }, initialValue);
};

/**
 * Sort refs in document order.
 *
 * - Only active refs: a detached node has no position, comparing it gives a wrong order.
 * - Refs already in order cost one comparison each.
 *
 * @param {HTMLElement[]} refs
 * @returns {HTMLElement[]}
 */
export const getRefsSorter = (refs) => {
    return [
        ...new Set(
            refs.toSorted((a, b) => {
                if (a === b || !a || !b) return 0;
                if (a.compareDocumentPosition(b) & 2) {
                    // b comes before a
                    return 1;
                }
                return -1;
            })
        ),
    ];
};

/**
 * Refs still inside the component: the others are cancelled by invalidate/repeater.
 *
 * @param {object} params
 * @param {HTMLElement[]} params.refs
 * @param {HTMLElement} params.element - Component root.
 * @returns {HTMLElement[]}
 */
const getActiveRefs = ({ refs, element }) =>
    refs.filter((ref) => element.contains(ref));

/**
 * Add the refs found by `getBindRefs` to their components.
 *
 * - No sort here: the order is resolved when the refs are read, see `getBindRefsById`.
 * - Cancelled refs are removed, otherwise a component that never reads its refs would keep the detached nodes in memory.
 *
 * @param {{ [key: string]: { element: HTMLElement; scopeId: string }[] }} refs
 */
export const addBindRefsToComponent = (refs) => {
    for (const [refName, entries] of Object.entries(refs)) {
        const entriesByScope = Map.groupBy(entries, ({ scopeId }) => scopeId);

        for (const [scopeId, scopeEntries] of entriesByScope) {
            const item = componentMap.get(scopeId);
            if (!item?.refs) continue;

            const { refs: previousRef, element: root } = item;
            const elements = scopeEntries.map(({ element }) => element);
            const activeRefs = Object.hasOwn(previousRef, refName)
                ? getActiveRefs({ refs: previousRef[refName], element: root })
                : [];

            componentMap.set(scopeId, {
                ...item,
                refs: {
                    ...previousRef,
                    [refName]: [...activeRefs, ...elements],
                },
            });
        }
    }
};

/**
 * Get the refs of the component, in document order.
 *
 * - Sorted at each read: a node can move without a new ref ( keyed repeat, external code ), so the order of the last parse
 *   is not reliable.
 *
 * @param {object} params
 * @param {string} params.id
 * @returns {{ [key: string]: HTMLElement[] }}
 */
export const getBindRefsById = ({ id }) => {
    const item = componentMap.get(id);
    if (!item) return {};

    const { refs, element } = item;
    if (!refs) return {};

    const refsUpdated = Object.entries(refs)
        .map(([name, collection]) => {
            return {
                name,
                collection: getRefsSorter(
                    getActiveRefs({ refs: collection, element })
                ),
            };
        })
        .reduce((previous, current) => {
            return { ...previous, [current.name]: current.collection };
        }, {});

    /**
     * Update store
     */
    componentMap.set(id, {
        ...item,
        refs: refsUpdated,
    });

    return refsUpdated;
};

/**
 * @param {object} params
 * @param {string} params.id
 * @returns {{ [key: string]: HTMLElement }}
 */
export const getBindRefById = ({ id }) => {
    const refs = getBindRefsById({ id });

    return Object.entries(refs).reduce((previous, [name, collection]) => {
        return { ...previous, [name]: collection?.[0] };
    }, {});
};
