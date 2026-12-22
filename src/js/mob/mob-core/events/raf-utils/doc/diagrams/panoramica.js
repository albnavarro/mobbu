/**
 * `doc/architettura-panoramica.svg`: ingressi, giro del loop (`render` e `nextTickFn`), condizione di arresto, stato,
 * cache. Riferimenti § / I / V a `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    at,
    badge,
    badgeWidth,
    box,
    BRANCH,
    createCanvas,
    header,
    svgDocument,
} from '../../../../../mob-js/doc/diagrams/lib.js';

/**
 * @import { ArrowKind, BadgeKind, BoxContent, Shape } from '../../../../../mob-js/doc/diagrams/lib.js'
 */

const W = 1780;
const COL = {
    A: { x: 30, w: 400 },
    B: { x: 540, w: 460 },
    C: { x: 1120, w: 300 },
    D: { x: 1450, w: 300 },
};
const TOP = 170;

/**
 * Colonna di box impilati.
 *
 * @param {{ x: number; w: number }} column
 * @param {number} top
 * @param {number} gap
 * @param {BoxContent[]} specs
 * @returns {Shape[]}
 */
const stack = ({ x, w }, top, gap, specs) => {
    let y = top;
    return specs.map((spec) => {
        const shape = box({ x, y, w, ...spec });
        y += shape.h + gap;
        return shape;
    });
};

/**
 * @returns {string}
 */
export const buildPanoramica = () => {
    const { add, body } = createCanvas();

    // Titolo e legenda
    add(
        `<text class="title" x="30" y="44">Raf-utils — panoramica dell'architettura</text>`,
        `<text class="sub" x="30" y="66">Un solo loop di requestAnimationFrame per tutta la pagina: chi lo accende, cosa esegue, quando si ferma.</text>`,
        `<text class="sub" x="30" y="84">§ = sezione di raf-utils/doc/ARCHITETTURA.md · I = invariante (§11) · V = comportamento voluto (§14)</text>`
    );
    {
        const lx = 960;
        const ly = 18;
        add(
            `<rect x="${lx}" y="${ly}" width="${W - 30 - lx}" height="78" rx="8" fill="#ffffff" stroke="#cbd5e1"/>`
        );
        /**
         * @type {[number, ArrowKind, string][]}
         */
        const arrows = [
            [lx + 14, 'sync', 'sincrono'],
            [lx + 140, 'async', `${BRANCH} attesa (rAF o setTimeout)`],
            [lx + 400, 'parse', 'accende il loop'],
            [lx + 580, 'call', 'si ferma'],
        ];
        for (const [x, kind, text] of arrows) {
            add(
                arrow(
                    [
                        [x, ly + 22],
                        [x + 34, ly + 22],
                    ],
                    { kind }
                ),
                `<text class="l" x="${x + 42}" y="${ly + 26}">${text}</text>`
            );
        }
        /**
         * @type {[BadgeKind, string][]}
         */
        const kinds = [
            ['transit', 'coda'],
            ['durable', 'stato del loop'],
            ['queue', 'useNextLoop'],
            ['main', 'eventStore'],
            ['event', 'soglia'],
        ];
        let x = lx + 14;
        for (const [kind, text] of kinds) {
            add(badge(x, ly + 46, text, kind));
            x += badgeWidth(text) + 6;
        }
    }

    add(
        header(COL.A.x, 136, '1 · INGRESSI', '§3.1, §5 · mettono in coda'),
        header(
            COL.B.x,
            136,
            '2 · UN GIRO DEL LOOP',
            '§4 · ordine fisso (I2), un giro alla volta (I1)'
        ),
        header(COL.C.x, 136, '3 · STATO', '§2 · stessi colori dei badge'),
        header(COL.D.x, 136, '4 · MISURA E SEGNALI', '§7, §8')
    );

    // Colonna A: ingressi
    const [a1, a2, a3, a4, a5] = stack(COL.A, TOP, 26, [
        {
            kind: 'entry',
            title: '`useFrame(fn)`',
            ref: '§5.1',
            lines: [
                'primo frame disponibile: scrivere nel DOM',
                'accende il loop con `initFrame`',
            ],
            badges: [['callback', 'transit']],
        },
        {
            kind: 'entry',
            title: '`useFrameIndex(fn, n)`',
            ref: '§5.1',
            lines: [
                'chiave = frame corrente + n, arrotondato',
                'accende il loop con un evento dello store',
                'non si annulla e non si congela',
            ],
            badges: [
                ['indexCallbackMap', 'transit'],
                ['requestFrame', 'main'],
            ],
        },
        {
            kind: 'entry',
            title: '`useCache.update({ id, frame })`',
            ref: '§6',
            lines: [
                'un valore futuro per un subscriber',
                'non accende il loop (V2)',
            ],
            badges: [
                ['subscriberMap', 'transit'],
                ['cacheCounter', 'durable'],
            ],
        },
        {
            kind: 'entry',
            title: '`useNextTick(fn)`',
            ref: '§5.3',
            lines: [
                'dopo il frame: leggere e calcolare',
                'non accende il loop (V2)',
            ],
            badges: [['callbacks (next tick)', 'transit']],
        },
        {
            kind: 'entry',
            title: '`useNextFrame(fn)`',
            ref: '§5.1',
            lines: [
                'sempre il frame dopo: per i cicli',
                'non accende il loop (V2)',
            ],
            badges: [['callbacks (next frame)', 'transit']],
        },
    ]);
    add(a1, a2, a3, a4, a5);

    // Colonna B: un giro
    const [b0, b1, b2, b3, b4, b5, b6, b7, b8] = stack(COL.B, TOP, 28, [
        {
            kind: 'phaseA',
            title: '`initFrame`',
            ref: '§3.1 · I1',
            lines: ['chiede un rAF, solo se nessun giro è in corso'],
            badges: [['isFrameRunning', 'durable']],
        },
        {
            kind: 'step',
            title: '`render`: tempo e fps',
            ref: '§7 · §8',
            lines: ['dettaglio in `architettura-tempo.svg`'],
            badges: [
                ['isStopped', 'durable'],
                ['time', 'durable'],
                ['fps', 'durable'],
                ['delta', 'durable'],
            ],
        },
        {
            kind: 'phaseB',
            title: '① funzioni di `useFrame`',
            ref: '§4.1',
            lines: [
                'comprese quelle di `useNextFrame` del giro prima',
                'poi la lista si svuota, qui e non a fine frame',
            ],
            badges: [['callback', 'transit']],
        },
        {
            kind: 'phaseB',
            title: '② `handleFrameIndex.fire(N)`',
            ref: '§9.2',
            badges: [
                ['indexCallbackMap', 'transit'],
                ['firedFrame', 'durable'],
            ],
        },
        {
            kind: 'phaseB',
            title: '③ `handleCache.fire(N)`',
            ref: '§6 · I8',
            lines: ['salta i subscriber congelati'],
            badges: [
                ['subscriberMap', 'transit'],
                ['cacheCounter', 'durable'],
                ['firedFrame', 'durable'],
            ],
        },
        {
            kind: 'step',
            title: 'il frame corrente diventa N + 1',
            ref: '§9.1',
            badges: [
                ['currentFrame', 'durable'],
                ['deferredNextTick', 'main'],
            ],
        },
        {
            kind: 'update',
            title: `${BRANCH} ④ \`nextTickFn\`: funzioni di \`useNextTick\``,
            ref: '§4.2 · §4.3',
            lines: [
                'in un `setTimeout(0)`; nello stesso rAF se',
                '`deferredNextTick` è `false`. Per priorità',
            ],
            badges: [
                ['callbacks (next tick)', 'transit'],
                ['useNextLoop', 'queue'],
            ],
        },
        {
            kind: 'update',
            title: '⑤ `useNextFrame` passa in `callback`',
            ref: '§4.2',
            badges: [
                ['callbacks (next frame)', 'transit'],
                ['callback', 'transit'],
            ],
        },
        {
            kind: 'phaseA',
            title: "c'è altro lavoro?",
            ref: '§3.2 · I4',
            lines: [
                '`callback` non vuota · frame index in attesa',
                'cache in attesa · primi 2 secondi',
            ],
            badges: [
                ['cacheCounter > 0', 'durable'],
                ['firstRunDuration', 'event'],
            ],
        },
    ]);
    const steps = [b0, b1, b2, b3, b4, b5, b6, b7, b8];
    add(...steps);
    for (const [index, step] of steps.slice(1).entries()) {
        const isAsync = step === b1 || step === b6;
        add(
            arrow([at(steps[index], 'bottom'), at(step, 'top')], {
                kind: isAsync ? 'async' : 'sync',
                label: step === b1 ? 'rAF' : step === b6 ? 'useNextLoop' : '',
                offset: [12, 4],
                anchor: 'start',
            })
        );
    }

    // Ingressi → initFrame
    {
        const x = COL.B.x - 40;
        const [, y1] = at(a1, 'right', 0.5);
        const [, y2] = at(a2, 'right', 0.5);
        const ty = b0.y + 24;
        add(
            arrow(
                [
                    [a2.x + a2.w, y2],
                    [x, y2],
                    [x, ty + 24],
                    [COL.B.x, ty + 24],
                ],
                { kind: 'parse' }
            ),
            arrow(
                [
                    [a1.x + a1.w, y1],
                    [x - 24, y1],
                    [x - 24, ty],
                    [COL.B.x, ty],
                ],
                { kind: 'parse' }
            )
        );
    }

    // Sì: nuovo giro, a destra della colonna B
    {
        const x = COL.B.x + COL.B.w + 36;
        const [sx, sy] = at(b8, 'right', 0.4);
        const ty = b0.y + b0.h / 2;
        add(
            arrow(
                [
                    [sx, sy],
                    [x, sy],
                    [x, ty],
                    [COL.B.x + COL.B.w, ty],
                ],
                { kind: 'loop' }
            ),
            `<text class="al" x="${sx + 8}" y="${sy - 6}">sì</text>`
        );
    }

    // No: fermo
    const stop = box({
        x: COL.B.x,
        y: b8.y + b8.h + 42,
        w: COL.B.w,
        kind: 'destroy',
        title: 'loop fermo',
        ref: '§3.2 · I7',
        lines: [
            '`currentFrame` a 0, segnalibri a -1: le code sono vuote',
            'il prossimo frame è una ripartenza: vale 0ms',
        ],
        badges: [
            ['isStopped', 'durable'],
            ['currentFrame', 'durable'],
            ['firedFrame', 'durable'],
        ],
    });
    add(
        stop,
        arrow([at(b8, 'bottom'), at(stop, 'top')], {
            kind: 'call',
            label: 'no',
            offset: [12, 4],
            anchor: 'start',
        })
    );

    // Colonna C: stato
    const states = stack(COL.C, TOP, 20, [
        {
            kind: 'transit',
            title: 'Code',
            ref: '§2.1',
            lines: [
                'cinque, una per modulo',
                'ogni funzione gira una volta',
                'sola (I3): chi vuole un ciclo',
                'si rimette in coda',
            ],
        },
        {
            kind: 'durable',
            title: 'Loop',
            ref: '§2.2',
            lines: [
                '`isFrameRunning` giro in corso',
                '`isStopped` ripartenza',
                '`loopTime`, `time`, `rawTime`',
                '`fps`, `maxFps`, `realFps`',
            ],
        },
        {
            kind: 'durable',
            title: 'Contatore',
            ref: '§9',
            lines: [
                '`currentFrame` in `frame-state.js`',
                '`firedFrame`, uno per modulo:',
                'ultima chiave già eseguita (I5)',
                'a 10 milioni riparte da 0 e',
                'sposta tutte le chiavi',
            ],
        },
        {
            kind: 'main',
            title: '`eventStore`',
            ref: '§2.3',
            lines: [
                '`instantFps` misura iniziale',
                '`deferredNextTick` opzione',
                '`requestFrame` segnale',
            ],
        },
        {
            kind: 'update',
            title: 'Se una funzione lancia',
            ref: '§4.4 · I11',
            lines: [
                "l'errore resta non gestito; il",
                'giro riprende al loop dopo, da',
                'dove si era fermato, con lo',
                'stesso N e lo stesso `time`',
            ],
        },
    ]);
    add(...states);

    // Colonna D: misura e segnali
    const services = stack(COL.D, TOP, 20, [
        {
            kind: 'entry',
            title: '`loadFps` · `useFps()`',
            ref: '§8.1',
            lines: [
                "parte all'import, con rAF propri",
                '10 frame scartati, poi 400ms',
                'mediana, poi media dei campioni',
            ],
            badges: [['instantFps', 'main']],
        },
        {
            kind: 'entry',
            title: '`visibilitychange`',
            ref: '§3.3',
            lines: ['tab nascosta: il prossimo frame', 'è una ripartenza'],
            badges: [['isStopped', 'durable']],
        },
        {
            kind: 'update',
            title: '`shouldMakeSomething`',
            ref: '§8.3',
            lines: [
                '`mustMakeSomething`',
                'fps reali sotto 4/5 e 3/5 del',
                'riferimento: alzati per 4 secondi',
            ],
            badges: [
                ['realFps', 'durable'],
                ['maxFps', 'durable'],
            ],
        },
        {
            kind: 'note',
            title: 'Chi usa il loop',
            ref: '§10',
            lines: [
                'tween: `useFrame` → next tick',
                'stagger: frame index o cache',
                'timeline: `useNextFrame`',
                'scroll: next tick, priorità 0',
                'MobJs: `useFrame` per il DOM',
            ],
        },
    ]);
    add(...services);

    // Riquadro cache, sotto le colonne C e D
    const lastC = /** @type {Shape} */ (states.at(-1));
    const lastD = /** @type {Shape} */ (services.at(-1));
    const cy = Math.max(lastC.y + lastC.h, lastD.y + lastD.h) + 54;
    add(
        header(
            COL.C.x,
            cy,
            '5 · LA CACHE DELLO STAGGER',
            '§6 · id → funzione e valori futuri'
        )
    );
    const cache = stack({ x: COL.C.x, w: W - 30 - COL.C.x }, cy + 32, 16, [
        {
            kind: 'phaseB',
            title: '`add` → `update` → `fire`',
            ref: '§6 · I8',
            lines: [
                '`cacheCounter`: valori in attesa di tutti i subscriber, tiene acceso il loop',
                'chiave già occupata: vince l’ultimo valore, il contatore non cambia',
                '`fireObject`: chiama subito la funzione, senza passare dalle chiavi',
            ],
        },
        {
            kind: 'update',
            title: '`freeze` → `unFreeze`',
            ref: '§6.1 · I5 · I10',
            lines: [
                'in pausa le voci restano ferme e il loop resta acceso',
                'alla ripresa tutte le chiavi avanzano dei frame trascorsi,',
                'mai su un frame già eseguito',
            ],
        },
        {
            kind: 'destroy',
            title: '`clean` · `remove` · `unsubscribe`',
            ref: '§6 · I8',
            lines: [
                'tolgono i valori in attesa e li scalano dal contatore',
                'si possono chiamare anche dal proprio callback: la voce è già uscita',
            ],
        },
    ]);
    add(...cache);

    const lastCache = /** @type {Shape} */ (cache.at(-1));
    const bottom = Math.max(...[a5, stop, lastCache].map(({ y, h }) => y + h));

    return svgDocument({
        width: W,
        height: bottom + 30,
        title: "Raf-utils — panoramica dell'architettura",
        desc: 'Ingressi del loop, ordine delle code dentro un giro, condizione di arresto, stato dei moduli, misura degli fps, cache dello stagger.',
        body: body(),
    });
};
