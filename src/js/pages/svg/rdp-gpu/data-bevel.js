import { withBevel, withPrepare } from '@commonComponent/move-3d-gpu/utils';
import { rdp_gpu_schema } from './data';
import { rdp_gpu_wireframe_schema } from './data-wireframe';
import { rdp_gpu_mixed_schema } from './data-mixed';

/**
 * Varianti "Bevel": tutti i valori del bevel in un posto solo. Albero, profondità e materiali arrivano da `./data.js`,
 * il wireframe da `./data-wireframe.js` e `./data-mixed.js`.
 *
 * Doc completa: `src/js/component/common/move-3d-gpu/README.md` §9 (bevel), §10 (preparazione dei path).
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
    corrections: { cleanup: true },
};

/**
 * Override per layer, es. `{ letter_x: { segments: 0 } }` per togliere il bevel a un layer.
 *
 * @type {Record<string, import('@commonComponent/move-3d-gpu/type').Move3DGPUBevel>}
 */
const byLayer = {};

/**
 * Preparazione del contorno (`PREPARE.md`), indipendente dal bevel: spenta (0), il disegno resta quello dell'SVG.
 * Px con il disegno a `maxWidth`, come `radius`.
 *
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPULayerPrepare}
 */
const prepare = {
    /**
     * Chiusura: angoli concavi arrotondati con raggio `close`, fessure e buchi più stretti di `2 × close` riempiti. Gli
     * archi non diventano attacchi del bevel. Es. `close: 6` con `radius: 6`: raccordo e bevel della stessa misura.
     */
    close: 0,

    /**
     * Apertura: angoli convessi arrotondati, parti e ponti più sottili di `2 × open` tolti (una forma può spezzarsi o
     * sparire). Cambia il disegno: meglio sceglierla layer per layer in `prepareByLayer`.
     */
    open: 0,
};

/**
 * Override per layer, es. `{ letter_r_fill: { close: 6 }, letter_p: { open: 3 } }`.
 *
 * @type {Record<string, import('@commonComponent/move-3d-gpu/type').Move3DGPULayerPrepare>}
 */
const prepareByLayer = {};

/**
 * Bevel e preparazione su uno schema.
 *
 * @param {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]} shape
 * @returns {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
const withBevelAndPrepare = (shape) =>
    withPrepare({
        shape: withBevel({ shape, bevel, byLayer }),
        prepare,
        byLayer: prepareByLayer,
    });

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const rdp_gpu_bevel_variant = {
    label: 'Color/Bevel/Correction',
    shape: withBevelAndPrepare(rdp_gpu_schema),
};

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const rdp_gpu_bevel_wireframe_variant = {
    label: 'Wire/Bevel/Correction',
    shape: withBevelAndPrepare(rdp_gpu_wireframe_schema),
};

/**
 * Test della preparazione: wireframe + bevel con `prepare` attivo e tutte le correzioni del bevel spente, da confrontare
 * con "Wire/Bevel/Correction" (senza `prepare`, con le correzioni). Gli archi della chiusura sostituiscono gli attacchi.
 * `prepare.close` in px a `maxWidth`, come `radius`: stessa misura per raccordo e bevel.
 *
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const rdp_gpu_bevel_wireframe_prepare_variant = {
    label: 'Wire/Bevel/Prepare',
    shape: withPrepare({
        shape: withBevel({
            shape: rdp_gpu_wireframe_schema,
            bevel: { ...bevel, corrections: false },
            byLayer,
        }),
        prepare: { close: 6, open: 0 },
    }),
};

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const rdp_gpu_bevel_mixed_variant = {
    label: 'Color/Bevel/Wire/Correction',
    shape: withBevelAndPrepare(rdp_gpu_mixed_schema),
};

/**
 * Come "Color/Bevel/Wire/Correction", ma con `prepare` attivo e le correzioni del bevel spente.
 *
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const rdp_gpu_bevel_mixed_prepare_variant = {
    label: 'Color/Bevel/Wire/Prepare',
    shape: withPrepare({
        shape: withBevel({
            shape: rdp_gpu_mixed_schema,
            bevel: { ...bevel, corrections: false },
            byLayer,
        }),
        prepare: { close: 6, open: 0 },
    }),
};
