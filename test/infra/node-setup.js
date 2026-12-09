/**
 * Setup per i test in Node (zero dipendenze). Caricato con `--import` prima di qualunque modulo della libreria.
 *
 * 1. Resolve hook: risolve gli alias di tsconfig (@mobCore, @mobJs, ...) e gli import relativi senza estensione
 *    (`./store-map` → `./store-map.js`, `../utils` → `../utils/index.js`), che Node ESM non accetta nativamente.
 * 2. Shim minimi dei tipi DOM usati come valori a runtime dallo store (`store-type.js`, switch su Element/HTMLElement/
 *    NodeList). Sono classi vuote: nessun valore reale le istanzia, servono solo a non far esplodere il `case`.
 *
 * Vedi src/js/todo/test-concept/STRUTTURA.md §3 e MOB-CORE.md §2.
 */
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = fileURLToPath(new URL('../../src/js/mob/', import.meta.url));

/** Stessi alias di tsconfig.json → compilerOptions.paths (solo quelli che puntano a codice). */
const ALIASES = {
    '@mobCore': path.join(ROOT, 'mob-core'),
    '@mobCoreUtils': path.join(ROOT, 'mob-core/utils'),
    '@mobJs': path.join(ROOT, 'mob-js'),
    '@mobMotion': path.join(ROOT, 'mob-motion'),
    '@mobMotionPlugin': path.join(ROOT, 'mob-motion/plugin'),
};

/** @param {string} p */
const tryFile = (p) => {
    for (const candidate of [p, `${p}.js`, path.join(p, 'index.js')]) {
        if (existsSync(candidate) && statSync(candidate).isFile())
            return candidate;
    }
    return null;
};

registerHooks({
    resolve(specifier, context, next) {
        const alias = ALIASES[specifier];
        if (alias) {
            const file = tryFile(alias);
            if (file)
                return { url: pathToFileURL(file).href, shortCircuit: true };
        }

        if (
            specifier.startsWith('.') &&
            context.parentURL?.startsWith('file:')
        ) {
            const base = path.resolve(
                path.dirname(fileURLToPath(context.parentURL)),
                specifier
            );
            const file = tryFile(base);
            if (file)
                return { url: pathToFileURL(file).href, shortCircuit: true };
        }

        return next(specifier, context);
    },
});

globalThis.Element ??= class Element {};
globalThis.HTMLElement ??= class HTMLElement extends globalThis.Element {};
globalThis.NodeList ??= class NodeList {};
/** `isElement` (`store-type.js`) usa `instanceof Document`: serve anche a `MobTween.createStaggers`. */
globalThis.Document ??= class Document {};
