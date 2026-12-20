# A classic store based on the pub/sub pattern.

This module also powers the reactivity system in mobJs JavaScript components.

Internal logic, invariants and flow diagrams: [doc/ARCHITETTURA.md](./doc/ARCHITETTURA.md) (Italian).

### Note:

`MobCore.createStore` is an external reference that implement `mobStore`
So in module:

```javascript
// Module definition ( index.js of module level )
export * as MobCore from './modules';

//  ./modules
function createStore(data) {
    return mobStore(data);
}
```

#### useNextLoop implementation:

```javascript
/** @type{Set<() => any>} */
const setTimeOutQueque = new Set();

const runQueque = () => {
    /**
     * Work on a copy of the queue, cleared before running it:
     * a useNextLoop called inside a callback goes to the next loop.
     */
    const current = [...setTimeOutQueque];
    setTimeOutQueque.clear();

    let index = 0;

    try {
        for (; index < current.length; index++) {
            current[index]();
        }
    } finally {
        /**
         * A callback threw: the error is not caught, but the callbacks left
         * go back to the queue ( before the ones added meanwhile ) and run in the next loop.
         */
        const remaining = current.slice(index + 1);

        if (remaining.length > 0) {
            const added = [...setTimeOutQueque];
            setTimeOutQueque.clear();

            for (const fn of [...remaining, ...added]) {
                setTimeOutQueque.add(fn);
            }

            if (added.length === 0) setTimeout(runQueque, 0);
        }
    }
};

/**
 * @param {() => void} fn
 * @returns {void}
 */
export const useNextLoop = (fn) => {
    setTimeOutQueque.add(fn);

    if (setTimeOutQueque.size === 1) {
        setTimeout(runQueque, 0);
    }
};
```

### Feature

- Optional Dynamic type check
- Optional Transform function
- Optional Validation function
- Optional Equal check
- Proxi support

## Basic implementations:

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    props1: 0,
    props2: 'test',
});
```

## Advanced implementations

Each state can be declared by explicitly specifying the following properties: value, type, transform, validate, skipEqual, strict. To avoid confusion with a simple declaration, each of these properties must be preceded by the `__` character. To enable an advanced state, at least the `__value` property must be present.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    props1: {
        __value: 1,
        __type: Number,
        __transform: (val) => {
            return Math.round(val);
        },
        __validate: (val) => {
            return val > 0;
        },
        __strict: false,
        __skipEqual: false,
    },
    props2: {
        __value: 'test',
        __type: String,
    },
});
```

## Default ( controlled ) object:

You can nest up to **two levels** (supporting both basic and advanced use cases) for properties, as demonstrated in example below.

This implementation is designed to group multiple properties by `domain` rather than managing an object. It can only be used at the first level of property definition, as in the following example.

One of the advantages of this approach is the ability to use `set` or `update` to mutate a single property of the `object` without having to manage the object in its entirety, as shown in the `set` property section.

In this case, after the definition it will no longer be possible to add new properties; to add new properties dynamically use any

When using a `controlled object` but nesting it more than two levels deep (any plain object as the value of a
property of the group, unless the property is `any`), a warning is logged: at definition the data is still added to
the store and its validation status is set to false, with `set`/`update` the new value is rejected and the previous
one is kept, with its validation status. Arrays are allowed.

How `set`/`update` handle invalid data in a `controlled object`:

| Check                                       | Kind of error | Effect                                                                                        | Warning |
| ------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------- | ------- |
| value is not an object                      | structural    | the whole `set` is rejected                                                                   | yes     |
| key not declared in the object              | structural    | the whole `set` is rejected                                                                   | yes     |
| wrong `__type` on a key                     | structural    | the whole `set` is rejected, even valid keys                                                  | yes     |
| nesting deeper than two levels              | structural    | the whole `set` is rejected                                                                   | yes     |
| `__validate` fails on a key with `__strict` | runtime data  | only that key is discarded, the others are written; if every key is discarded nothing changes | no      |

Structural errors are programming errors: the store warns and doesn't apply an inconsistent `set`. `__strict` is data
validation: invalid values are dropped silently, as with a single property.
Structural errors are checked before validation: a rejected `set` doesn't call `__validate` and doesn't change the
validation status, which keeps describing the stored values (the error is reported by the warning).
At definition the data is already in the store and is kept: a key with a wrong `__type` or nested too deep gets a
warning and validation `false` (its `__validate` is not called), the other keys are validated normally.
Until that key is fixed, every write that passes it again is rejected as a whole: `update` with spread and
`proxi.myObject = { ...proxi.myObject, myProp: 1 }` included. Fix the key with an explicit `set` (`set('myObject', { key:
validValue })`); a `set` without the key works.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    myObject: {
        myProps: {
            __value: 'option1',
            __type: String,
            // Expects the option number: { myProps: 2 } → 'option2'.
            // A string is transformed again ('option2' → 'optionoption2') and fails __validate.
            __transform: (val) => {
                return `option${val}`;
            },
            __validate: (val) => {
                return ['option1', 'option2'].includes(val);
            },
        },
        myProps2: {
            __value: [],
            __type: Array,
        },
    },
});
```

## Nested object

To use an object with infinite insertions, employ the **any** type.
With any every value is accepted (no type check) and replaced as a whole, without merge. `__validate`, `__strict`,
`__transform` and `__skipEqual` (deep comparison) still apply, to the whole value.

The `any` type can also be used to handle custom data, such as classes and other personalized data implementations. When using `any`, no dynamic type checking will be performed.

Without `any` a class instance is not kept: declared as `{ myProp: new MyClass() }` it is read as a controlled object,
only its enumerable properties are stored (prototype and private fields are lost) and a warning is logged. Use
`{ __value: new MyClass(), __type: 'any' }`.

Note that this approach disables property-specific definitions for nested properties, this works only with advanced implementation.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    myProps: {
        __value: {
            prop: {
                nestedProp: {
                    nestedProp: {
                        value: 2,
                    },
                },
            },
        },
        __type: 'any',
    },
});
```

## State params

Details of the parameters if defining a single state via an advanced implementation. Recall that in this case the state is an object with a `__value` property and, optionally, `__type`, `__transform`, `__validate`, `__strict` and `__skipEqual`.

### \_\_value

Initial value

### \_\_type

The type can be defined as a native JavaScript object or in the form of a string.<br/>
The `object` type has been intentionally omitted. Please refer to the `default controlled object` section or the `any` type.
A single property (simple, or with a `__type` other than `'any'`) never accepts a plain object: the `set` is rejected
with a warning, even when the property has no `__type`.
An advanced property whose `__value` is a plain object must use `__type: 'any'`: without it (or with `Object`) a warning
is logged at definition, the property behaves like a `controlled object` and its `__type`, `__transform`,
`__validate`, `__strict` and `__skipEqual` are ignored.
A `__value` of the wrong type logs a warning at definition: the value is kept, with validation `false` (`__validate`
is not called).

- `Function` | 'Function' (`async` functions and generators included)
- `String` | 'String'
- `Number` | 'Number'
- `Boolean` | 'Boolean'
- `Array` | 'Array'
- `Element` | 'Element'
- `HTMLElement` | 'HTMLElement'
- `NodeList` | 'NodeList'
- `Set` | 'Set'
- `Map` | 'Map'
- 'Any'

### \_\_transform

Transformation function `(value, previousValue)` that processes values before type check and validation.
It is not applied to the initial `__value`.
If it returns `null` or `undefined` the result is ignored and the original value is used.

Prefer idempotent transforms (clamp, round, format: applying them twice gives the same result). The transform also
runs on values read from the store and written back, which are already transformed. With `(val) => val * 2`, after
`set('myProp', 4)` the store holds 8: `proxi.myProp = proxi.myProp` gives 16, and
`update('myProp', (val) => val + 1)` receives 8 (the stored value, not 4) and gives 18, not 10.

Inside a `controlled object` the transform is applied only to the keys whose new value differs from the current
one: `update` with spread (or `proxi.myObject = { ...proxi.myObject, myProps: 1 }`), which passes every key again,
doesn't transform the unchanged keys a second time. With an idempotent transform the result is then the same as a
single property, as long as the current value already went through the transform: the initial `__value` is not
transformed, so with `__value: 15` and a clamp to 10 a `set` of 15 gives 10 on a single property and leaves 15 in a
`controlled object`. With a non idempotent transform a value equal to the current
one is not transformed (8 stays 8, on a single property it becomes 16).

### \_\_validate

Validation function that analyzes values. It receives both the current value and previous value as parameters, returning a boolean result. Each property's validation status appears as watch function parameters and can be retrieved via the `getValidation()` method.
The function must return `true` or `false`: any other value (`undefined`, a number, a string, `null`) logs a warning
and the value is considered not valid (with `__strict` it is not set). In a `controlled object` it is called once
for each key passed to `set`, and not at all when the `set` is rejected by a structural error.
In a `controlled object` the watch receives the validation as an object (one boolean per key): never changed afterwards:
a `set` that updates the validation writes a new object. `getValidation()` returns the internal state, read-only like `get()`.

### \_\_skipEqual

If the value equals the previous one, the property won't update.
Plain objects and arrays are compared by content; class instances, DOM elements and other native objects are equal only
if they are the same reference.
This prevents watch execution and makes the property irrelevant to its related computed values.
The validation status is not changed either: `__validate` is called, but a skipped `set` keeps the status of the stored
value, as a rejected one (relevant only if `__validate` depends on the previous value or on external state).
In a `controlled object` the skip applies to the whole `set`, not to each key: the `set` is skipped only if every
key is equal. When at least one key changes, the validation of every key passed is rewritten, the unchanged ones
included: `update` with spread passes every key again, so a `__validate` based on the previous value
(`(val, old) => val !== old`) fails on the unchanged keys. Pass only the keys that change (`set('myObject', { myProp:
1 })`) or keep `__validate` dependent on the value only.
Default: `true`.

### \_\_strict

When true, the validation function acts as a blocker - the property updates only if validation succeeds.
The initial `__value` is always set: if it fails validation, only a warning is logged.
It is a declarative filter, not an error report: invalid values are dropped silently and the validation status keeps
the last accepted value, so the filtering rule lives in the store definition instead of in every component that writes.
To signal invalid input, use `__validate` without `__strict` and read the validation in the watch.
Default: `false`.

## Typescript support:

Every store can implement an interface describing its state structure.
This example demonstrates the pattern using jsDoc.
Note: The type parameter (for dynamic type checking) operates outside TypeScript's validation system.

```JavaScript
interface MyStoreType {
    prop1: number;
    prop2: string[];
}
```

```JavaScript
/**
 * @import {MobStoreParams} from '@mobStoreType';
 */

import { MobCore } from '@mobCore';

export const myStore = MobCore.createStore(
    /** @type {MobStoreParams<import('./type').MyStoreType>} */
    {
        prop1: {
            __value: 0,
            __type: Number,
        },
        prop2: {
            __value: [],
            __type: Array,
        },
    }
);
```

In .ts files, you can pass the interface as a generic parameter.

```JavaScript
import { MobCore } from '@mobCore';
import { DebugActiveComponentStore } from './type';

export const debugActiveComponentStore = MobCore.createStore<MyStoreType>({
    prop1: {
        __value: 0,
        __type: Number,
    },
    prop2: {
        __value: [],
        __type: Array,
    },
});
```

## Methods:

### GetProxi

Returns a proxy wrapper for the original object.

- `get`: The object automatically reflects the current state values.
- `set`: Goes through the same checks as `myStore.set('prop', value)` when modifying the object.

Using proxies enables the simplest way to both read and modify state values.

The proxy mechanism ensures that when an array or object property (excluding Map and Set) is accessed, it returns a `frozen copy` of that property. This prevents accidental direct mutations to the original store data.

It is important that the properties of connected stores are unique and do not cause collisions. The module is designed to maintain a reasonable level of simplicity. If you design a store to support one or more stores, the choice of property names becomes important. Compared to using tools like aliases, designing a proper naming convention allows you to manage the code in a simpler and more consistent way, both at the user level and at the library design level. The choice is debatable; at the moment I consider it the most coherent.

**Note:** This is not a deep freeze—deeply nested properties will still be accessible. It is a compromise between simplicity and security.

Writing a property that does not exist, belongs to a linked store, is the target of a computed or is read-only
(`setProxiReadOnlyProp`) logs a warning and, in ES modules (strict mode), throws a `TypeError`. `set` and `update` only
log the warning.

The proxy reads single properties: `Object.keys(proxi)` and `{ ...proxi }` are empty, use `get()` for the entire state.
Only arrays and plain objects are copied and frozen: class instances, DOM elements and other native objects are returned
as they are, like Map and Set.

With linked stores (see `BindStore`):

- `getProxi()`: own properties and properties of the linked stores.
- `getSelfProxi()`: own properties only.
- `getBoundedProxi()`: properties of the linked stores only.

```JavaScript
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
            }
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
* SAFE:
* override entire object and trigger reactivity.
*/
proxi.myObj = { prop: 3, prop2: { nested: 10 } };

/**
* SAFE:
* update object and trigger reactivity.
*/
proxi.myObj = { ...proxi.myObj, prop: 4 }; // right

/**
* BLOCKED:
* the copy is frozen, throws a TypeError in ES modules.
*/
proxi.myObj.prop = 10;

/**
* !! DANGEROUS:
* nested objects are not frozen: mutates the store without firing watchers.
*/
proxi.myObj.prop2.nested = 20;
```

### Set

Set store value:

Directly updates the state while maintaining reactivity.

set provides an alternative to proxy-based state updates.
It offers more configuration options than the proxy approach.

As described above, using `set` (and `update`) allows you to modify a single property of a `group` or `domain` ( complex object ). The new value will then be automatically merged with the original object.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    prop: 0,
    myComplexObj: {
        prop: {
            __value: 0,
            __type: Number,
        },
        prop2: {
            __value: 0,
            __type: Number,
        },
    },
});

myStore.set('prop', 2);

// It is possible modify single propierites of complexObject.
myStore.set('myComplexObj', { prop: 10 });
```

**Set options**

- `emit`: Modifies data without triggering reactions: watchers are not fired and related computed are not run. The value
  is already stored, so a later `set` of the same value is skipped by `skipEqual`: use `emit(prop)` to realign watchers
  and computed. Default: `true`.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    prop: 0,
    myComplexObj: {
        prop: {
            __value: 0,
            __type: Number,
        },
        prop2: {
            __value: 0,
            __type: Number,
        },
    },
});

// Do not issue any callbacks
myStore.set('prop', 2, { emit: false });
```

**Using with proxi**

Using proxy vs object key access:

```JavaScript
const proxi = myStore.getProxi();
myStore.set(() => proxi.prop, 2);
myStore.set(() => proxi.myObject, { prop: 10 });
```

### Update

Update store value:

update serves as a proxy alternative for state modifications,
offering additional configuration options beyond proxy capabilities.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    prop: 0,
    myObject: {
        prop: {
            __value: 0,
            __type: Number,
        },
        prop2: {
            __value: 0,
            __type: Number,
        },
    },
});

// Default
myStore.update('prop', (oldValue) => {
    return oldValue + 1;
});

// Object
myStore.update('myObject', (obj) => {
    return { ...obj, prop: 10 };
});
```

**Update options**

- `emit`: Modifies data without triggering reactions: watchers are not fired and related computed are not run. The value
  is already stored, so a later `set` of the same value is skipped by `skipEqual`: use `emit(prop)` to realign watchers
  and computed. Default: `true`.
- `clone`: Passes the callback a **shallow** copy of the current value (`Map`, `Set`, plain object, array): top-level
  mutations do not touch the original, nested objects are still shared. Class instances and native objects cannot be
  copied safely and are passed by reference: return a new instance, or mutate it and call `emit`. Default: `false`.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    myArray: {
        __value: [],
        __type: Array,
    },
});

/**
 * Clone a array and return new array with one item added with classic push methods.
 */
myStore.update(
    'myArray',
    (value) => {
        value.push(10);
        return value;
    },
    { clone: true, emit: true }
);
```

**Pay attention to mutations**

Without `clone` the callback receives the stored value itself: a mutation is applied immediately, before `__type`,
`__validate`, `__strict` and `skipEqual` run. The checks cannot undo it (a type warning is logged, but the value is
already written) and old and new value are the same object, so `skipEqual` sees no change and no watcher is fired.

```javascript
// Wrong: mutates the original object
store.update('myObj', (obj) => {
    obj.nested = 1;
    return obj;
});

// Correct: new object
store.update('myObj', (obj) => ({
    ...obj,
    nested: 1,
}));

// Correct: with clone
store.update(
    'myObj',
    (obj) => {
        obj.nested = 1;
        return obj;
    },
    { clone: true }
);
```

**With proxi**

Using proxy vs object key access:

```JavaScript
const proxi = myStore.getProxi();

// Default
myStore.update(
    () => proxi.prop,
    (oldValue) => {
        return oldValue + 1;
    }
);

// Object
myStore.update(
    () => proxi.myObject,
    (obj) => {
        return { ...obj, prop: 10 };
    },
    { clone: true, emit: true }
);
```

### Get

Returns the entire store

- use object destructuring to extract specific properties.

get provides a direct access alternative to proxy-based state reading.
The values are the internal state, not copies (with bindStore only the top-level object is new): treat them as read-only (mutating them changes the store without firing watchers). The proxi returns frozen copies of objects and arrays.

```JavaScript
const { prop } = myStore.get();
```

### Get props

Retrieves a specific property from the store.

getProp offers a direct alternative to proxy-based state access for reading values.
It returns the internal state, not a copy: treat it as read-only (mutating it changes the store without firing watchers). The proxi returns frozen copies of objects and arrays.

```JavaScript
const myProp = myStore.getProp('myProp');
```

### Watch

Subscribes to state changes and provides an unsubscribe callback for cleanup.

The watch system intentionally supports multiple watchers on the same property, regardless of whether the property’s
wait flag is false or true. This is because the store will later be used to create JavaScript components where
multiple watchers on the same property with different callbacks are anticipated.

Do not register a watcher from inside another watcher: it is not a supported pattern. A synchronous watcher added while
the watchers of the same prop are running is called in the same round, a `wait` one starts from the next change.

```JavaScript
const unsubscribe = myStore.watch('prop', (newValue, oldValue, validation) => {
    //
});

// Remove watcher froms store.
unsubscribe();
```

**Watch options**

- `wait`: Defers callback execution until the current JavaScript event loop completes, using the latest value. Only effective when emit-async is not used. Default: `false`.
- `immediate`: Triggers the initial callback with the current value right after subscription, at the end of the current JavaScript event loop (it performs an `emit` of the prop, so every watcher of the prop is fired, not only the new one). Default: `false`.

A `wait` callback always ends up with the latest value: if it sets (or emits) the property it watches, every `wait`
watcher of that property runs again in the next event loop. Make sure the value settles, otherwise it never stops.

Calling `unsubscribe` does not cancel a `wait` callback already queued in the current event loop. Destroying the store
does, also for the watchers it placed on the props of a bound store.

```JavaScript
const unsubscribe = myStore.watch(
    'prop',
    (newValue, oldValue, validation) => {
        //
    },
    { wait: true, immediate: true }
);

// Remove watcher froms store.
unsubscribe();
```

**With proxi**

Using proxy vs object key access:

```JavaScript
const proxi = myStore.getProxi();

const unsubscribe = myStore.watch(
    () => proxi.prop,
    (newValue, oldValue, validation) => {
        //
    },
    { wait: true, immediate: true }
);

// Remove watcher froms store.
unsubscribe();
```

### Emit

Triggers all property-specific callback functions with the current value as both `newValue` and `oldValue`, then updates
the computed that depend on the property. Watchers with `wait` are fired at the end of the current event loop.

```JavaScript
myStore.emit('prop');
```

**With proxi**

Using proxy vs object key access:

```JavaScript
myStore.emit(() => proxi.prop);
```

### Emit async

Processes all asynchronous property-related callbacks: they are awaited one after the other, in subscription order.
Watchers with `wait` are skipped. Returns a promise resolved with `{ success: boolean }` (`false` if the property does
not exist or the store is destroyed).

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    prop: {
        __value: '',
        __type: 'any',
    },
});

const myAsyncFunction = async (value) => {
    return new Promise((resolve) => {
        return setTimeout(() => {
            resolve(value + 1);
        }, 1000);
    });
};

myStore.watch('prop', async (value) => {
    const valueParsed = await myAsyncFunction(value);
    console.log(valueParsed);
});

myStore.set('prop', 'test', { emit: false });
await myStore.emitAsync('prop');
```

**With proxi**

Using proxy vs object key access:

```JavaScript
await myStore.emitAsync(() => proxi.prop);
```

### Computed

Computed properties automatically update when their dependencies (store properties) change. These values are recalculated in the JavaScript event loop. Key behaviors:
Batch processing: Multiple dependency changes trigger a single recomputation
Initial values are determined during initialization using current dependency states (synchronously).
Watchers of the target prop fire at the end of the current event loop with the initial value, then after every recomputation that changes it.

State Locking: After function definition, the target state becomes immutable to manual changes - only updatable through its computed function.

To configure the target of a computed property and its optional dependencies, you may specify either:
Property keys as strings
A function that returns the proxy's value

Computed properties must not contain side effects; only read operations should be performed inside them, and direct
updates to the store are never allowed. This ensures the consistency of the module.

**Explicit dependencies**

Using a functional approach lets you:

- Declare explicit dependencies
- Pass current dependency values as callback parameters
- Avoid relying on state values outside the callback context

When dependencies are explicitly declared:

- The callback receives only the specified dependencies
- Alternative: Access proxies directly within the callback

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    prop: 0,
    dependency1: 1,
    dependency2: 2,
});

myStore.computed(
    'prop',
    ({ dependency1, dependency2 }) => {
        return dependency1 + dependency2;
    },
    ['dependency1', 'dependency2']
);

console.log(myStore.get().prop); // 3

myStore.set('prop', 2); // Ignored, with a warning
```

**With proxi ( autodetect dependencies )**

Proxy automatically captures and tracks all accessed dependencies - no explicit declaration needed.

Dependencies are detected once, when the computed is defined, by running the callback an extra time. Properties read
only in a branch not taken at that moment are not tracked: with conditional reads
(`proxi.flag ? proxi.a : proxi.b`) declare the dependencies explicitly.

```JavaScript
// use proxi as calculation
myStore.computed('prop', () => {
    return proxi.dependency1 + proxi.dependency2;
});

// use proxi as propierites and dependencies
myStore.computed(
    () => proxi.prop,
    () => {
        return proxi.dependency1 + proxi.dependency2;
    }
);
```

**With proxi ( explicit dependencies )**

Use proxy to explicit define dependencies.

```JavaScript
// use proxi as propierites and dependencies
myStore.computed(
    () => proxi.prop,
    () => {
        return proxi.dependency1 + proxi.dependency2;
    },
    [() => proxi.dependency1, () => proxi.dependency2]
);
```

**Cascade computed**

Each level is recomputed in its own event loop. A computed that depends on both a property and another computed derived
from it runs twice: the first time with an intermediate value.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    initialProp: 1,
    dependency1: 0,
    dependency2: 0,
});

const proxi = myStore.getProxi();

myStore.computed(
    () => proxi.dependency1,
    () => {
        return proxi.initialProp * 2;
    }
);

myStore.computed(
    () => proxi.dependency2,
    () => {
        return proxi.dependency1 * 2;
    }
);
```

### BindStore

The module allows multiple stores to be linked, meaning that a specific store can be reactive to property mutations
in external stores linked via the bindStore method. When using properties such as computed, properties of the linked
store are explicitly referenced to leverage their reactivity. For this reason, in the store's lifecycle, it must
always be considered that any store linked via bindStore cannot be destroyed before the store it is linked to. The
store using bindStore must always be able to access the properties of the linked store to maintain consistency.

You can connect multiple stores to:

- Access their properties reactively
- Sync computations across stores

Connected stores will utilize these methods:

- get
- getProp
- getProxi, getBoundedProxi ( only as getter )
- watch
- computed ( linked properties as dependencies, not as target )
- emit
- emitAsync

The link covers one level: if `storeA` binds `storeB` and `storeB` binds `storeC`, `storeA` does not see the properties of
`storeC`. Binding is refused with a warning on a property name conflict (with the store itself or with another linked store, also
linked by a previous call), a circular link of any length, a store already linked or a store already destroyed. A refused call binds none of the stores passed.

Store that bind another store must be destroyed before binded store ( child store ) for consistency.

```JavaScript
import { MobCore } from '@mobCore';

const storeOne = MobCore.createStore({
    prop1: 0,
    sum: 0,
});

const storeTwo = MobCore.createStore({
    prop2: 0,
});

storeOne.bindStore([storeTwo]);
const proxi = storeOne.getProxi();

storeOne.watch('sum', (sum) => {
    console.log(sum);
});

storeOne.computed('sum', () => {
    return proxi.prop1 + proxi.prop2;
});

storeOne.set('prop1', 2);
storeTwo.set('prop2', 4);
```

To declare the type related to a store with bindings to other stores, you can use the WithSource utility. This will add the source of origin (the owning store) to the signature of each property when using proxies.

```JavaScript
import { WithSource } from '@mobJsType';

interface Store2 {
    prop2: number;
}

interface StoreOne extends WithSource<Store2> {
    prop1: number;
    sum: number;
}
```

### getId

Returns the unique ID of the store.

### getValidation

Returns the validation status of every property: a boolean, or an object with one boolean per key for a `controlled
object`. It is the internal state: treat it as read-only.

### debug / debugStore / debugValidate

Log to the console, as JSON, the entire internal record of the store, its values, or its validation status.

### setProxiReadOnlyProp

Utility to define which properties, when used through a proxy, will be read-only. Useful for integrations with other modules.

### freezeProp / unFreezeProp / getFrozenProps

`freezeProp(prop)` makes a property temporarily immutable: `set`, `update` and proxy writes are skipped silently (no
warning, no watcher, the `update` function is not called) until `unFreezeProp(prop)`. `emit` still fires the
watchers. Only the properties of the store itself can be frozen, not those of linked stores. Used by MobJs (component `freezeProp`, repeat/invalidate rendering).

If the property is the target of a `computed`, the recalculation is postponed, not lost: in the event loop after
`unFreezeProp` the computed runs once with the current values of its dependencies. While the property is frozen the
function of the computed is not executed. Writes made with `set`, `update` or
the proxy while the property is frozen are discarded.

`getFrozenProps()` returns the names of the properties frozen right now, as a new array (changing it does not touch
the store).

### Built-in objects Map/Set

Map and Set are always passed by reference, also by the proxi: mutating them directly changes the stored value without
firing watchers, and `emit` is needed to notify the change (it does not check `skipEqual`).
`set` or `update` with the same mutated instance compare the value with itself: with the default `__skipEqual` the
change is skipped. Set `__skipEqual: false`, or use `update` with `clone: true`, which compares two different instances.

```JavaScript
import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    myMap: {
        __value: new Map(),
        __type: Map,
        __skipEqual: false,
    },
});

const proxi = myStore.getProxi();

myStore.watch(() => proxi.myMap, (current) => {
    console.log('Map updated:', current.get('myKey'));
});

// Metodo 1: Diretto (raccomandato)
proxi.myMap.set('myKey', 10);
myStore.emit('myMap');

// Metodo 2: Update con clone
myStore.update(
    () => proxi.myMap,
    (map) => {
        map.set('myKey', 11);
        return map;
    },
    { clone: true }
);
```

### Destroy

Destroy store and remove all reference

After `destroy` every method is a silent no-op. The same goes for a proxi obtained before: reads return `undefined`,
writes are ignored without errors.

```JavaScript
myStore.destroy();

// Optional
myStore = null;
```

## architectural note:

Currently, no type of try/catch is implemented for callbacks passed to the store. This is an explicit design choice
at this stage. We aim to identify all issues with callbacks defined externally by the user: an error is never caught
and always reaches the console.

- An error in a synchronous callback ( watcher, `__validate`, `__transform` ) propagates from `set`.
- An error in a callback of the next loop ( `wait` watcher, computed, `immediate` ) is an uncaught error, but the script
  does not stop there. To avoid leaving other stores silently blocked, the queue of `useNextLoop` uses `try/finally`
  ( not `try/catch` ): the callbacks left in the queue run in the next loop, and the store whose callback threw
  starts again at the next change. Only the work of the callback that threw is lost.

#### 1) Sicurezza del Pattern di Mutazione Interna

In diversi punti del codice, lo stato viene gestito mediante shallow copy del wrapper object con mutazione diretta delle collection interne (Set/Map):

```javascript
const state = getStateFromMainMap(instanceId); // Shallow copy del wrapper
state.internalSet.add(value); // Mutazione diretta
updateMainMap(instanceId, state); // Aggiornamento
```

**Punti dove il Pattern è applicato**

- `store-set.js` -> `setProp()`, `setObj()` -> `store`, `validationStatusObject`
- `store-set.js` -> `addToComputedWaitLsit()` -> `computedPropsQueque` ( Set )
- `store-set.js` -> `storeComputedAction()` -> `callbackComputed`, `computedByProp`
- `store-watch.js` -> `subscribeWatch()`, `unsubScribeWatch()` -> `watcherByProp`, `watcherMetadata`
- `store-set.js` -> `fireComputed()`, `initializeCompuntedProp()` -> `computedSkippedByFreeze` ( Set )
- `frozen-prop.js` -> `frozenProp` ( Set ), `proxi-read-only.js` -> `proxiReadOnlyProp` ( Set )

Altri campi sono invece **sostituiti** con un valore nuovo, visibile solo dopo `updateMainMap`: `bindInstance`,
`bindInstanceBy`, `unsubscribeBindInstance`, `computedRunning`, i proxi, e `computedPropsQueque` quando `fireComputed()`
lo svuota. `waitMap` ( `fire-queque.js` ) è una Map globale, fuori dal record dello store.

**Perché è Sicuro**

- JavaScript Single-Threaded

```javascript
// Tutte le operazioni tra get e update sono atomiche
const state = getStateFromMainMap(instanceId); // Tick 1 - Inizio
state.computedPropsQueque.add(prop); // Tick 1 - Esecuzione
updateMainMap(instanceId, state); // Tick 1 - Fine
// Non esiste interleaving possibile
```

- Nessuna Asincronicità nel Mezzo
  Non ci sono await, Promise o callback asincroni tra la lettura ( `getStateFromMainMap` ) e la scrittura ( `updateMainMap` ). Il flusso è puramente sincrono.
  Tra lettura e scrittura girano però i callback sincroni dell'utente `__transform`, `__validate` e la funzione dei
  computed: non devono modificare lo store.

- Riferimento Condiviso Intenzionale
  La shallow copy restituisce un nuovo wrapper, ma le collection interne (Set/Map) sono riferimenti condivisi con l'oggetto nella mappa globale. Questo è intenzionale e sicuro perché:
  L'operazione di mutazione (`add`, `set`, `delete`) è immediata
  Non c'è yield del controllo tra la mutazione e l'aggiornamento della mappa
  L'ordine di esecuzione garantisce che ogni modifica sia visibile alle operazioni successive nello stesso tick

- Isolamento dei Callback

```javascript
// In fire-queque.js
if (isFirstCycle) {
    useNextLoop(() => {
        // Qui lo stato è garantito stabile
        const currentPropsPerId = waitMap.get(instanceId);
        // ...
    });
}
```

**Punti di Attenzione per Future Modifiche**
NON introdurre await o operazioni asincrone tra getStateFromMainMap e updateMainMap

```javascript
// ERRATO - Introduce race condition
async function dangerousOperation(instanceId, value) {
    const state = getStateFromMainMap(instanceId);
    await validateAsync(value); // YIELD! Altro codice può modificare lo stato
    state.store.prop = value; // Sovrascrive modifiche intermedie
    updateMainMap(instanceId, state);
}

// CORRETTO - Mantiene atomicità
function safeOperation(instanceId, value) {
    const state = getStateFromMainMap(instanceId);
    state.store.prop = value;
    updateMainMap(instanceId, state);
    // Eventuali operazioni async dopo l'update
}
```
