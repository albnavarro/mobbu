/**
 * Wrong: mutates the original object
 */
store.update('myObj', (obj) => {
    obj.nested = 1;
    return obj;
});

/**
 * Correct: new object
 */
store.update('myObj', (obj) => ({
    ...obj,
    nested: 1,
}));

/**
 * Correct: with clone
 */
store.update(
    'myObj',
    (obj) => {
        obj.nested = 1;
        return obj;
    },
    { clone: true }
);
