// @ts-check

/**
 * @type {Set<import('../../web-component/type').SlotComponent>}
 */
export const slotPlaceholder = new Set();

/**
 * @param {import('../../web-component/type').SlotComponent} slot
 * @returns {void}
 */
export const addSlotPlaceholder = (slot) => {
    slotPlaceholder.add(slot);
};

/**
 * Clean array after convertToRealElement
 *
 * @returns {void}
 */
export const clearSlotPlaceholder = () => {
    slotPlaceholder.clear();
};

/**
 * @param {object} params
 * @param {HTMLElement | import('../../web-component/type').UserComponent} params.element
 * @returns {import('../../web-component/type').SlotComponent | undefined}
 */
export const getUnnamedPlaceholderSlot = ({ element }) => {
    return [...slotPlaceholder].find((slot) => {
        const hasSlot = !slot?.getSlotName?.() && element.contains(slot);
        if (hasSlot) slotPlaceholder.delete(slot);

        return hasSlot;
    });
};

/**
 * @param {object} params
 * @param {string | undefined} params.name
 * @param {HTMLElement | import('../../web-component/type').UserComponent} params.element
 * @returns {import('../../web-component/type').SlotComponent | undefined}
 */
export const getSlotByName = ({ name, element }) => {
    return [...slotPlaceholder].find((slot) => {
        const hasSlot =
            slot?.getSlotName?.() === name && element.contains(slot);
        if (hasSlot) slotPlaceholder.delete(slot);

        return hasSlot;
    });
};

/**
 * @returns {import('../../web-component/type').SlotComponent[]}
 */
export const getAllSlot = () => {
    return [...slotPlaceholder];
};

/**
 * @returns {number}
 */
export const getSlotPlaceholderSize = () => {
    return slotPlaceholder.size;
};
