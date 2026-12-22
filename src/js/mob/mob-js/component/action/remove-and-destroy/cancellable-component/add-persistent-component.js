import { nonPersistentComponentSet } from '../../../non-persistent-set';

/**
 * @param {string} id
 * @returns {void}
 */
export const addNonPersistentComponent = (id) => {
    nonPersistentComponentSet.add(id);
};
