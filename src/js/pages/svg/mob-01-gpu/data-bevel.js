import { withBevel, withPrepare } from '@commonComponent/move-3d-gpu/utils';
import { mob_01_gpu_schema } from './data';
import { mob_01_gpu_wireframe_schema } from './data-wireframe';
import { mob_01_gpu_mixed_schema } from './data-mixed';

/**
 * Varianti "Bevel": tutti i valori del bevel in un posto solo. Albero, profondità e materiali arrivano da `./data.js`,
 * il wireframe da `./data-wireframe.js` e `./data-mixed.js`.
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
    label: 'Color/Bevel/Correction',
    shape: withBevel({ shape: mob_01_gpu_schema, bevel, byLayer }),
};

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_bevel_wireframe_variant = {
    label: 'Wire/Bevel/Correction',
    shape: withBevel({ shape: mob_01_gpu_wireframe_schema, bevel, byLayer }),
};

/**
 * Test della preparazione: wireframe + bevel con `prepare` attivo e tutte le correzioni del bevel spente, da confrontare
 * con "Wire/Bevel/Correction" (senza `prepare`, con le correzioni). Gli archi della chiusura sostituiscono gli attacchi.
 * `prepare.close` in px a `maxWidth`, come `radius`: stessa misura per raccordo e bevel.
 *
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_bevel_wireframe_prepare_variant = {
    label: 'Wire/Bevel/Prepare',
    shape: withPrepare({
        shape: withBevel({
            shape: mob_01_gpu_wireframe_schema,
            bevel: { ...bevel, corrections: false },
            byLayer,
        }),
        prepare: { close: 6, open: 0 },
    }),
};

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_bevel_mixed_variant = {
    label: 'Color/Bevel/Wire/Correction',
    shape: withBevel({ shape: mob_01_gpu_mixed_schema, bevel, byLayer }),
};

/**
 * Come "Color/Bevel/Wire/Correction", ma con `prepare` attivo e le correzioni del bevel spente.
 *
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_bevel_mixed_prepare_variant = {
    label: 'Color/Bevel/Wire/Prepare',
    shape: withPrepare({
        shape: withBevel({
            shape: mob_01_gpu_mixed_schema,
            bevel: { ...bevel, corrections: false },
            byLayer,
        }),
        prepare: { close: 6, open: 0 },
    }),
};
