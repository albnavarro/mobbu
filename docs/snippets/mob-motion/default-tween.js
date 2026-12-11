import { MobMotionCore } from '@mobMotionCore';

MobMotionCore.setDefault({
    tween: {
        duration: 1000, // Default is 1000, must be greater than or equal to 0.
        ease: 'easeLinear', // Default is easeLinear.
        relative: false, // Default is false.
    },
});
