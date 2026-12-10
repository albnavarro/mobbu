import { MobScroll } from '@mobMotion';

const myTarget = document.querySelector('myTarget');

/**
 * Align: neutral position ( value 0 ).
 */
const myParallax = MobScroll.createParallax({
    item: myTarget,
    propierties: 'x',
    range: 6,

    /**
     * 0 is at center of the screen.
     */
    align: 'center',

    /**
     * 0 is at 20vh from bottom edge of the screen.
     * align: 20,
     */
});

myParallax.init();
