// @ts-check

/**
 * @type {Set<import('../../web-component/type').UserComponent>}
 */
export const userPlaceholder = new Set();

/**
@returns {boolean}
*/
let shouldSkipAddUserComponent = false;

/**
 * Placeholders already taken by the parser (`getFirstUserChildPlaceholder`).
 *
 * - Between taking a placeholder and replacing it with the real element the parser awaits the component function: the
 *   placeholder is still in the DOM and not yet active.
 * - If a repeater moves it in the meantime (e.g. an outer keyed repeater re-inserting the node of an existing item
 *   while an inner repeater of that item is creating its components), `connectedCallback` would add it back to
 *   `userPlaceholder` and another parse would register the same component id twice.
 * - A placeholder taken by the parser never goes back in the queue. Moving it before the parse still works as usual
 *   (deleted on disconnect, added on connect).
 *
 * @type {WeakSet<import('../../web-component/type').UserComponent>}
 */
const consumedPlaceholder = new WeakSet();

/**
 * @param {import('../../web-component/type').UserComponent} element
 * @returns {void}
 */
export const addUserPlaceholder = (element) => {
    if (consumedPlaceholder.has(element)) return;
    userPlaceholder.add(element);
};

/**
 * @param {import('../../web-component/type').UserComponent} element
 * @returns {void}
 */
export const removeUserPlaceholder = (element) => {
    userPlaceholder.delete(element);
};

/**
 * UseComponent is inserted in orderf if dom insert ( naturally traversal ). Can't return array with all element because
 * when in this map there element that change position. When paren element switch position in parse the new element is
 * different. Get only first real element.
 *
 * Return an array with one element, to maintain compatibility with query solution.
 *
 * @param {Element} element
 * @returns {import('../../web-component/type').UserComponent | undefined}
 */
export const getFirstUserChildPlaceholder = (element) => {
    let userComponent;

    for (const item of userPlaceholder) {
        if (element?.contains(item) && item.getIsPlaceholder()) {
            userComponent = item;
            break;
        }
    }

    if (!userComponent) return;

    userPlaceholder.delete(userComponent);
    consumedPlaceholder.add(userComponent);
    return userComponent;
};

/**
 * @param {object} params
 * @param {Element} params.element
 * @returns {import('../../web-component/type').UserComponent[]}
 */
export const getAllUserChildPlaceholder = ({ element }) => {
    return (
        [...userPlaceholder].filter((component) => {
            return (
                element.contains(component) &&
                element !== component &&
                component.getIsPlaceholder?.()
            );
        }) ?? []
    );
};

/**
 * @param {object} params
 * @param {Element} params.element
 * @returns {import('../../web-component/type').UserComponent[]}
 */
export const getAllUserComponentUseNamedSlot = ({ element }) => {
    return (
        [...userPlaceholder].filter((component) => {
            return (
                element.contains(component) &&
                element !== component &&
                component.getIsPlaceholder?.() &&
                component?.getSlotPosition?.()
            );
        }) ?? []
    );
};

/**
 * @returns {number}
 */
export const getUserChildPlaceholderSize = () => {
    return userPlaceholder.size;
};

/**
 * Clean array at the end of app operation. Issue with element that switch position and there no real.
 *
 * @returns {Promise<void>}
 */
export const clearUserPlaceholder = async () => {
    userPlaceholder.clear();
};

/**
 * @param {boolean} shouldSkip
 * @returns {void}
 */
export const setSkipAddUserComponent = (shouldSkip) => {
    shouldSkipAddUserComponent = shouldSkip;
};

export const getSkipAddUserComponent = () => shouldSkipAddUserComponent;
