import { byTheme, withWireframe } from '@commonComponent/move-3d-gpu/utils';
import { mob_01_gpu_schema } from './data';

/**
 * `./data.js` colored solids + wireframe on top (`overlay`: materials kept, lines behind the solids hidden). Only the
 * wireframe values live here: tree, depths and materials come from `./data.js`, except the `glass` blocks that become
 * `plastic` (glass stays in the colored version only).
 */
export const mob_01_gpu_mixed_schema = withWireframe({
    shape: mob_01_gpu_schema,
    wireframe: {
        mode: 'overlay',
        width: 1,
        // Nero sul tema chiaro, bianco sul tema scuro (`themeStore`, README §7).
        color: byTheme({ light: '#000000', dark: '#ffffff' }),
        cornerAngle: 20,
    },
    byLayer: {
        U0_block: { rings: 2 },
    },
    propsByLayer: {
        O_block: { material: 'plastic' },
        M2_block: { material: 'plastic' },
        B1_block: { material: 'plastic' },
        B3_block: { material: 'plastic' },
    },
});
