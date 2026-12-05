import { withLayerProps } from '@commonComponent/move-3d-gpu/utils';
import { rdp_gpu_bevel_wireframe_variant } from './data-bevel';

/**
 * Taper (`TAPER.md`, README §12): la sezione scala lungo la profondità, la faccia frontale resta ferma. Ogni forma scala
 * attorno al centro del proprio box. Statico: cambiare i valori ricostruisce la mesh.
 *
 * Solo su `letter_d`, `letter_r` e `letter_p`, gli unici layer con un'estrusione abbastanza profonda (`letter_d` nella
 * pagina ha `extrude: 200`, da `data-deform.js`). Parte da "Wire/Bevel/Correction": il bevel scala con la sezione. Per
 * provare un'altra forma basta cambiare la chiave scelta in `taper` (in fondo).
 *
 * @type {Record<'linear' | 'sCurve' | 'bulge', import('@commonComponent/move-3d-gpu/type').Move3DGPUTaper>}
 */
const tapers = {
    /**
     * Rastremazione lineare: il retro al 70%, pareti dritte (nessun vertice in più).
     */
    linear: {
        mode: 'taper',

        /**
         * Scala del retro: sotto 1 si stringe, sopra 1 si allarga (0.05..4).
         */
        scale: 0.7,
        curve: 'linear',
    },

    /**
     * Rastremazione a S: la parete esce dritta dalle facce, il cambio è a metà in `center` (0..1 dal fronte al retro).
     * Sotto 0.5 cambia presto (attacco breve, decay lungo), sopra 0.5 tardi.
     */
    sCurve: {
        mode: 'taper',
        scale: 0.6,
        curve: 's',
        center: 0.35,

        /**
         * Fasce lungo la profondità (1..64): più fasce, parete più liscia (e più vertici).
         */
        segments: 8,
    },

    /**
     * Rigonfiamento: fronte e retro restano a scala 1, in `center` la sezione vale `scale` lungo un arco. Sopra 1 una
     * botte (rotondità), sotto 1 una clessidra.
     */
    bulge: {
        mode: 'bulge',
        scale: 0.8,
        center: 0.5,
        segments: 16,
    },
};

/**
 * Configurazione in prova: `linear`, `sCurve` o `bulge`.
 */
const taper = tapers.bulge;

/**
 * Linee di sagoma su ogni layer (`SILHOUETTE.md`, README §7): la sagoma delle pareti curve si sposta ruotando e nessuno
 * spigolo la segue. Aggiunge `silhouette` al wireframe che il layer ha già.
 *
 * @param {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]} shape
 * @returns {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
const withSilhouette = (shape) =>
    shape.map(({ props, children }) => ({
        props: props.wireframe
            ? { ...props, wireframe: { ...props.wireframe, silhouette: true } }
            : props,
        children: withSilhouette(children ?? []),
    }));

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const rdp_gpu_taper_variant = {
    label: 'Wire/Bevel/Taper',
    shape: withLayerProps({
        shape: withSilhouette(rdp_gpu_bevel_wireframe_variant.shape),
        propsByLayer: {
            letter_d: { taper },
            letter_r: { taper },
            letter_p: { taper },
        },
    }),
};
