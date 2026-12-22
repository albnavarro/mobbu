import { MobScroll } from '@mobMotion';

const myTarget = document.querySelector('myTarget');

/**
 * Builtin properties
 */
const myParallax = MobScroll.createParallax({
    item: myTarget,
    properties: 'x',

    /**
     * Fast.
     */
    range: 9,

    /**
     * Slow.
     * range: 2,
     */
});

myParallax.init();
