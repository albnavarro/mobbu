import { withWireframe } from '@commonComponent/move-3d-gpu/utils';
import { rdp_gpu_schema } from './data';

/**
 * `./data.js` with the wireframe on top (`overlay`: colored solids, lines behind them hidden). Only the wireframe
 * values live here: tree, depths and materials come from `./data.js`.
 */
export const rdp_gpu_wireframe_schema = withWireframe({
    shape: rdp_gpu_schema,
    wireframe: {
        mode: 'hidden',
        width: 1,
        color: '#000000',
        cornerAngle: 20,
        // Lines where a layer cuts into another one, e.g. during the rotation (README §7).
        intersections: true,
    },
    byLayer: {
        letter_d: { rings: 5 },
        letter_r: { rings: 1 },
        letter_p: { rings: 1 },
    },
});
