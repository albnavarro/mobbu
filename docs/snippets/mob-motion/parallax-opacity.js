import { MobScroll } from '@mobMotion';

const myTarget = document.querySelector('myTarget');

/**
 * Opacity properties.
 * The opacity starts from the bottom edge of the screen and ends at the top edge.
 */
const myParallax = MobScroll.createParallax({
    item: myTarget,
    properties: 'opacity',
    opacityStart: 100,
    opacityEnd: 0,
});

myParallax.init();
