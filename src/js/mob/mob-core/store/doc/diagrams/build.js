/**
 * Rigenera i diagrammi SVG di `src/js/mob/mob-core/store/doc/`.
 *
 * Uso: `node src/js/mob/mob-core/store/doc/diagrams/build.js`
 *
 * Script Node senza dipendenze, mai importato dalla libreria. Vedi README.md.
 */

import { writeFileSync } from 'node:fs';
import { buildAggiornamento } from './aggiornamento.js';
import { buildPanoramica } from './panoramica.js';
import { buildScrittura } from './scrittura.js';

/**
 * @type {[string, () => string][]}
 */
const DIAGRAMS = [
    ['architettura-panoramica.svg', buildPanoramica],
    ['architettura-scrittura.svg', buildScrittura],
    ['architettura-aggiornamento.svg', buildAggiornamento],
];

for (const [file, build] of DIAGRAMS) {
    const url = new URL(`../${file}`, import.meta.url);
    writeFileSync(url, build());
    console.log(`scritto ${url.pathname}`);
}
