import { MobScroll } from '@mobMotion';

const myTarget = document.querySelector('myTarget');

/**
 * Builtin properties
 */
const myScrollTrigger = MobScroll.createScrollTrigger({
    item: myTarget,
    properties: 'x',
    range: '+50vw',

    // from 0 to 15 deg.
    // properties: 'rotateY',
    // range: '+15deg',

    // opacity from 1 to 0.
    // properties: 'opacity',
    // range: '-1',

    // scale from 1 to 1.5
    // properties: 'scale',
    // range: '0.5',

    start: 'bottom',
    end: 'bottom +50vh',
});

myScrollTrigger.init();
