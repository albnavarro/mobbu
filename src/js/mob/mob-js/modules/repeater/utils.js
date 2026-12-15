// @ts-check

import { MobCore } from '../../../mob-core';

/**
 * Extract from collectionA item not found in collectionB
 *
 * - CollectionA && collectionB should be a object
 * - Compare value for specific key
 * - Value should be number or string, comparison is a simple `===.`
 *
 * @param {Record<string, any>[]} collectionA
 * @param {Record<string, any>[]} collectionB
 * @param {string} key
 * @returns {any[]}
 */
export const getItemToRemoveByKey = (
    collectionA = [],
    collectionB = [],
    key = ''
) => {
    const valuesInB = new Set(collectionB.map((item) => item?.[key]));
    return collectionA.filter((item) => !valuesInB.has(item?.[key]));
};

/**
 * Identifies new elements in the current dataset by comparing against previous data.
 *
 * For each element in `current`, checks if it existed in `previous` based on a key value. Returns metadata for each
 * element indicating whether it's new and its position.
 *
 * @example
 *     const current = [{ id: 1 }, { id: 2 }, { id: 3 }];
 *     const previous = [{ id: 1 }, { id: 3 }];
 *
 *     mixPreviousAndCurrentData(current, previous, 'id');
 *
 *     // Returns: [
 *     //   { isNewElement: false, keyValue: 1, index: 0 },
 *     //   { isNewElement: true, keyValue: 2, index: 1 },
 *     //   { isNewElement: false, keyValue: 3, index: 2 }
 *     // ]
 *
 * @param {any[]} collectionA
 * @param {any[]} collectionB
 * @param {string} key
 * @returns {{ isNewElement: boolean; keyValue: string; index: number }[]}
 */
export const mixPreviousAndCurrentData = (
    collectionA = [],
    collectionB = [],
    key = ''
) => {
    const previousKeys = new Set(collectionB.map((el) => el?.[key]));
    return collectionA.map((el, index) => ({
        isNewElement: !previousKeys.has(el?.[key]),
        keyValue: el?.[key],
        index,
    }));
};

/**
 * Check if all new item in list has key.
 *
 * @param {object} obj
 * @param {any[]} obj.arr
 * @param {string} obj.key
 * @returns {boolean}
 */
const isKeyInEveryItem = ({ arr = [], key = '' }) => {
    return arr.every((/** @type {object} */ item) => {
        return MobCore.checkType(Object, item) && Object.hasOwn(item, key);
    });
};

/* eslint-disable unicorn/consistent-boolean-name -- exported API name */
/**
 * Check if current and previous array has key.
 *
 * @param {object} obj
 * @param {any[]} obj.current
 * @param {any[]} obj.previous
 * @param {string} obj.key
 * @returns {boolean}
 */
export const listKeyExist = ({ current, previous, key }) => {
    return (
        isKeyInEveryItem({ arr: current, key }) &&
        isKeyInEveryItem({ arr: previous, key })
    );
};
/* eslint-enable unicorn/consistent-boolean-name */

/**
 * Returns unique elements from an array based on a specific key value.
 *
 * - Keeps only the first occurrence of each key value, removing subsequent duplicates.
 *
 * @param {object} obj
 * @param {any[]} obj.data - Array of objects to deduplicate
 * @param {string} obj.key - Property key used for uniqueness check
 * @returns {Record<string, any>[]} Array with unique elements by key
 */
export const getUnivoqueByKey = ({
    data: currentCollection = [],
    key = '',
}) => {
    const seen = new Set();

    return currentCollection.filter((item) => {
        const value = item?.[key];
        if (seen.has(value)) return false;
        seen.add(value);
        return true;
    });
};
