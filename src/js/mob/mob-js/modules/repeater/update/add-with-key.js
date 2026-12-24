// @ts-check

import {
    getElementsGroupedByKey,
    getIdByElement,
} from '../../../component/action/element';
import { getComponentNameByElement } from '../../../component/action/component';
import { getDefaultComponent } from '../../../component/create-component';
import { getRepeaterNativeDOMChildren } from '../action/set/set-repeat-native-dom-children';
import {
    getItemToRemoveByKey,
    getUniqueByKey,
    mixPreviousAndCurrentData,
} from '../utils';
import { destroyItems, getItemRoot } from './item';
import { placeItems } from './place-items';
import { updateRepeaterWithKey } from './utils';

/**
 * Debug mode: `placeItems` removes the comments with the component name, add them again before the items, as the parse
 * does.
 *
 * @param {(HTMLElement | undefined)[]} nodes
 * @returns {void}
 */
const addDebugComments = (nodes) => {
    for (const node of nodes) {
        if (!node || !getIdByElement({ element: node })) continue;

        node.insertAdjacentHTML(
            'beforebegin',
            `<!-- ${getComponentNameByElement(node)} --> `
        );
    }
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
    const currentUnique = getUniqueByKey({ data: current, key });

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

    destroyItems({
        id,
        items: getItemToRemoveByKey(previous, currentUnique, key).map(
            (item) => {
                const components = getComponentsToRemove(item?.[key]);

                return {
                    components,
                    root: getItemRoot({
                        components,
                        nativeRoot: rootByKey.get(item?.[key]),
                    }),
                };
            }
        ),
    });

    /**
     * ## NEW LIST
     *
     * Follow the sequence of the new list, one node for each item: rendered if new, the same node if persistent.
     *
     * - Components grouped again, after the removals. One scan for the whole list, not one for each item.
     */
    const getPersistentComponents = getElementsGroupedByKey({ repeatId });

    const nodes = mixPreviousAndCurrentData(currentUnique, previous, key).map(
        ({ isNewElement, keyValue, index }) =>
            isNewElement
                ? updateRepeaterWithKey({
                      currentValue: currentUnique[index],
                      index,
                      state,
                      repeatId,
                      key,
                      keyValue,
                      render,
                  })
                : getItemRoot({
                      components: getPersistentComponents(keyValue),
                      nativeRoot: rootByKey.get(keyValue),
                  })
    );

    /**
     * ## DOM
     *
     * Insert the new nodes and move the ones out of order, the others are not touched.
     */
    placeItems({
        container: repeaterParentElement,
        nodes: nodes.filter((node) => node !== null && node !== undefined),
    });

    const { debug } = getDefaultComponent();
    if (debug) addDebugComments(nodes);

    return currentUnique;
};
