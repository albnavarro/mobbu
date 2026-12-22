/**
 * Rigenera i diagrammi SVG di `src/js/mob/mob-core/events/raf-utils/doc/`.
 *
 * Uso: `node src/js/mob/mob-core/events/raf-utils/doc/diagrams/build.js`
 *
 * Script Node senza dipendenze, mai importato dalla libreria. Vedi README.md.
 */

import { writeFileSync } from 'node:fs';
import { buildFrame } from './frame.js';
import { buildPanoramica } from './panoramica.js';
import { buildTempo } from './tempo.js';

/**
 * @type {[string, () => string][]}
 */
const DIAGRAMS = [
    ['architettura-panoramica.svg', buildPanoramica],
    ['architettura-frame.svg', buildFrame],
    ['architettura-tempo.svg', buildTempo],
];

for (const [file, build] of DIAGRAMS) {
    const url = new URL(`../${file}`, import.meta.url);
    writeFileSync(url, build());
    console.log(`scritto ${url.pathname}`);
}
