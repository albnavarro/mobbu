// @ts-check

import { getElementsGroupedByIndex } from '../../../component/action/element';
import { getDefaultComponent } from '../../../component/create-component';
import { addMultipleDOMElement } from '../../../parse/steps/utils';
import { getRepeaterNativeDOMChildren } from '../action/set/set-repeat-native-dom-children';
import { destroyItems, getItemRoot } from './item';
import { updateRepeaterWithoutKey } from './utils';

/**
 * @param {HTMLElement} container - Repeater parent element.
 */
const removeMissedDebugComment = (container) => {
    const lastElementChild = container.lastElementChild;
    if (!lastElementChild) return;

    let node = lastElementChild.nextSibling;

    while (node) {
        const nextNode = node.nextSibling;
        if (node.nodeType === Node.COMMENT_NODE) {
            node.remove();
        }

        node = nextNode;
    }
};

/**
 * Add or remove items at the end of the list. The persistent items are not touched.
 *
 * As in `addWithKey` each item follows its own path: with components, found by index, or native, found by the root
 * node saved at the end of the last update.
 *
 * @param {object} params
 * @param {string} params.state - Observed state.
 * @param {Record<string, any>[]} params.current - Current state array
 * @param {Record<string, any>[]} params.previous - Current state array
 * @param {HTMLElement} params.repeaterParentElement - The div that contain repeater.
 * @param {import('../type').RepeaterRender} params.render - The render function that return repeater item.
 * @param {string} params.id - Component id where repeater is contained.
 * @param {string} params.repeatId - Id of repeater
 * @returns {any[]}
 */
export const addWithoutKey = ({
    state = '',
    current = [],
    previous = [],
    repeaterParentElement = document.createElement('div'),
    render,
    repeatId,
    id,
}) => {
    /**
     * @type {number}
     */
    const currentLength = current.length;

    /**
     * @type {number}
     */
    const previousLength = previous.length;

    /**
     * @type {number}
     */
    const diff = currentLength - previousLength;

    /**
     * Add
     */
    if (diff > 0) {
        const currentRender = updateRepeaterWithoutKey({
            diff,
            current,
            previousLength,
            render,
            state,
            repeatId,
        });

        addMultipleDOMElement({
            elements: /** @type {Element[]} */ (currentRender),
            parent: repeaterParentElement,
            position: 'beforeend',
        });
    }

    /**
     * Remove
     */

    if (diff < 0) {
        const getComponents = getElementsGroupedByIndex({ repeatId });
        const rootByIndex = new Map(
            getRepeaterNativeDOMChildren({ repeatId }).map(
                ({ index, element }) => [index, element]
            )
        );

        destroyItems({
            id,
            items: Array.from({ length: -diff }, (_item, offset) => {
                const index = currentLength + offset;
                const components = getComponents(index);

                return {
                    components,
                    root: getItemRoot({
                        components,
                        nativeRoot: rootByIndex.get(index),
                    }),
                };
            }),
        });

        const { debug } = getDefaultComponent();
        if (debug) removeMissedDebugComment(repeaterParentElement);
    }

    return current;
};
