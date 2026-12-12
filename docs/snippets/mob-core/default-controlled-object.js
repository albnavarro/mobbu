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
