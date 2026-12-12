/**
 * Reporter di `node:test` (`--test-reporter=./test/infra/node-reporter.js`): stesso formato del runner browser
 * (`report.js`), con un titolo per macro-blocco e il nome di ogni file.
 *
 * Con l'isolamento per processo il runner consegna gli eventi di un file alla volta, in ordine di path, e chiude ogni
 * file con un `test:summary` che ha `data.file`. Gli eventi dei test si accumulano e si stampano a quel punto: il
 * `file` dei singoli test può essere il `*.shared.js` dove sono definiti, il `test:summary` porta il file eseguito.
 * L'ultimo `test:summary`, senza `file`, ha i totali.
 */
import { inspect } from 'node:util';
import {
    blockTitle,
    formatBlock,
    formatEnv,
    formatFile,
    formatNote,
    formatSummary,
    formatTest,
    relative,
    saveSummary,
} from './report.js';

/** @param {any} error */
const formatError = (error) => {
    // Errori dal processo figlio: ERR_TEST_FAILURE con l'errore vero in `cause`.
    const real = error?.code === 'ERR_TEST_FAILURE' ? error.cause : error;
    return inspect(real, { colors: false, depth: 4 });
};

/**
 * @param {AsyncIterable<{ type: string; data: any }>} source
 */
export default async function* nodeReporter(source) {
    /** @type {string[]} */
    let pending = [];
    /**
     * Test falliti del file in corso: il file vero arriva con il suo `test:summary`.
     *
     * @type {string[]}
     */
    let pendingFailures = [];
    /** @type {{ file: string; name: string }[]} */
    const failures = [];
    let currentBlock = '';
    let files = 0;
    const startedAt = Date.now();

    yield formatEnv('Node');

    for await (const { type, data } of source) {
        switch (type) {
            case 'test:pass':
            case 'test:fail': {
                // Le suite (describe) non hanno una riga propria: bastano i test.
                if (data.details?.type === 'suite') break;
                const todo =
                    data.todo === undefined || data.todo === false
                        ? undefined
                        : String(data.todo === true ? 'todo' : data.todo);
                if (type === 'test:fail' && !todo)
                    pendingFailures.push(data.name);
                pending.push(
                    formatTest({
                        name: data.name,
                        ok: type === 'test:pass',
                        todo,
                        duration: data.details?.duration_ms,
                        error:
                            type === 'test:fail'
                                ? formatError(data.details?.error)
                                : undefined,
                        nesting: data.nesting,
                    })
                );
                break;
            }

            case 'test:stdout':
            case 'test:stderr': {
                pending.push(formatNote(data.message));
                break;
            }

            case 'test:diagnostic': {
                // I diagnostici di livello 0 sono i totali del runner: già nel sommario.
                if (data.nesting > 0 || data.file) {
                    pending.push(formatNote(data.message));
                }
                break;
            }

            case 'test:summary': {
                if (data.file) {
                    files++;
                    const block = blockTitle(data.file);
                    if (block !== currentBlock) {
                        currentBlock = block;
                        yield formatBlock(block);
                    }
                    yield formatFile(data.file) + pending.join('');
                    pending = [];
                    failures.push(
                        ...pendingFailures.map((name) => ({
                            file: relative(data.file),
                            name,
                        }))
                    );
                    pendingFailures = [];
                    break;
                }

                const { passed, failed, todo, cancelled } = data.counts;
                const summary = {
                    env: 'Node',
                    files,
                    pass: passed,
                    fail: failed + cancelled,
                    todo,
                    duration: Date.now() - startedAt,
                };
                saveSummary({ ...summary, failures });
                yield formatSummary(summary);
                break;
            }

            default:
                break;
        }
    }
}
