/**
 * Runner browser vanilla: esbuild (già nel progetto) + Chrome headless via CDP con il WebSocket nativo di Node
 * (>= 22). Nessun Puppeteer/Playwright.
 *
 * Uso: node test/infra/browser-runner.js ["test/browser/**\/*.test.js" | file.test.js ...]
 * Chrome: variabile CHROME_PATH, altrimenti Chrome/Chromium di sistema (macOS, Linux sul PATH, Windows): `findChrome`.
 *
 * Flusso (src/js/todo/test-concept/MOB-JS.md §2):
 * 1. esbuild impacchetta tutti i file di test in una sola chiamata (alias di tsconfig.json) in una cartella
 *    temporanea.
 * 2. Server http statico su porta casuale: `/<file>.html` (con #root) carica `/<file>.js`.
 * 3. Chrome --headless=new --remote-debugging-port=0 → l'URL ws:// si legge da stderr.
 * 4. Per ogni file, in sequenza: pagina nuova (Target.createTarget + attachToTarget flatten), Runtime.enable, viewport
 *    fissa, Page.navigate, polling di `globalThis.__TEST_RESULTS__`, Target.closeTarget.
 * 5. Un file fallisce se un test fallisce, se non ci sono risultati (timeout o lista vuota) o se la pagina lancia
 *    un errore non gestito.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, glob } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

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
const TIMEOUT_MS = 10_000;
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
const files = [...fileSet].toSorted();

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
        console.error(
            '  console.error:',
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
 * @returns {Promise<{ results: { name: string; ok: boolean; error?: string }[] | null; errors: string[] }>}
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

    await send('Runtime.enable', {}, sessionId);
    await send('Emulation.setDeviceMetricsOverride', VIEWPORT, sessionId);
    await send(
        'Page.navigate',
        { url: `${origin}/${bundleName(file).replace(/\.js$/, '.html')}` },
        sessionId
    );

    /** @type {{ name: string; ok: boolean; error?: string }[] | null} */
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
    return { results, errors };
};

// ---- esecuzione ----
let passed = 0;
let failed = 0;
const startedAt = Date.now();

try {
    for (const file of files) {
        console.log(path.relative(REPO, file));
        const { results, errors } = await runFile(file);

        for (const r of results ?? []) {
            if (r.ok) passed++;
            else failed++;
            console.log(
                ` ${r.ok ? '✔' : '✖'} ${r.name}${r.ok ? '' : `\n    ${r.error?.replaceAll('\n', '\n    ')}`}`
            );
        }

        if (!results) {
            failed++;
            console.log(` ✖ timeout (${TIMEOUT_MS}ms): done() non chiamato`);
        } else if (results.length === 0) {
            failed++;
            console.log(' ✖ nessun test nel file');
        }

        // Gli errori già catturati dall'harness (listener `error`) sono tra i risultati: non contarli due volte.
        const reported = (results ?? []).map((r) => r.error ?? '');
        for (const error of errors) {
            if (reported.some((text) => text.includes(error.split('\n')[0])))
                continue;
            failed++;
            console.log(
                ` ✖ errore di pagina\n    ${error.replaceAll('\n', '\n    ')}`
            );
        }
    }
} finally {
    ws.close();
    chrome.kill();
    server.close();
    await rm(outDir, { recursive: true, force: true });
    await rm(profileDir, { recursive: true, force: true }).catch(() => {});
}

console.log(
    `\nℹ file ${files.length} · pass ${passed} · fail ${failed} · ${Date.now() - startedAt}ms`
);
process.exitCode = failed === 0 ? 0 : 1;
