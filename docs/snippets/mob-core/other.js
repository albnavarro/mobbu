myStore.debugStore();
myStore.debugValidate();

const id = myStore.getId();
myStore.setProxiReadOnlyProp(['myProp']);
myStore.freezeProp('myProp');
myStore.unFreezeProp('myProp');
