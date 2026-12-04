import {
    withLayerProps,
    withRootProps,
} from '@commonComponent/move-3d-gpu/utils';

/**
 * Bend (`DEFORM.md`, README §11) applicato a tutte le varianti della pagina, senza cambiarne la label.
 *
 * Il valore animato è `angle + range × delta / factor`, entro `±max`. In questa pagina `factor: 20`, `xLimit: 20`,
 * `yLimit: 20`: all'orbit massimo `delta / factor` vale ~1.4, quindi `range` aggiunge ~1.4 × `range` gradi. La mesh viene tagliata
 * per `max`: tenerlo vicino all'angolo che serve.
 */

/**
 * Bend sul nodo di root: il root e tutti i discendenti si piegano come un unico spazio, i layer spostati in Z restano
 * concentrici.
 *
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUBend}
 */
const bend = {
    /**
     * Gradi di curvatura su tutta la larghezza del disegno: positivo ⇒ i bordi vanno indietro.
     */
    angle: 30,

    /**
     * Gradi aggiunti con l'orbit.
     */
    range: 100,

    /**
     * `both`: sfera (tutti i bordi vanno indietro). Oppure `horizontal`, `vertical`, gradi.
     */
    direction: 'both',

    /**
     * Punto che resta fermo: `center`, `left`, ... oppure `{ x: 0..1, y: 0..1 }`.
     */
    origin: 'center',
    max: 120,
};

/**
 * Props per layer aggiunte a ogni variante: oggi nessuna. `U0_block` è figlio di `U1_block` (`depth: -200`,
 * `extrude: 100`) e resta dentro il raggio della sfera (~970 px a 117°). Un fondale che con l'orbit va oltre l'asse si
 * ribalterebbe: con `bend: false` resta piatto dietro il disegno curvo, con la sua animazione.
 *
 * @type {Record<string, import('@commonComponent/move-3d-gpu/type').Move3DGPUNodeProps>}
 */
const propsByLayer = {
    // U0_block: { bend: false },
};

/**
 * Variante con il bend sul root e gli override per layer, label invariata.
 *
 * @param {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant} variant
 * @returns {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_with_bend = (variant) => ({
    ...variant,
    shape: withRootProps({
        shape: withLayerProps({ shape: variant.shape, propsByLayer }),
        props: { bend },
    }),
});
