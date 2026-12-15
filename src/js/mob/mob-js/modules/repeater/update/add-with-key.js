// @ts-check

import { getElementsGroupedByKey } from '../../../component/action/element';
import { getComponentNameByElement } from '../../../component/action/component';
import { getRepeaterInnerWrap } from '../../../component/action/repeater';
import { getDefaultComponent } from '../../../component/create-component';
import { getRepeaterNativeDOMChildren } from '../action/set/set-repeat-native-dom-children';
import {
    getItemToRemoveByKey,
    getUnivoqueByKey,
    mixPreviousAndCurrentData,
} from '../utils';
import {
    destroyItemWithComponents,
    getItemWithComponentsRoot,
} from './item-with-components';
import { destroyNativeItem } from './native-item';
import { updateRepeaterWithtKey } from './utils';

/**
 * @param {object} params
 * @param {HTMLElement} params.container
 * @param {HTMLElement} params.element
 */
const addDebugToComponent = ({ element, container }) => {
    const componentName = getComponentNameByElement(element);
    container.insertAdjacentHTML('beforeend', `<!-- ${componentName} --> `);
};

/**
 * Add new children by key.
 *
 * Each item follows its own path, not the one of the list: the same list can have items with components and native
 * items, and an item can change over time ( an invalidate inside it adds or removes a component ).
 *
 * - Item with components: found by the key of its components.
 * - Native item: no component has its key, found by the root node saved at the end of the last update.
 *
 * @param {object} params
 * @param {string} params.state - Observed state.
 * @param {Record<string, any>[]} params.current - Current state array
 * @param {Record<string, any>[]} params.previous - Current state array
 * @param {HTMLElement} params.repeaterParentElement - The div that contain repeater.
 * @param {string} params.key - Define id repeater use a key
 * @param {string} params.id - Component id where repeater is contained.
 * @param {import('../type').RepeaterRender} params.render - The render function that return repeater item.
 * @param {string} params.repeatId - Id of repeater
 * @returns {any[]}
 */
export const addWithKey = ({
    state = '',
    current = [],
    previous = [],
    repeaterParentElement = document.createElement('div'),
    key = '',
    id = '',
    render,
    repeatId,
}) => {
    /**
     * Get unique data array by key. Same list already stored as data of the repeat by `watchRepeat`, at the start of
     * the update: the proxi of the new items read it.
     */
    const currentUnique = getUnivoqueByKey({ data: current, key });

    /**
     * Root node of every item before this update. Used only for the items without components.
     */
    const rootByKey = new Map(
        getRepeaterNativeDOMChildren({ repeatId }).map(({ value, element }) => [
            value?.[key],
            element,
        ])
    );

    /**
     * ## REMOVE
     *
     * Destroy the items of the previous list not found in the current one.
     */
    const getComponentsToRemove = getElementsGroupedByKey({ repeatId });

    for (const item of getItemToRemoveByKey(previous, currentUnique, key)) {
        const keyValue = item?.[key];
        const components = getComponentsToRemove(keyValue);

        if (components.length > 0) {
            destroyItemWithComponents({ id, components });
            continue;
        }

        const element = rootByKey.get(keyValue);
        if (element) destroyNativeItem({ id, element });
    }

    /**
     * ## RESET
     *
     * Components grouped again, after the removals. One scan for the whole list, not one for each item.
     */
    const getPersistentComponents = getElementsGroupedByKey({ repeatId });
    const { debug } = getDefaultComponent();

    repeaterParentElement.replaceChildren();
    const fragment = new DocumentFragment();

    /**
     * ## NEW DOM
     *
     * Follow the sequence of the new list, one node for each item: rendered if new, the same node if persistent.
     */
    for (const { isNewElement, keyValue, index } of mixPreviousAndCurrentData(
        currentUnique,
        previous,
        key
    )) {
        if (isNewElement) {
            const newElement = updateRepeaterWithtKey({
                currentValue: currentUnique[index],
                index,
                state,
                repeatId,
                key,
                keyValue,
                render,
            });

            if (newElement) fragment.append(newElement);
            continue;
        }

        const components = getPersistentComponents(keyValue);

        if (components.length > 0) {
            fragment.append(getItemWithComponentsRoot({ components }));

            const [{ id: componentId, element }] = components;
            if (debug && !getRepeaterInnerWrap({ id: componentId })) {
                addDebugToComponent({
                    element,
                    container: repeaterParentElement,
                });
            }

            continue;
        }

        const element = rootByKey.get(keyValue);
        if (element) fragment.append(element);
    }

    repeaterParentElement.append(fragment);
    return currentUnique;
};
