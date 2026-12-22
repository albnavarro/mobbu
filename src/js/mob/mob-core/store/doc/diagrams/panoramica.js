/**
 * `doc/architettura-panoramica.svg`: creazione, ingressi, scrittura, reazioni, stato, store collegati, distruzione.
 * Riferimenti § / I / V a `doc/ARCHITETTURA.md`.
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
    line,
    svgDocument,
} from '../../../../mob-js/doc/diagrams/lib.js';

/**
 * @import { ArrowKind, BadgeKind, BoxContent, Shape } from '../../../../mob-js/doc/diagrams/lib.js'
 */

const W = 1860;
const COL = {
    A: { x: 30, w: 370 },
    B: { x: 480, w: 430 },
    C: { x: 1000, w: 420 },
    D: { x: 1480, w: 350 },
};
const TOP = 170;
const BR = BRANCH;

/**
 * Colonna di box impilati.
 *
 * @param {{ x: number; w: number }} column
 * @param {number} gap
 * @param {BoxContent[]} specs
 * @returns {Shape[]}
 */
const stack = ({ x, w }, gap, specs) => {
    let y = TOP;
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
        `<text class="title" x="30" y="44">MobStore — panoramica dell'architettura</text>`,
        `<text class="sub" x="30" y="66">Creazione, ingressi, scrittura, reazioni, stato, store collegati, distruzione.</text>`,
        `<text class="sub" x="30" y="84">§ = sezione di src/js/mob/mob-core/store/doc/ARCHITETTURA.md · I = invariante (§11) · V = comportamento voluto (§14)</text>`
    );
    {
        const lx = 1000;
        const ly = 18;
        add(
            `<rect x="${lx}" y="${ly}" width="${W - 30 - lx}" height="78" rx="8" fill="#ffffff" stroke="#cbd5e1"/>`
        );
        /**
         * @type {[number, ArrowKind, string][]}
         */
        const arrows = [
            [lx + 14, 'sync', 'sincrono'],
            [lx + 140, 'async', `${BR} loop successivo (useNextLoop)`],
            [lx + 420, 'parse', 'passa a un altro store'],
            [lx + 630, 'call', 'pulizia'],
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
            ['durable', 'record in storeMap'],
            ['transit', 'di passaggio'],
            ['queue', 'coda'],
            ['main', 'altri store'],
            ['event', 'opzioni della dichiarazione'],
        ];
        let x = lx + 14;
        for (const [kind, text] of kinds) {
            add(badge(x, ly + 46, text, kind));
            x += badgeWidth(text) + 6;
        }
    }

    add(
        header(
            COL.A.x,
            136,
            '1 · INGRESSI',
            'ogni metodo passa solo id e nome della prop'
        ),
        header(COL.B.x, 136, '2 · SCRITTURA', '§4 · una sola porta (I1)'),
        header(
            COL.C.x,
            136,
            '3 · REAZIONI',
            '§5, §6 · wait, sincroni, computed (I6)'
        ),
        header(COL.D.x, 136, '4 · STATO', '§2 · stessi colori dei badge')
    );

    // Colonna A
    const [a1, a2, a3, a4, a5] = stack(COL.A, 24, [
        {
            kind: 'entry',
            title: '`mobStore(data)`',
            ref: '§3',
            lines: [
                'valori e opzioni in tabelle parallele',
                'ripassa ogni valore nei controlli: il dato',
                'resta, gli errori danno validation `false`',
            ],
            badges: [['storeMap', 'durable']],
        },
        {
            kind: 'entry',
            title: '`set` · `update` · proxi in scrittura',
            ref: '§4.1 · §9',
            lines: [
                'solo prop proprie; mai il target di un computed',
                'proxi: se rifiuta, anche `TypeError`',
            ],
            badges: [
                ['callbackComputed', 'durable'],
                ['proxiReadOnlyProp', 'durable'],
            ],
        },
        {
            kind: 'entry',
            title: '`emit` · `emitAsync` · `immediate`',
            ref: '§5.3',
            lines: [
                'non scrivono: solo reazioni, `(valore, valore)`',
                '`emitAsync` attende i watcher uno alla volta',
            ],
        },
        {
            kind: 'entry',
            title: '`watch` · `computed`',
            ref: '§5 · §6.1',
            lines: [
                'registrano una reazione',
                'computed: dipendenze esplicite o rilevate una',
                'volta leggendo i proxi (V3), valore subito',
            ],
            badges: [
                ['watcherByProp', 'durable'],
                ['computedByProp', 'durable'],
                ['current_computed_keys', 'transit'],
            ],
        },
        {
            kind: 'entry',
            title: '`get` · `getProp` · proxi in lettura',
            ref: '§7',
            lines: [
                '`get`/`getProp`: stato interno, sola lettura',
                'proxi: copie congelate di oggetti e array,',
                'rilette a ogni accesso; registra il nome letto',
            ],
            badges: [
                ['bindInstance', 'main'],
                ['current_computed_keys', 'transit'],
            ],
        },
    ]);
    add(a1, a2, a3, a4, a5);

    // Colonna B
    const [b1, b2, b3] = stack(COL.B, 40, [
        {
            kind: 'phaseA',
            title: '`storeSetEntryPoint`',
            ref: '§4.2',
            lines: [
                'esiste? · congelata? · funzione di `update`',
                'sceglie: prop singola o gruppo',
            ],
            badges: [
                ['store', 'durable'],
                ['frozenProp', 'durable'],
            ],
        },
        {
            title: '`setProp` / `setObj`',
            ref: '§4.3 · §4.4',
            lines: [
                'forma → transform → tipo → validate →',
                'strict → skipEqual',
                'errori strutturali: warning, tutto o niente (I4)',
                '`__strict`, `__skipEqual`: filtri silenziosi',
                'dettaglio in `architettura-scrittura.svg`',
            ],
            badges: [
                ['type', 'event'],
                ['fnTransformation', 'event'],
                ['fnValidate', 'event'],
                ['strict', 'event'],
                ['skipEqual', 'event'],
            ],
        },
        {
            kind: 'phaseB',
            title: 'scrittura + `updateMainMap`',
            ref: 'I2 · I5',
            lines: [
                'valore e validation insieme: la validation',
                'descrive sempre il valore salvato',
                '`emit: false` → si ferma qui',
            ],
            badges: [
                ['store', 'durable'],
                ['validationStatusObject', 'durable'],
            ],
        },
    ]);
    add(
        b1,
        b2,
        b3,
        arrow([at(b1, 'bottom'), at(b2, 'top')]),
        arrow([at(b2, 'bottom'), at(b3, 'top')])
    );

    // Colonna C
    const [c1, c2, c3, c4] = stack(COL.C, 40, [
        {
            kind: 'update',
            title: '① watcher `wait`: prenotati',
            ref: '§5.2',
            lines: [
                'una voce per prop: primo valore vecchio,',
                'ultimo valore nuovo',
                `${BR} ogni callback una volta`,
            ],
            badges: [
                ['waitMap', 'transit'],
                ['useNextLoop', 'queue'],
            ],
        },
        {
            kind: 'update',
            title: '② watcher sincroni',
            ref: '§5.1',
            lines: [
                'dentro `set`, in ordine di registrazione',
                '`(nuovo, vecchio, validation)`',
            ],
            badges: [['watcherByProp', 'durable']],
        },
        {
            kind: 'update',
            title: '③ `addToComputedWaitLsit`',
            ref: '§6.2',
            lines: [
                'un computed dipende dalla prop? la accoda',
                'e prenota un solo ricalcolo per store',
                'ripetuto per ogni store in `bindInstanceBy`',
            ],
            badges: [
                ['computedByProp', 'durable'],
                ['computedPropsQueque', 'transit'],
                ['computedRunning', 'durable'],
                ['bindInstanceBy', 'main'],
            ],
        },
        {
            kind: 'update',
            title: `${BR} \`fireComputed\``,
            ref: '§6.2–§6.4 · I7',
            lines: [
                'valori propri + store collegati → svuota la',
                'coda → calcola tutti i risultati → li scrive',
                'un target che è dipendenza prenota il loop dopo',
                'target congelato: riprende con `unFreezeProp`',
            ],
            badges: [
                ['callbackComputed', 'durable'],
                ['computedSkippedByFreeze', 'durable'],
                ['useNextLoop', 'queue'],
                ['bindInstance', 'main'],
            ],
        },
    ]);
    add(
        c1,
        c2,
        c3,
        c4,
        arrow([at(c1, 'bottom'), at(c2, 'top')]),
        arrow([at(c2, 'bottom'), at(c3, 'top')]),
        arrow([at(c3, 'bottom'), at(c4, 'top')], { kind: 'async' })
    );

    // Ingressi → scrittura
    {
        const bx = COL.B.x - 44;
        for (const [entry, target] of [
            [a1, b1.y + 24],
            [a2, b1.y + 48],
        ]) {
            const shape = /** @type {Shape} */ (entry);
            const ty = /** @type {number} */ (target);
            const [sx, sy] = at(shape, 'right', 0.4);
            const x = shape === a1 ? bx + 20 : bx;
            add(
                arrow([
                    [sx, sy],
                    [x, sy],
                    [x, ty],
                    [COL.B.x, ty],
                ])
            );
        }
    }

    // Scrittura → reazioni
    {
        const [sx, sy] = at(b3, 'right', 0.4);
        const x = COL.C.x - 50;
        add(
            arrow([
                [sx, sy],
                [x, sy],
                [x, c1.y + 24],
                [COL.C.x, c1.y + 24],
            ])
        );
    }

    // emit → reazioni, sotto la colonna B
    {
        const ry = b3.y + b3.h + 36;
        const [sx, sy] = at(a3, 'right', 0.5);
        const x = COL.C.x - 28;
        const left = COL.B.x - 44;
        add(
            arrow(
                [
                    [sx, sy],
                    [left, sy],
                    [left, ry],
                    [x, ry],
                    [x, c1.y + 50],
                    [COL.C.x, c1.y + 50],
                ],
                {
                    label: '`emit`: salta la scrittura',
                    seg: 2,
                    offset: [0, -7],
                }
            )
        );
    }

    // fireComputed → storeSetEntryPoint, a destra della colonna C e sopra
    {
        const x = COL.C.x + COL.C.w + 24;
        const ty = TOP - 12;
        add(
            arrow(
                [
                    at(c4, 'right'),
                    [x, c4.y + c4.h / 2],
                    [x, ty],
                    [b1.x + b1.w - 60, ty],
                    [b1.x + b1.w - 60, b1.y],
                ],
                { kind: 'loop' }
            ),
            `<text class="al" x="${COL.B.x + COL.B.w - 50}" y="${ty - 6}">scrive il target</text>`
        );
    }

    // Colonna D
    const states = stack(COL.D, 18, [
        {
            kind: 'durable',
            title: 'Record in `storeMap`',
            ref: '§2.2',
            lines: [
                'id → `store`, `validationStatusObject`,',
                'watcher, computed, proxi, freeze, legami',
                'si legge una copia superficiale:',
                '  collezioni mutate → subito visibili',
                '  campi sostituiti → dopo `updateMainMap`',
                'mai un `await` in mezzo (I13)',
            ],
        },
        {
            kind: 'event',
            title: 'Opzioni della dichiarazione',
            ref: '§1.4',
            lines: [
                '`type` `fnTransformation` `fnValidate`',
                '`strict` `skipEqual`',
                'per prop, o per prop e chiave nei gruppi',
                'non cambiano mai (I3)',
            ],
        },
        {
            kind: 'transit',
            title: 'Di passaggio',
            ref: '§2.1',
            lines: [
                '`waitMap` id → prop → valori e callback',
                '`computedPropsQueque` dipendenze cambiate',
                '`current_computed_keys` nomi letti dai',
                'proxi durante una rilevazione',
            ],
        },
        {
            kind: 'queue',
            title: 'Coda di `useNextLoop`',
            ref: '§2.1 · I6',
            lines: [
                'unica per la pagina, ordine di prenotazione',
                'svuotata prima di essere eseguita: chi',
                'prenota mentre gira va al loop dopo',
                'errore: le rimaste girano al loop dopo (I14)',
            ],
        },
    ]);
    add(...states);

    // Fascia inferiore
    const colsBottom = Math.max(
        ...[a5, c4, states.at(-1) ?? a5].map(({ y, h }) => y + h)
    );
    const hy = colsBottom + 50;
    add(
        header(
            COL.A.x,
            hy,
            '5 · PIÙ STORE',
            '§8 · un solo livello, nomi univoci (I10)'
        ),
        header(
            1050,
            hy,
            '6 · DISTRUZIONE',
            '§10 · prima il parent, poi il child'
        )
    );
    const yy = hy + 32;

    const parent = box({
        x: 30,
        y: yy,
        w: 330,
        kind: 'main',
        title: 'parent',
        ref: '§8',
        lines: [
            '`parent.bindStore(child)`',
            'legge, osserva e calcola sulle prop',
            'del child; non le scrive mai',
        ],
        badges: [['bindInstance', 'main']],
    });
    const child = box({
        x: 650,
        y: yy,
        w: 330,
        kind: 'main',
        title: 'child',
        ref: '§8 · I11',
        lines: [
            'ospita i watcher messi dal parent',
            'a ogni cambio accoda la prop anche',
            'nei computed del parent',
        ],
        badges: [['bindInstanceBy', 'main']],
    });
    add(
        parent,
        child,
        arrow(
            [
                [parent.x + parent.w, yy + 34],
                [child.x, yy + 34],
            ],
            { kind: 'parse', label: '`get` `watch` `emit` proxi `computed`' }
        ),
        arrow(
            [
                [child.x, yy + 76],
                [parent.x + parent.w, yy + 76],
            ],
            { kind: 'parse', label: 'prop cambiata → computed' }
        )
    );

    const destroy = box({
        x: 1050,
        y: yy,
        w: W - 30 - 1050,
        kind: 'destroy',
        title: '`destroy()`',
        ref: '§10 · I12',
        lines: [
            'warning se un altro store lo usa ancora → svuota watcher, computed, valori, proxi del record',
            '→ toglie i propri watcher dagli store collegati → toglie il proprio id dai legami',
            '→ `waitMap`, `storeMap`. Le funzioni già prenotate girano a vuoto: il record non esiste più',
        ],
        badges: [
            ['storeMap', 'durable'],
            ['waitMap', 'transit'],
            ['bindInstance', 'main'],
            ['bindInstanceBy', 'main'],
        ],
    });
    add(destroy);

    // registrazione: watch/computed → sottolinea che non passano dalla scrittura
    add(
        line(
            [
                [COL.A.x, hy - 24],
                [W - 30, hy - 24],
            ],
            'loop'
        ).replace('/>', ' style="stroke:#e2e8f0"/>')
    );

    return svgDocument({
        width: W,
        height:
            Math.max(...[parent, child, destroy].map((s) => s.y + s.h)) + 30,
        title: "MobStore — panoramica dell'architettura",
        desc: 'Ingressi dello store, unica porta di scrittura con i controlli, watcher sincroni e con wait, computed al loop successivo, stato per durata, store collegati con bindStore, distruzione.',
        body: body(),
    });
};
