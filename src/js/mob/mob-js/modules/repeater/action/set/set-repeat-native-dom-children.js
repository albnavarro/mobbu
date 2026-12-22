import { repeatInstancesMap } from '../../repeat-id-instances-map';

/**
 * Save the root node of every item, also the ones with components: an item can lose them before the next update.
 *
 * @param {object} params
 * @param {string} params.repeatId
 * @returns {void}
 */
export const setRepeaterNativeDOMChildren = ({ repeatId }) => {
    const item = repeatInstancesMap.get(repeatId);
    if (!item) return;

    const { element, currentData } = item;
    if (!element) return;

    /**
     * - Children are rendered from `currentData` ( unique by key when key is used ), so value is read from there, not
     *   from the raw state: with duplicate keys raw state index and DOM index are not aligned.
     */
    const children = /** @type {HTMLElement[]} */ ([...element.children]);

    repeatInstancesMap.set(repeatId, {
        ...item,
        nativeDOMChildren: children.map((child, index) => {
            return { index, value: currentData[index], element: child };
        }),
    });
};

/**
 * @param {object} params
 * @param {string} params.repeatId
 * @returns {{ index: number; value: any; element: HTMLElement }[]}
 */
export const getRepeaterNativeDOMChildren = ({ repeatId }) => {
    const item = repeatInstancesMap.get(repeatId);
    if (!item) return [];

    const { nativeDOMChildren } = item;
    return nativeDOMChildren;
};
