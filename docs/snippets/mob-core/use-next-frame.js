import { MobCore } from '@mobCore';

const loop = () => {
    MobCore.useNextFrame(({ fps, time, delta }) => {
        // code
        loop();
    });
};

MobCore.useFrame(() => loop());
