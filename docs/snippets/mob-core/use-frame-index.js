import { MobCore } from '@mobCore';

// Execute callback after 5 frame.
MobCore.useFrameIndex(({ fps, time, delta }) => {
    // code ...
}, 5);
