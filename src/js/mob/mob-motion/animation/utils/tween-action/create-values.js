/**
 * Initial data structure of time tween, spring and lerp.
 *
 * @type {import('./type.js').CreateValues}
 */
export const createValues = (obj) =>
    Object.entries(obj).map(([prop, value]) => ({
        prop,
        toValue: value,
        fromValue: value,
        currentValue: value,
        fromFn: () => 0,
        fromIsFn: false,
        toFn: () => 0,
        toIsFn: false,
        settled: false,
    }));
