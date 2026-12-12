/**
 * Formato comune dell'output dei test, usato dal reporter di `node:test` (`node-reporter.js`) e dal runner browser
 * (`browser-runner.js`): stesso aspetto per righe, titoli dei blocchi e sommario.
 *
 * Gira in NODE. Colori con `util.styleText`, che li disattiva da solo se l'output non è un terminale o con
 * `NO_COLOR`.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { styleText } from 'node:util';

export const REPO = path.resolve(import.meta.dirname, '../..');

/**
 * Titoli dei macro-blocchi, per cartella (relativa a `test/`). La prima voce che fa da prefisso al file vince.
 *
 * @type {[string, string][]}
 */
const BLOCKS = [
    ['node/mob-core/store/', 'MobCore · store'],
    ['node/mob-core/utils/', 'MobCore · utility'],
    ['node/mob-core/raf/', 'MobCore · loop e raf-utils (clock finto)'],
    ['node/mob-motion/pure/', 'MobMotion · calcolo puro'],
    ['node/mob-motion/clock/', 'MobMotion · animazioni (clock finto)'],
    ['browser/mob-core/', 'MobCore · nel browser'],
    ['browser/mob-js/', 'MobJs · componenti nel browser'],
    ['browser/mob-motion/plugin/', 'MobMotion · plugin nel browser'],
    ['browser/mob-motion/', 'MobMotion · DOM nel browser'],
];

/**
 * @param {string} file - Path assoluto o relativo alla radice del repo.
 * @returns {string}
 */
export const relative = (file) =>
    path.relative(REPO, path.resolve(REPO, file)).split(path.sep).join('/');

/**
 * Ordine dei file: per cartella, poi per nome. I file di una cartella vengono prima di quelli delle sottocartelle, così
 * un blocco del report non si spezza (es. `browser/mob-motion/` e `browser/mob-motion/plugin/`).
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export const byFolder = (a, b) =>
    path.dirname(a).localeCompare(path.dirname(b)) || a.localeCompare(b);

/**
 * Titolo del blocco di un file; per cartelle non mappate, la cartella stessa.
 *
 * @param {string} file
 * @returns {string}
 */
export const blockTitle = (file) => {
    const fromTest = relative(file).replace(/^test\//, '');
    return (
        BLOCKS.find(([prefix]) => fromTest.startsWith(prefix))?.[1] ??
        path.posix.dirname(fromTest)
    );
};

/**
 * Intestazione dell'ambiente (Node, Browser).
 *
 * @param {string} title
 * @returns {string}
 */
export const formatEnv = (title) =>
    `\n${styleText(['bold', 'inverse'], ` ${title} `)}\n`;

/**
 * @param {string} title
 * @returns {string}
 */
export const formatBlock = (title) =>
    `\n${styleText(['bold', 'cyan'], `▶ ${title}`)}\n`;

/**
 * @param {string} file
 * @returns {string}
 */
export const formatFile = (file) =>
    `  ${styleText('dim', path.posix.basename(relative(file)))}\n`;

/**
 * @param {object} params
 * @param {string} params.name
 * @param {boolean} params.ok
 * @param {string} [params.todo] - Motivo del todo (un todo fallito non fa fallire).
 * @param {number} [params.duration] - Millisecondi.
 * @param {string} [params.error] - Testo dell'errore (stack), mostrato per i fallimenti.
 * @param {number} [params.nesting] - Livello di annidamento (sottotest).
 * @returns {string}
 */
export const formatTest = ({
    name,
    ok,
    todo,
    duration,
    error,
    nesting = 0,
}) => {
    const indent = '    ' + '  '.repeat(nesting);
    const time =
        duration === undefined
            ? ''
            : styleText('dim', ` (${duration.toFixed(1)}ms)`);

    if (todo) {
        const mark = ok ? styleText('green', '✔') : styleText('yellow', '﹣');
        const reason = styleText('yellow', `# ${todo}`);
        const firstLine = ok
            ? ''
            : `\n${indent}    ${styleText('dim', error?.split('\n')[0] ?? '')}`;
        return `${indent}${mark} ${name}${time} ${reason}${firstLine}\n`;
    }

    if (ok) return `${indent}${styleText('green', '✔')} ${name}${time}\n`;

    const details = (error ?? '').trimEnd().replaceAll('\n', `\n${indent}    `);
    return `${indent}${styleText('red', '✖')} ${styleText('red', name)}${time}\n${indent}    ${details}\n`;
};

/**
 * Riga libera dentro un file (output della pagina, errori fuori dai test).
 *
 * @param {string} text
 * @returns {string}
 */
export const formatNote = (text) =>
    `    ${text.trimEnd().replaceAll('\n', '\n    ')}\n`;

/**
 * @param {object} params
 * @param {string} params.env
 * @param {number} params.files
 * @param {number} params.pass
 * @param {number} params.fail
 * @param {number} params.todo
 * @param {number} params.duration - Millisecondi.
 * @returns {string}
 */
export const formatSummary = ({ env, files, pass, fail, todo, duration }) => {
    const parts = [
        `${files} file`,
        `${pass + fail + todo} test`,
        styleText('green', `${pass} pass`),
        fail > 0 ? styleText('red', `${fail} fail`) : `${fail} fail`,
        todo > 0 ? styleText('yellow', `${todo} todo`) : `${todo} todo`,
        `${(duration / 1000).toFixed(1)}s`,
    ];
    return `\n${styleText('bold', `ℹ ${env}`)} · ${parts.join(' · ')}\n`;
};

/**
 * Sommario di un ambiente salvato per il riassunto cumulativo di `run.js`.
 *
 * @typedef {object} EnvSummary
 * @property {string} env
 * @property {number} files
 * @property {number} pass
 * @property {number} fail
 * @property {number} todo
 * @property {number} duration - Millisecondi.
 * @property {{ file: string; name: string }[]} failures - Test falliti (file relativo alla radice del repo).
 */

/**
 * Variabile d'ambiente con la cartella dei sommari: la imposta `run.js` per i runner che lancia. Senza (runner lanciato
 * da solo, es. `npm run test:node`) non si scrive nulla.
 */
export const SUMMARY_DIR_ENV = 'MOB_TEST_SUMMARY_DIR';

/**
 * Salva il sommario di un ambiente per `run.js`. Scrittura sincrona: il reporter di node:test e il runner browser
 * stanno per terminare.
 *
 * @param {EnvSummary} summary
 * @returns {void}
 */
export const saveSummary = (summary) => {
    const dir = process.env[SUMMARY_DIR_ENV];
    if (!dir) return;
    writeFileSync(
        path.join(dir, `${summary.env.toLowerCase()}.json`),
        JSON.stringify(summary)
    );
};

/**
 * Riassunto cumulativo di Node e Browser, in fondo all'output di `run.js`: una riga per ambiente, il totale e l'elenco
 * dei test falliti (così non si perdono sopra un output browser lungo).
 *
 * @param {object} params
 * @param {EnvSummary[]} params.summaries
 * @param {string[]} params.missing - Ambienti lanciati senza sommario (runner terminato prima della fine).
 * @returns {string}
 */
export const formatTotal = ({ summaries, missing }) => {
    const total = summaries.reduce(
        (acc, { files, pass, fail, todo, duration }) => ({
            files: acc.files + files,
            pass: acc.pass + pass,
            fail: acc.fail + fail,
            todo: acc.todo + todo,
            duration: acc.duration + duration,
        }),
        { files: 0, pass: 0, fail: 0, todo: 0, duration: 0 }
    );

    const lines = [
        ...summaries.map((summary) => formatSummary(summary).trim()),
        ...missing.map((env) =>
            styleText(
                'red',
                `✖ ${env} · nessun sommario: il runner si è interrotto prima della fine (vedi output sopra)`
            )
        ),
        formatSummary({ env: 'Totale', ...total }).trim(),
    ];

    const failures = summaries.flatMap(({ env, failures }) =>
        failures.map(
            ({ file, name }) =>
                `  ${styleText('red', '✖')} ${styleText('dim', `${env} · ${file}`)} › ${name}`
        )
    );

    const ok = total.fail === 0 && missing.length === 0;
    const status = ok
        ? styleText(['bold', 'green'], '✔ tutti i test passano')
        : styleText(['bold', 'red'], '✖ ci sono fallimenti');

    return [
        '',
        formatEnv('Riassunto Node + Browser').trim(),
        '',
        ...lines,
        ...(failures.length > 0 ? ['', 'Falliti:', ...failures] : []),
        '',
        status,
        '',
    ].join('\n');
};
