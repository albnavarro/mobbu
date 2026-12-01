import { withBevel } from '@commonComponent/move-3d-gpu/utils';
import { mob_01_gpu_schema } from './data';
import { mob_01_gpu_wireframe_schema } from './data-wireframe';

/**
 * Varianti "Bevel": tutti i valori del bevel in un posto solo. Albero, profondità e materiali arrivano da `./data.js`,
 * il wireframe da `./data-wireframe.js`.
 *
 * Doc completa: `src/js/component/common/move-3d-gpu/README.md` §9 (bevel).
 */

/**
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUBevel}
 */
const bevel = {
    /**
     * Facce del profilo (quarto di cerchio): 1 = taglio a 45°, 3 = 15° / 45° / 75°. 0 = niente bevel.
     */
    segments: 3,

    /**
     * Px con il disegno a `maxWidth` (scala con il disegno): raggio massimo, si riduce da solo dove la forma è più
     * sottile.
     */
    radius: 6,

    /**
     * `all` | `front` | `back`.
     */
    side: 'all',

    /**
     * `flat`: facce nette. `smooth`: luce sfumata da parete a cap.
     */
    shading: 'flat',

    /**
     * Correzioni del bevel (`gpu/bevel-corrections/`): `true` / `false` tutte accese / spente, oppure per nome (le altre al
     * default).
     * `cleanup: true` unisce i micro-segmenti del contorno prima del bevel (micro-smussi, nodi doppi): cambia il contorno
     * di una frazione del raggio, solo lì. `remeasure`, `cut`, `flatSides` sono accese di default.
     */
    corrections: { cleanup: false },
};

/**
 * Override per layer, es. `{ letter_x: { segments: 0 } }` per togliere il bevel a un layer.
 *
 * @type {Record<string, import('@commonComponent/move-3d-gpu/type').Move3DGPUBevel>}
 */
const byLayer = {};

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_bevel_variant = {
    label: 'Colored + Bevel',
    shape: withBevel({ shape: mob_01_gpu_schema, bevel, byLayer }),
};

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_bevel_wireframe_variant = {
    label: 'Wireframe + Bevel',
    shape: withBevel({ shape: mob_01_gpu_wireframe_schema, bevel, byLayer }),
};
