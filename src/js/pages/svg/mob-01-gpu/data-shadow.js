import { withLayerProps } from '@commonComponent/move-3d-gpu/utils';
import { mob_01_gpu_schema } from './data';

/**
 * Variante "Colored + Shadow": tutti i valori che cambiano l'aspetto delle ombre, in un posto solo. Albero, profondità
 * e materiali arrivano da `./data.js`.
 *
 * Valgono solo per questa variante: le altre usano la luce di default.
 *
 * Valori di partenza: gli stessi di `../rdp-gpu/data-shadow.js`.
 *
 * Doc completa: `src/js/component/common/move-3d-gpu/docs/README.md` §3 (luce) e §8 (ombre).
 */

/**
 * Luce: illumina tutte le facce, non solo le ombre.
 *
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariantLight}
 */
const light = {
    /**
     * Direzione verso la luce, spazio CSS: x destra, y GIÙ, z verso chi guarda (deve essere > 0). Non serve
     * normalizzarla.
     *
     * - L'ombra cade dal lato opposto: x negativo ⇒ ombra a destra, y negativo ⇒ ombra in basso.
     * - Z basso rispetto a x / y ⇒ luce radente, ombre lunghe e pareti più contrastate. Es. `[-1, -1, 0.6]`.
     * - Z alto ⇒ luce frontale, ombre corte (quasi nascoste dietro chi le proietta). Es. `[-0.2, -0.3, 1]`.
     *
     * Default `[-0.4, -0.6, 1]`.
     */
    lightDirection: [-0.4, -0.1, 0.5],

    /**
     * 0..1, luce di base presente anche in ombra. Più basso ⇒ ombre più scure (e pareti in controluce più scure).
     * Con `strength: 1` una faccia frontale in ombra vale circa `ambient` rispetto alla stessa faccia illuminata.
     *
     * Default 0.45.
     */
    ambient: 0.45,

    /**
     * >= 0, peso dei riflessi d'ambiente (plastica, metallo, vetro). Non viene oscurato dalle ombre: alto ⇒ le parti
     * in ombra dei materiali lucidi restano chiare.
     *
     * Default 1.
     */
    environmentIntensity: 1,
};

/**
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUShadow}
 */
const shadow = {
    enabled: true,

    /**
     * 0..1, quanta luce diretta toglie l'ombra. 1 ⇒ in ombra resta solo `ambient`. Default 0.6.
     */
    strength: 0.3,

    /**
     * Raggio del bordo sfumato in px CSS. 0 ⇒ bordo netto, 6-10 ⇒ ombra molto morbida. Default 2.
     */
    softness: 0,

    /**
     * Px CSS: sotto questa distanza (lungo la luce) un solido non fa ombra su quello dietro. Alzalo se compaiono
     * puntini scuri sulle superfici, abbassalo se un'ombra si stacca da chi la proietta. Default 1.
     */
    bias: 1,

    /**
     * Risoluzione della mappa (256..4096). Più alta ⇒ bordi più definiti, più memoria. Default 2048.
     */
    mapSize: 2048,

    /**
     * Px CSS, senza limite di default. I blocchi molto profondi (extrude 1000 / 2000) allargano l'area che la mappa
     * deve coprire: con un limite (es. 300) la mappa copre solo i primi px di profondità di ogni solido e i bordi
     * delle ombre diventano circa 1.5-2 volte più definiti. In cambio, sulle pareti oltre il limite l'ombra sparisce
     * con un taglio netto (si nota solo nelle rotazioni forti, in fondo ai blocchi profondi).
     */
    // fitDepth: 300,
};

/**
 * Props per layer solo in questa variante (`castShadow`, `receiveShadow`, ma anche `material`, ...). Layer: U0_block,
 * U1_block, O_block, O_b_block, M1_block, M1_b_block, M4_block, M4_b_block, Mstone_1_block, M2_block, sign, M3_block,
 * M3_b_block, B1_b_block, B2_block, B1_block, Bstone_1_block, B3_block, B4_block, B5_block.
 *
 * I blocchi di vetro (O_block, M2_block, B1_block, B3_block) ricevono ombra ma non la proiettano: `castShadow: true`
 * li fa proiettare un'ombra piena, `material: 'plastic'` li rende opachi (e quindi proiettano).
 *
 * @type {Record<string, import('@commonComponent/move-3d-gpu/type').Move3DGPUNodeProps>}
 */
const propsByLayer = {
    // O_block: { castShadow: true },
    // U0_block: { receiveShadow: false },
    // M1_block: { material: 'metal' },
    M2_block: { material: { preset: 'glass', roughness: 0.3 } },
};

/**
 * @type {import('@pagesComponent/svg/move-3d-gpu-variants/type').Move3DGpuVariant}
 */
export const mob_01_gpu_shadow_variant = {
    label: 'Color/Shadow',
    shape: withLayerProps({ shape: mob_01_gpu_schema, propsByLayer }),
    shadow,
    light,
};
