/**
 * Runner browser vanilla: esbuild (già nel progetto) + Chrome headless via CDP con il WebSocket nativo di Node
 * (>= 22). Nessun Puppeteer/Playwright.
 *
 * Uso: node test/infra/browser-runner.js ["test/browser/**\/*.test.js" | file.test.js ...]
 * Chrome: variabile CHROME_PATH, altrimenti Chrome/Chromium di sistema (macOS, Linux sul PATH, Windows): `findChrome`.
 *
 * Flusso (test/docs/MOB-JS.md §2):
 * 1. esbuild impacchetta tutti i file di test in una sola chiamata (alias di tsconfig.json) in una cartella
 *    temporanea.
 * 2. Server http statico su porta casuale: `/<file>.html` (con #root) carica `/<file>.js`.
 * 3. Chrome --headless=new --remote-debugging-port=0 → l'URL ws:// si legge da stderr.
 * 4. Per ogni file, in sequenza: pagina nuova (Target.createTarget + attachToTarget flatten), Runtime.enable, viewport
 *    fissa, Page.navigate, polling di `globalThis.__TEST_RESULTS__`, Target.closeTarget.
 * 5. Un file fallisce se un test fallisce, se non ci sono risultati (timeout o lista vuota) o se la pagina lancia
 *    un errore non gestito.
 *
 * Output nel formato comune (`report.js`): titolo per macro-blocco, file, test, sommario. I `console.error` della
 * pagina sono stampati sotto il file che li ha prodotti.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, glob } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import {
    blockTitle,
    byFolder,
    formatBlock,
    formatEnv,
    formatFile,
    formatNote,
    formatSummary,
    formatTest,
    relative,
    saveSummary,
} from './report.js';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
/**
 * Chrome/Chromium di sistema: CHROME_PATH se impostata, altrimenti il primo dei path noti per piattaforma che esiste
 * (sul PATH per Linux).
 *
 * @returns {string}
 */
const findChrome = () => {
    if (process.env.CHROME_PATH) return process.env.CHROME_PATH;

    /** @type {Record<string, string[]>} */
    const candidates = {
        darwin: [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ],
        linux: [
            'google-chrome',
            'google-chrome-stable',
            'chromium',
            'chromium-browser',
        ].flatMap((name) =>
            (process.env.PATH ?? '')
                .split(path.delimiter)
                .map((dir) => path.join(dir, name))
        ),
        win32: [
            String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,
            String.raw`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
        ],
    };

    const found = (candidates[process.platform] ?? []).find((file) =>
        existsSync(file)
    );

    if (!found) {
        console.error(
            'Chrome/Chromium non trovato. Installarlo o impostare CHROME_PATH, es.:\n  CHROME_PATH=/usr/bin/chromium npm run test:browser'
        );
        process.exit(1);
    }

    return found;
};

const CHROME = findChrome();

/**
 * Modalità stress, opzionale (verifica della robustezza dei test rispetto ai tempi: macchina lenta, Hz diversi,
 * fallimenti a caso). Senza variabili il runner non cambia comportamento.
 *
 * - `MOB_TEST_CPU_THROTTLE=<n>`: CPU della pagina rallentata n volte (`Emulation.setCPUThrottlingRate`), simula una
 *   macchina lenta o una CI carica. Il timeout per file cresce in proporzione.
 * - `MOB_TEST_CHROME_FLAGS="<flag> …"`: flag aggiuntivi per Chrome. Nota: Chrome headless gira a 60Hz fissi (rAF
 *   ogni 16.7ms, misurato) anche con `--disable-frame-rate-limit --disable-gpu-vsync`: la frequenza dello schermo
 *   non si simula, le differenze tra macchine vengono dal carico e da dove cadono gli eventi nel frame.
 * - `MOB_TEST_REPEAT=<n>`: ogni file eseguito n volte (pagina nuova ogni volta) per scovare i fallimenti
 *   intermittenti.
 */
const CPU_THROTTLE = Math.max(
    1,
    Number(process.env.MOB_TEST_CPU_THROTTLE) || 1
);
const EXTRA_FLAGS = (process.env.MOB_TEST_CHROME_FLAGS ?? '')
    .split(/\s+/)
    .filter(Boolean);
const REPEAT = Math.max(
    1,
    Math.floor(Number(process.env.MOB_TEST_REPEAT) || 1)
);
/**
 * Timeout per file. I test DOM durano un numero fisso di frame, non di CPU: scroll-trigger-move ~7s a 60Hz, invariato
 * con CPU ×10. Con 10s un Chrome che non tiene i 60fps (CI senza GPU) andava in timeout senza bug; 30s lasciano margine
 * e intercettano comunque un test bloccato.
 */
const TIMEOUT_MS = 30_000 * CPU_THROTTLE;
const VIEWPORT = {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
};

// ---- file da eseguire ----
const patterns = process.argv.slice(2);
if (patterns.length === 0) patterns.push('test/browser/**/*.test.js');

/** @type {Set<string>} */
const fileSet = new Set();
for (const pattern of patterns) {
    if (existsSync(pattern)) {
        fileSet.add(path.resolve(pattern));
        continue;
    }
    for await (const file of glob(pattern, { cwd: REPO }))
        fileSet.add(path.resolve(REPO, file));
}
const files = [...fileSet].toSorted(byFolder);

if (files.length === 0) {
    console.error(`✖ nessun file di test per: ${patterns.join(' ')}`);
    process.exit(1);
}

// ---- bundle ----
const outDir = await mkdtemp(path.join(tmpdir(), 'mob-test-'));
const outbase = path.join(REPO, 'test');

await esbuild.build({
    entryPoints: files,
    outbase,
    outdir: outDir,
    bundle: true,
    format: 'esm',
    sourcemap: 'inline',
    tsconfig: path.join(REPO, 'tsconfig.json'),
    logLevel: 'error',
});

/** @param {string} file */
const bundleName = (file) =>
    path.relative(outbase, file).split(path.sep).join('/');

// ---- server ----
const server = createServer(async (req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);

    if (url.endsWith('.html')) {
        const script = url.slice(0, -'.html'.length) + '.js';
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(
            `<!doctype html><html><body><div id="root"></div><script type="module" src="${script}"></script></body></html>`
        );
        return;
    }

    const file = path.join(outDir, url);
    if (!file.startsWith(outDir)) {
        res.writeHead(403);
        res.end();
        return;
    }

    try {
        const body = await readFile(file);
        res.writeHead(200, { 'content-type': 'text/javascript' });
        res.end(body);
    } catch {
        res.writeHead(404);
        res.end();
    }
}).listen(0, '127.0.0.1');

await new Promise((resolve) => server.once('listening', resolve));
// @ts-ignore
const origin = `http://127.0.0.1:${server.address().port}`;

// ---- Chrome + CDP ----
const profileDir = await mkdtemp(path.join(tmpdir(), 'mob-chrome-'));
const chrome = spawn(
    CHROME,
    [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        // `globalThis.gc()` nella pagina: GC major forzato per i test delle WeakRef (bind-gc.test.js). Espone solo la
        // funzione, non cambia il comportamento del GC. Un `--js-flags` in MOB_TEST_CHROME_FLAGS lo sostituisce.
        '--js-flags=--expose-gc',
        ...EXTRA_FLAGS,
        'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
);

/** @type {string} */
const wsUrl = await new Promise((resolve, reject) => {
    chrome.once('error', reject);
    chrome.stderr.on('data', (data) => {
        const match = String(data).match(/ws:\/\/\S+/);
        if (match) resolve(match[0]);
    });
});

const ws = new WebSocket(wsUrl);
await new Promise((resolve) =>
    ws.addEventListener('open', resolve, { once: true })
);

let seq = 0;
/** @type {Map<number, (message: any) => void>} */
const pending = new Map();
/** Errori non gestiti per sessione (= pagina). @type {Map<string, string[]>} */
const pageErrors = new Map();
/** `console.error` della pagina per sessione. @type {Map<string, string[]>} */
const pageConsole = new Map();

ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));

    if (message.id && pending.has(message.id)) {
        pending.get(message.id)?.(message);
        pending.delete(message.id);
        return;
    }

    if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        const text = details.exception?.description ?? details.text;
        pageErrors.get(message.sessionId)?.push(text);
    }

    if (
        message.method === 'Runtime.consoleAPICalled' &&
        message.params.type === 'error'
    ) {
        pageConsole
            .get(message.sessionId)
            ?.push(
                message.params.args
                    .map((/** @type {any} */ a) => a.value ?? a.description)
                    .join(' ')
            );
    }
});

/**
 * @param {string} method
 * @param {object} [params]
 * @param {string} [sessionId]
 * @returns {Promise<any>}
 */
const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, (message) =>
            message.error
                ? reject(new Error(`${method}: ${message.error.message}`))
                : resolve(message.result)
        );
        ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

/**
 * @param {string} file
 * @returns {Promise<{ results: { name: string; ok: boolean; error?: string; todo?: string; duration?: number }[] | null; errors: string[]; consoleErrors: string[] }>}
 */
const runFile = async (file) => {
    const { targetId } = await send('Target.createTarget', {
        url: 'about:blank',
    });
    const { sessionId } = await send('Target.attachToTarget', {
        targetId,
        flatten: true,
    });
    /** @type {string[]} */
    const errors = [];
    pageErrors.set(sessionId, errors);
    /** @type {string[]} */
    const consoleErrors = [];
    pageConsole.set(sessionId, consoleErrors);

    await send('Runtime.enable', {}, sessionId);
    await send('Emulation.setDeviceMetricsOverride', VIEWPORT, sessionId);
    if (CPU_THROTTLE > 1)
        await send(
            'Emulation.setCPUThrottlingRate',
            { rate: CPU_THROTTLE },
            sessionId
        );
    await send(
        'Page.navigate',
        { url: `${origin}/${bundleName(file).replace(/\.js$/, '.html')}` },
        sessionId
    );

    /** @type {{ name: string; ok: boolean; error?: string; todo?: string; duration?: number }[] | null} */
    let results = null;
    const deadline = Date.now() + TIMEOUT_MS;

    while (!results && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        const { result } = await send(
            'Runtime.evaluate',
            {
                expression:
                    'JSON.stringify(globalThis.__TEST_RESULTS__ ?? null)',
                returnByValue: true,
            },
            sessionId
        );
        results = JSON.parse(result.value);
    }

    await send('Target.closeTarget', { targetId });
    pageErrors.delete(sessionId);
    pageConsole.delete(sessionId);
    return { results, errors, consoleErrors };
};

// ---- esecuzione ----
let passed = 0;
let failed = 0;
/** @type {{ file: string; name: string }[]} */
const failures = [];

/**
 * Conta un fallimento e lo registra per il riassunto cumulativo di `run.js`.
 *
 * @param {string} file
 * @param {string} name
 */
const fail = (file, name) => {
    failed++;
    failures.push({ file: relative(file), name });
};
let todo = 0;
let currentBlock = '';
const startedAt = Date.now();
const write = (/** @type {string} */ text) => process.stdout.write(text);

const stress = [
    CPU_THROTTLE > 1 && `CPU ×${CPU_THROTTLE}`,
    EXTRA_FLAGS.length > 0 && EXTRA_FLAGS.join(' '),
    REPEAT > 1 && `ripetizioni ×${REPEAT}`,
].filter(Boolean);
write(
    formatEnv(
        `Browser (Chrome headless${stress.length > 0 ? `, stress: ${stress.join(', ')}` : ''})`
    )
);

try {
    for (const file of files.flatMap((file) => Array(REPEAT).fill(file))) {
        const { results, errors, consoleErrors } = await runFile(file);

        const block = blockTitle(file);
        if (block !== currentBlock) {
            currentBlock = block;
            write(formatBlock(block));
        }
        write(formatFile(file));

        for (const r of results ?? []) {
            // Come node:test: un todo non conta né come pass né come fail.
            if (r.todo) todo++;
            else if (r.ok) passed++;
            else fail(file, r.name);
            write(formatTest(r));
        }

        if (!results) {
            fail(file, `timeout (${TIMEOUT_MS}ms)`);
            write(
                formatTest({
                    name: `timeout (${TIMEOUT_MS}ms): done() non chiamato`,
                    ok: false,
                })
            );
        } else if (results.length === 0) {
            fail(file, 'nessun test nel file');
            write(formatTest({ name: 'nessun test nel file', ok: false }));
        }

        // Gli errori già catturati dall'harness (listener `error`) sono tra i risultati: non contarli due volte.
        const reported = (results ?? []).map((r) => r.error ?? '');
        for (const error of errors) {
            if (reported.some((text) => text.includes(error.split('\n')[0])))
                continue;
            fail(file, `errore di pagina: ${error.split('\n')[0]}`);
            write(formatTest({ name: 'errore di pagina', ok: false, error }));
        }

        for (const text of consoleErrors) {
            write(formatNote(`console.error: ${text}`));
        }
    }
} finally {
    ws.close();
    chrome.kill();
    server.close();
    await rm(outDir, { recursive: true, force: true });
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
}

const summary = {
    env: 'Browser',
    files: files.length,
    pass: passed,
    fail: failed,
    todo,
    duration: Date.now() - startedAt,
};
saveSummary({ ...summary, failures });
write(formatSummary(summary));
process.exitCode = failed === 0 ? 0 : 1;
