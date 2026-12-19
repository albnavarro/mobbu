const validation = myStore.getValidation();

myStore.debug();
myStore.debugStore();
myStore.debugValidate();

const id = myStore.getId();
myStore.setProxiReadOnlyProp(['myProp']);
myStore.freezeProp('myProp');
const frozenProps = myStore.getFrozenProps(); // ['myProp']
myStore.unFreezeProp('myProp');
