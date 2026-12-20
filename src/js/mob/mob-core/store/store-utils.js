import { STORE_TYPE_KEY, STORE_VALUE_KEY } from './constant.js';
import { getLogStyle } from './log-style.js';
import { getStateFromMainMap } from './store-map.js';
import {
    checkType,
    isPlainObject,
    storeType,
    TYPE_IS_ANY,
} from './store-type.js';
import {
    storeComputedPropUsedWarning,
    storeDepthWarning,
    storeInstanceAsGroupWarning,
    storeObjectValueNotAnyWarning,
} from './store-warining.js';

/**
 * Get depth of Object
 *
 * @param {Object} object
 * @returns {number}
 */
export const maxDepth = (object) => {
    if (!storeType.isObject(object)) return 0;
    const values = Object.values(object);

    return values.length === 0
        ? 1
        : Math.max(...values.map((value) => maxDepth(value))) + 1;
};

/**
 * @param {any} data
 */
const isComplexState = (data) => {
    const isObject = storeType.isObject(data);
    return isObject && Object.hasOwn(data, STORE_VALUE_KEY);
};

/**
 * Prop avanzata con un oggetto semplice come `__value` e tipo diverso da `'any'` (assente, `Object`, ...).
 *
 * - Non è supportata (readme §__type): il valore finisce in `setObj` come un gruppo, ma le opzioni sono salvate per prop
 *   e non per chiave, quindi `__type`, `__transform`, `__validate`, `__strict`, `__skipEqual` sono ignorate.
 * - Il warning in dichiarazione indica la causa (test/docs/INCOERENZE.md voce 50).
 *
 * @param {any} value
 * @returns {boolean}
 */
const isObjectValueNotAny = (value) => {
    const type = value[STORE_TYPE_KEY];
    const isAny =
        storeType.isString(type) && type.toUpperCase() === TYPE_IS_ANY;

    return !isAny && storeType.isObject(value[STORE_VALUE_KEY]);
};

/**
 * Get Main Store Object. A prop can be a simple value, an advanced declaration (`key: { __value: 0, __validate: (val)
 * => ..., ... }`) or a group of them (one level).
 *
 * Returns initial props value.
 *
 * @param {import('./type.js').MobStoreParams} data
 * @param {boolean} shouldRecursive - Max 1 level of recurisivity.
 * @returns {Object<string, Object<string, any> | any>}
 */
export const getDataRecursive = (data, shouldRecursive = true) => {
    return Object.fromEntries(
        Object.entries(data).map(([key, value]) => {
            const isComplex = isComplexState(value);

            /**
             * First level value is an object. Recursive step to parse each props of object.
             *
             * - This step set shouldRecursive to false.
             */
            if (shouldRecursive && !isComplex && storeType.isObject(value)) {
                /**
                 * Istanza di classe in forma breve: è letta come un gruppo e perde prototipo e campi privati. Il dato
                 * resta gestito come prima, il warning indica la causa ( INCOERENZA 98 ).
                 */
                if (!isPlainObject(value)) {
                    storeInstanceAsGroupWarning(key, getLogStyle());
                }

                return [key, getDataRecursive(value, false)];
            }

            /**
             * Alert object as __value without 'any' (first level only: inside a group it is already a depth error).
             */
            if (shouldRecursive && isComplex && isObjectValueNotAny(value)) {
                storeObjectValueNotAnyWarning(key, getLogStyle());
            }

            /**
             * Alert too many nested obj without 'any'
             */
            if (!shouldRecursive && !isComplex && storeType.isObject(value)) {
                storeDepthWarning(3, getLogStyle());
            }

            /**
             * - Complex state: return value for specific KEY.
             * - Simple value: return value.
             */
            return [key, isComplex ? value[STORE_VALUE_KEY] : value];
        })
    );
};

/**
 * Returns specific object by Prop ( validate, skipequel, etc.. )
 *
 * @param {import('./type.js').MobStoreParams} data
 * @param {string} prop
 * @param {any} fallback
 * @param {boolean} shouldRecursive - Max 1 level of recursivity
 * @returns {Object<string, Object<string, any> | any>}
 */
export const getPropRecursive = (
    data,
    prop,
    fallback,
    shouldRecursive = true
) => {
    return Object.fromEntries(
        Object.entries(data).map(([key, value]) => {
            const isComplex = isComplexState(value);

            /**
             * First level value is an object. Recursive step to parse each props of object.
             *
             * - This step set shouldRecursive to false.
             */
            if (shouldRecursive && !isComplex && storeType.isObject(value)) {
                return [key, getPropRecursive(value, prop, fallback, false)];
            }

            /**
             * - Return value for specific KEY in complex state.
             */
            if (isComplex && Object.hasOwn(value, prop)) {
                const propParsed = storeType.isString(value[prop])
                    ? value[prop].toUpperCase()
                    : value[prop];

                return [key, propParsed];
            }

            /**
             * Simple value
             */
            return [key, fallback];
        })
    );
};

/**
 * @param {Object} obj
 * @param {import('./type.js').MobStoreParams} obj.data
 * @returns {Object<string, Object<string, any> | any>}
 */
export const inizializeStoreData = ({ data }) => {
    return getDataRecursive(data);
};

/**
 * @param {Object} obj
 * @param {import('./type.js').MobStoreParams} obj.data
 * @param {string} obj.prop
 * @param {any} obj.fallback
 * @returns {Object<string, Object<string, any> | any>}
 */
export const inizializeSpecificProp = ({ data, prop, fallback }) => {
    return getPropRecursive(data, prop, fallback);
};

/**
 * @param {Object} obj
 * @param {any} obj.value
 * @returns {any}
 */
export const cloneValueOrGet = ({ value }) => {
    if (checkType(Map, value)) {
        return new Map(value);
    }

    if (checkType(Set, value)) {
        return new Set(value);
    }

    if (isPlainObject(value)) {
        return { ...value };
    }

    return checkType(Array, value) ? [...value] : value;
};

/**
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string} param.prop
 * @returns {boolean}
 */
export const checkIfPropIsComputed = ({ instanceId, prop }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return false;

    const { callbackComputed } = state;

    const isComputed = [...callbackComputed].some(
        ({ prop: currentProp }) => prop === currentProp
    );

    if (isComputed) {
        storeComputedPropUsedWarning(prop, getLogStyle());
    }

    return isComputed;
};
