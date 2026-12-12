/**
 * Launcher dei test per libreria: esegue i test Node e/o browser di MobCore, MobMotion, MobJs.
 *
 * Uso: node test/infra/run.js [core|motion|js ...]   (nessun argomento = tutte le librerie)
 *
 * Per ogni ambiente cerca i file `test/<ambiente>/<libreria>/**\/*.test.js`; se ce ne sono lancia il runner
 * (`node --test` con `node-reporter.js`, poi `browser-runner.js`), altrimenti lo salta. Entrambi gli ambienti girano
 * anche se il primo fallisce; exit code 1 se uno dei due fallisce.
 *
 * In fondo stampa un riassunto cumulativo (Node + Browser + totale, elenco dei falliti): ogni runner salva il proprio
 * sommario in una cartella temporanea passata con `MOB_TEST_SUMMARY_DIR` (`saveSummary` in `report.js`).
 */
import { spawnSync } from 'node:child_process';
import { glob, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO, SUMMARY_DIR_ENV, byFolder, formatTotal } from './report.js';

/** @type {Record<string, string>} */
const LIBRARIES = {
    core: 'mob-core',
    motion: 'mob-motion',
    js: 'mob-js',
};

const args = process.argv.slice(2);
const unknown = args.filter((arg) => !(arg in LIBRARIES));
if (unknown.length > 0) {
    console.error(
        `✖ libreria sconosciuta: ${unknown.join(' ')} (valori: ${Object.keys(LIBRARIES).join(', ')})`
    );
    process.exit(1);
}

const libraries = (args.length > 0 ? args : Object.keys(LIBRARIES)).map(
    (arg) => LIBRARIES[arg]
);

/**
 * @param {'node' | 'browser'} env
 * @returns {Promise<string[]>}
 */
const findFiles = async (env) => {
    /** @type {string[]} */
    const files = [];
    for (const library of libraries) {
        for await (const file of glob(`test/${env}/${library}/**/*.test.js`, {
            cwd: REPO,
        }))
            files.push(file);
    }
    return files.toSorted(byFolder);
};

/**
 * @param {string[]} command
 * @returns {number}
 */
const run = (command) =>
    spawnSync(process.execPath, command, {
        cwd: REPO,
        stdio: 'inherit',
        env: { ...process.env, [SUMMARY_DIR_ENV]: summaryDir },
    }).status ?? 1;

const nodeFiles = await findFiles('node');
const browserFiles = await findFiles('browser');

if (nodeFiles.length === 0 && browserFiles.length === 0) {
    console.error(`✖ nessun file di test per: ${libraries.join(', ')}`);
    process.exit(1);
}

const summaryDir = await mkdtemp(path.join(tmpdir(), 'mob-test-summary-'));

let failed = false;

if (nodeFiles.length > 0) {
    const status = run([
        '--import',
        './test/infra/node-setup.js',
        '--test',
        '--test-reporter=./test/infra/node-reporter.js',
        ...nodeFiles,
    ]);
    failed ||= status !== 0;
}

if (browserFiles.length > 0) {
    const status = run(['test/infra/browser-runner.js', ...browserFiles]);
    failed ||= status !== 0;
}

/**
 * Sommari salvati dai runner lanciati; un runner senza sommario si è interrotto prima della fine.
 *
 * @param {string} env
 */
const readSummary = (env) =>
    readFile(path.join(summaryDir, `${env.toLowerCase()}.json`), 'utf8').then(
        (text) =>
            /** @type {import('./report.js').EnvSummary} */ (JSON.parse(text)),
        () => undefined
    );

const launched = [
    nodeFiles.length > 0 && 'Node',
    browserFiles.length > 0 && 'Browser',
].filter((env) => typeof env === 'string');
const results = await Promise.all(
    launched.map(async (env) => ({ env, summary: await readSummary(env) }))
);
await rm(summaryDir, { recursive: true, force: true });

const summaries = results.flatMap(({ summary }) => (summary ? [summary] : []));
const missing = results.filter(({ summary }) => !summary).map(({ env }) => env);
process.stdout.write(formatTotal({ summaries, missing }));

process.exitCode = failed || missing.length > 0 ? 1 : 0;
