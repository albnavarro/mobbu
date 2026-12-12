import { MobCore } from '@mobCore';

const myStore = MobCore.createStore({
    myMap: {
        __value: new Map(),
        __type: Map,
        __skipEqual: false,
    },
});

const proxi = myStore.getProxi();

// proxi
proxi.myMap = proxi.myMap.set('myKey', 10);

// set
myStore.set(() => proxi.myMap, proxi.myMap.set('myKey', 10));
