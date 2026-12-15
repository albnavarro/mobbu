import { getRepeaterComponentChildren } from '../../modules/repeater/action/set/set-repeat-component-children';
import { componentMap } from '../component-map';
import {
    addElementToWeakElementMap,
    getIdFromWeakElementMap,
} from '../weak-element-map';

/**
 * Update element root from generic to real after conversion.
 *
 * @param {object} obj
 * @param {string} obj.id
 * @param {HTMLElement | import('../../web-component/type').UserComponent} obj.newElement
 * @returns {void}
 */
export const setElementById = ({
    id = '',
    newElement = document.createElement('div'),
}) => {
    if (!id || id === '') return;

    const item = componentMap.get(id);
    if (!item) return;

    /**
     * Add element to main Map
     */
    componentMap.set(id, { ...item, element: newElement });

    /**
     * Add element to weakMap
     */
    addElementToWeakElementMap({ element: newElement, id });
};

/**
 * Get element by id
 *
 * @param {object} obj
 * @param {string} obj.id
 * @returns {HTMLElement | undefined}
 */
export const getElementById = ({ id = '' }) => {
    if (!id || id === '') return;

    const item = componentMap.get(id);
    return item?.element;
};

/**
 * Get element by id
 *
 * @param {object} obj
 * @param {HTMLElement | undefined} obj.element
 * @returns {string | undefined}
 */
export const getIdByElement = ({ element }) => {
    return element ? getIdFromWeakElementMap({ element }) : '';
};

/**
 * Get the components ( element && id ) of a repeat grouped by item key.
 *
 * - One scan for all the items: use it once before a loop on the items, instead of a scan for each item.
 * - The groups are a picture of this moment: read them again after a destroy.
 * - Keys are compared as string. Empty key is not a valid key: no components.
 *
 * @param {object} obj
 * @param {string} obj.repeatId
 * @returns {(keyValue?: any) => { id: string; element: HTMLElement }[]} - Get the components of an item by its key.
 */
export const getElementsGroupedByKey = ({ repeatId = '' }) => {
    const children = getRepeaterComponentChildren({ repeatId }).flatMap(
        (id) => {
            const component = componentMap.get(id);
            if (!component) return [];

            const { element, key } = component;
            return { element, id, key: String(key) };
        }
    );
    const childrenByKey = Map.groupBy(children, ({ key }) => key);

    return (keyValue = '') => {
        return keyValue === ''
            ? []
            : (childrenByKey.get(String(keyValue)) ?? []);
    };
};

/**
 * Get the components ( element && id ) of a repeat without key grouped by item index.
 *
 * - Items are only added or removed at the end: the index of a component never changes and identifies its item.
 * - Same rules of `getElementsGroupedByKey`: one scan for all the items, read again after a destroy.
 *
 * @param {object} obj
 * @param {string} obj.repeatId
 * @returns {(index: number) => { id: string; element: HTMLElement }[]} - Get the components of an item by its index.
 */
export const getElementsGroupedByIndex = ({ repeatId = '' }) => {
    const children = getRepeaterComponentChildren({ repeatId }).flatMap(
        (id) => {
            const component = componentMap.get(id);
            if (!component) return [];

            const { element, currentRepeaterState } = component;
            return { element, id, index: currentRepeaterState?.index };
        }
    );
    const childrenByIndex = Map.groupBy(children, ({ index }) => index);

    return (index) => childrenByIndex.get(index) ?? [];
};
