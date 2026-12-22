import { MobScroll } from '@mobMotion';

const myTarget = document.querySelector('myTarget');

/**
 * Builtin properties
 */
const myScrollTrigger = MobScroll.createScrollTrigger({
    item: myTarget,
    properties: 'x',
    dynamicRange: () => {
        return myTarget.offsetWidth;
    },
    start: 'bottom',
    end: 'bottom +50vh',
});

myScrollTrigger.init();
