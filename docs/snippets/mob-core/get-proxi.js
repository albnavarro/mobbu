import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    myProp: {
        __value: '',
        __type: String,
    },
    myObj: {
        __value: {
            prop: 2,
            prop2: {
                nested: 10,
            },
        },
        __type: 'any',
    },
});

const proxi = myStore.getProxi();

myStore.watch('myProp', (value) => {
    console.log(value);
});

/**
 * Simple propierties
 */
proxi.myProp = 'test value';
proxi.myProp = 'test value 2';
proxi.myProp = 'test value 3';

/**
 * SAFE: override entire object and trigger reactivity.
 */
proxi.myObj = { prop: 3, prop2: { nested: 10 } };

/**
 * SAFE: update object and trigger reactivity.
 */
proxi.myObj = { ...proxi.myObj, prop: 4 }; // right

/**
 * BLOCKED: the copy is frozen, throws a TypeError in ES modules.
 */
proxi.myObj.prop = 10;

/**
 * !! DANGEROUS: nested objects are not frozen, mutates the store without firing watchers.
 */
proxi.myObj.prop2.nested = 20;
