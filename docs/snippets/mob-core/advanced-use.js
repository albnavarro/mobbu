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
