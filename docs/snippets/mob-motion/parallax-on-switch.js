import { MobScroll } from '@mobMotion';

const myTarget = document.querySelector('myTarget');

/**
 * onSwitch: what happens when the value crosses the neutral point ( 0 ).
 * 'in-stop' | 'in-back' | 'out-stop' | 'out-back'.
 */
const myParallax = MobScroll.createParallax({
    item: myTarget,
    propierties: 'x',
    range: 6,
    align: 'center',

    /**
     * Once the neutral point is reached the animation is stopped.
     */
    onSwitch: 'in-stop',

    /**
     * Once the neutral point is reached the animation come back.
     * onSwitch: 'in-back',
     */
});

myParallax.init();
