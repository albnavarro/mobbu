import {
    withLayerProps,
    withRootProps,
} from '@commonComponent/move-3d-gpu/utils';

/**
 * Bend (`DEFORM.md`, README §11) applicato a tutte le varianti della pagina, senza cambiarne la label.
 *
 * Il valore animato è `angle + range × delta / factor`, entro `±max`. In questa pagina `factor: 20`, `xLimit: 10`,
 * `yLimit: 20`: all'orbit massimo `delta / factor` vale ~1.1, quindi `range` aggiunge ~1.1 × `range` gradi. La mesh viene tagliata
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
    angle: 5,

    /**
     * Gradi aggiunti con l'orbit.
     */
    range: 60,

    /**
     * `horizontal` (etichetta di una lattina), `vertical`, oppure gradi.
     */
    direction: 'horizontal',

    /**
     * Linea che resta ferma: `center`, `left`, ... oppure `{ x: 0..1, y: 0..1 }`.
     */
    origin: 'center',
    max: 120,
};

/**
 * Props per layer aggiunte a ogni variante: `letter_d` meno profonda (2000 px nello schema base), con il bend il solido
 * non si rovescia dietro l'asse del cilindro.
 *
 * @type {Record<string, import('@commonComponent/move-3d-gpu/type').Move3DGPUNodeProps>}
 */
const propsByLayer = {
    letter_d: { extrude: 200 },
};

/**
 * Variante con il bend sul root e gli override per layer, label invariata.
 *
 * @param {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant} variant
 * @returns {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const rdp_gpu_with_bend = (variant) => ({
    ...variant,
    shape: withRootProps({
        shape: withLayerProps({ shape: variant.shape, propsByLayer }),
        props: { bend },
    }),
});
