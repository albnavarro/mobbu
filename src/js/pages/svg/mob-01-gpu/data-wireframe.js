import { byTheme, withWireframe } from '@commonComponent/move-3d-gpu/utils';
import { mob_01_gpu_schema } from './data';

/**
 * `./data.js` with the wireframe on top (`overlay`: colored solids, lines behind them hidden). Only the wireframe
 * values live here: tree, depths and materials come from `./data.js`, except the `glass` blocks that become `plastic`
 * (glass stays in the version without outline).
 */
export const mob_01_gpu_wireframe_schema = withWireframe({
    shape: mob_01_gpu_schema,
    wireframe: {
        mode: 'hidden',
        width: 1,
        // Nero sul tema chiaro, bianco sul tema scuro (`themeStore`, README §7).
        color: byTheme({ light: '#000000', dark: '#ffffff' }),
        cornerAngle: 20,
        // Lines where a layer cuts into another one, e.g. during the rotation (README §7).
        intersections: true,
    },
    byLayer: {
        U0_block: { rings: 2 },
    },
    // propsByLayer: {
    //     O_block: { material: 'plastic' },
    //     M2_block: { material: 'plastic' },
    //     B1_block: { material: 'plastic' },
    //     B3_block: { material: 'plastic' },
    // },
});
