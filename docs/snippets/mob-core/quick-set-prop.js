myStore.quickSetProp('prop', 10, { emit: true, fireComputed: false });

// Controlled object: merged with the current keys.
myStore.quickSetProp('myObject', { prop1: 2 });
