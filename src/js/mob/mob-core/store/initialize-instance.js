import { UNTYPED } from './store-type';
import { initializeSpecificProp, initializeStoreData } from './store-utils';
import {
    STORE_SKIP_EQUAL_KEY,
    STORE_STRICT_KEY,
    STORE_TRANSFORM_KEY,
    STORE_TYPE_KEY,
    STORE_VALIDATE_KEY,
} from './constant';

/**
 * @param {import('./type').MobStoreParams} data
 * @returns {import('./type').StoreMapValue}
 */
export const initializeInstance = (data) => {
    return {
        watcherByProp: new Map(),
        watcherMetadata: new Map(),
        callbackComputed: new Set(),
        computedPropsQueue: new Set(),
        computedByProp: new Map(),
        computedSkippedByFreeze: new Set(),
        validationStatusObject: {},
        computedRunning: false,
        store: initializeStoreData({
            data,
        }),
        type: initializeSpecificProp({
            data,
            prop: STORE_TYPE_KEY,
            fallback: UNTYPED,
        }),
        fnTransformation: initializeSpecificProp({
            data,
            prop: STORE_TRANSFORM_KEY,
            fallback: (/** @type {any} */ value) => value,
        }),
        fnValidate: initializeSpecificProp({
            data,
            prop: STORE_VALIDATE_KEY,
            fallback: () => true,
        }),
        strict: initializeSpecificProp({
            data,
            prop: STORE_STRICT_KEY,
            fallback: false,
        }),
        skipEqual: initializeSpecificProp({
            data,
            prop: STORE_SKIP_EQUAL_KEY,
            fallback: true,
        }),
        proxiObject: undefined,
        boundedProxiObject: undefined,
        selfProxiObject: undefined,
        bindInstance: [],
        bindInstanceBy: [],
        unsubscribeBindInstance: [],
        proxiReadOnlyProp: new Set(),
        frozenProp: new Set(),
    };
};
