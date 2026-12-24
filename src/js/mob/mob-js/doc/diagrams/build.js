/**
 * Rigenera i diagrammi SVG di `src/js/mob/mob-js/doc/`.
 *
 * Uso: `node src/js/mob/mob-js/doc/diagrams/build.js`
 *
 * Script Node senza dipendenze, mai importato dalla libreria. Vedi README.md.
 */

import { writeFileSync } from 'node:fs';
import { buildAggiornamento } from './aggiornamento.js';
import { buildBind } from './bind.js';
import { buildPanoramica } from './panoramica.js';

/**
 * @type {[string, () => string][]}
 */
const DIAGRAMS = [
    ['architettura-panoramica.svg', buildPanoramica],
    ['architettura-aggiornamento.svg', buildAggiornamento],
    ['architettura-bind.svg', buildBind],
];

for (const [file, build] of DIAGRAMS) {
    const url = new URL(`../${file}`, import.meta.url);
    writeFileSync(url, build());
    console.log(`scritto ${url.pathname}`);
}
