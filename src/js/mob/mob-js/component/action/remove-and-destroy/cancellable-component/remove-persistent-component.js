import { nonPersistentComponentSet } from '../../../non-persistent-set';

/**
 * @param {string} id
 * @returns {void}
 */
export const removeNonPersistentComponent = (id) => {
    nonPersistentComponentSet.delete(id);
};
