/**
 * `doc/architettura-scrittura.svg`: percorso di un valore dentro `storeSetEntryPoint`. `setProp` e `setObj` affiancati,
 * un controllo per riga, con le uscite. Riferimenti § / I / V a `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    at,
    box,
    createCanvas,
    header,
    rich,
    svgDocument,
} from '../../../../mob-js/doc/diagrams/lib.js';

/**
 * @import { BoxContent, Shape } from '../../../../mob-js/doc/diagrams/lib.js'
 */

/**
 * - `warn`: rifiutato con warning.
 * - `silent`: saltato in silenzio.
 *
 * @typedef {'warn' | 'silent'} ExitKind
 *
 * @typedef {object} Step
 * @property {BoxContent} prop - Passo di `setProp`.
 * @property {BoxContent} obj - Passo di `setObj`.
 * @property {[ExitKind, string[]]} [propExit]
 * @property {[ExitKind, string[]]} [objExit]
 */

const W = 1780;
const EXIT = { w: 220, gap: 34 };
const COL = { w: 560 };
const PROP_X = 30 + EXIT.w + EXIT.gap;
const OBJ_X = W - 30 - EXIT.w - EXIT.gap - COL.w;
const GAP = 24;

/**
 * @type {Record<ExitKind, { fill: string; stroke: string; text: string }>}
 */
const EXIT_STYLE = {
    warn: { fill: '#fef2f2', stroke: '#dc2626', text: '#991b1b' },
    silent: { fill: '#f8fafc', stroke: '#94a3b8', text: '#334155' },
};

/**
 * Riquadro di uscita: accanto al passo che la provoca.
 *
 * @param {number} x
 * @param {number} cy - Centro verticale.
 * @param {ExitKind} kind
 * @param {string[]} lines
 * @returns {Shape}
 */
const exitBox = (x, cy, kind, lines) => {
    const { fill, stroke, text } = EXIT_STYLE[kind];
    const h = lines.length * 15 + 12;
    const y = cy - h / 2;
    const rows = lines.map(
        (row, index) =>
            `<text class="l" x="${x + EXIT.w / 2}" y="${y + 18 + index * 15}" text-anchor="middle" style="fill:${text}">${rich(row)}</text>`
    );
    return {
        svg: `<rect x="${x}" y="${y}" width="${EXIT.w}" height="${h}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.3" stroke-dasharray="4 3"/>${rows.join('')}`,
        x,
        y,
        w: EXIT.w,
        h,
    };
};

/**
 * @type {Step[]}
 */
const STEPS = [
    {
        prop: {
            title: '① Forma',
            ref: '§4.3',
            lines: ["un oggetto semplice è accettato solo con `__type: 'any'`"],
            badges: [['type', 'event']],
        },
        propExit: ['warn', ['warning', 'valore invariato']],
        obj: {
            title: '① Forma',
            ref: '§4.4 · I3',
            lines: ['il payload è un oggetto e ha solo chiavi dichiarate'],
            badges: [['store', 'durable']],
        },
        objExit: ['warn', ['warning', 'rifiutato tutto il payload']],
    },
    {
        prop: {
            title: '② `__transform(nuovo, vecchio)`',
            ref: 'V2',
            lines: [
                'sempre chiamata; `null`/`undefined` → resta il valore grezzo',
            ],
            badges: [['fnTransformation', 'event']],
        },
        obj: {
            title: '② `__transform` per chiave',
            ref: 'V2',
            lines: [
                'solo sulle chiavi diverse dal valore corrente: lo spread di `update`',
                'ripassa tutte le chiavi e non deve trasformarle due volte',
            ],
            badges: [['fnTransformation', 'event']],
        },
    },
    {
        prop: {
            title: '③ `__type`',
            ref: '§4.3 · I4',
            lines: ['controllato sul valore trasformato'],
            badges: [['type', 'event']],
        },
        propExit: ['warn', ['warning', 'valore invariato']],
        obj: {
            title: '③ `__type` per chiave, poi profondità',
            ref: '§4.4 · I4',
            lines: [
                'una sola chiave sbagliata rifiuta tutto, prima delle validate',
            ],
            badges: [['type', 'event']],
        },
        objExit: ['warn', ['warning', 'rifiutato tutto il payload']],
    },
    {
        prop: {
            title: '④ `__validate(nuovo, vecchio)`',
            ref: '§4.3 · I9',
            lines: [
                'deve restituire un booleano: ogni altro valore → warning, `false`',
            ],
            badges: [['fnValidate', 'event']],
        },
        obj: {
            title: '④ `__validate` per ogni chiave passata',
            ref: '§4.4 · I9',
            lines: ['una volta sola per chiave, anche se il valore non cambia'],
            badges: [['fnValidate', 'event']],
        },
    },
    {
        prop: {
            title: '⑤ `__strict`',
            ref: '§4.3 · I2',
            lines: ['validate fallita e `__strict: true` → non si scrive'],
            badges: [['strict', 'event']],
        },
        propExit: ['silent', ['in silenzio', 'validation invariata']],
        obj: {
            title: '⑤ `__strict` per chiave, poi merge',
            ref: '§4.4 · I4',
            lines: [
                'scarta solo le chiavi non valide, le altre proseguono;',
                'il resto si unisce al valore corrente',
            ],
            badges: [['strict', 'event']],
        },
        objExit: ['silent', ['in silenzio', 'se non resta nessuna chiave']],
    },
    {
        prop: {
            title: '⑥ `__skipEqual`',
            ref: '§4.3 · I2',
            lines: [
                '`Array`, `Map`, `Set`, `any`: per contenuto · istanze e nodi: per riferimento',
            ],
            badges: [['skipEqual', 'event']],
        },
        propExit: ['silent', ['in silenzio', 'validation invariata']],
        obj: {
            title: "⑥ `__skipEqual` sull'intero `set`",
            ref: '§4.4 · I2',
            lines: ['si salta solo se tutto il gruppo è uguale'],
            badges: [['skipEqual', 'event']],
        },
        objExit: ['silent', ['in silenzio', 'validation invariata']],
    },
    {
        prop: {
            kind: 'phaseB',
            title: '⑦ Scrittura',
            ref: 'I5',
            lines: ['valore e validation, poi `updateMainMap`'],
            badges: [
                ['store', 'durable'],
                ['validationStatusObject', 'durable'],
            ],
        },
        obj: {
            kind: 'phaseB',
            title: '⑦ Scrittura',
            ref: 'I5',
            lines: ['valore e validation del gruppo sono oggetti nuovi'],
            badges: [
                ['store', 'durable'],
                ['validationStatusObject', 'durable'],
            ],
        },
    },
];

/**
 * @returns {string}
 */
export const buildScrittura = () => {
    const { add, body } = createCanvas();

    add(
        `<text class="title" x="30" y="44">MobStore — il percorso di una scrittura</text>`,
        `<text class="sub" x="30" y="66">${rich('Ogni valore entra da `storeSetEntryPoint` (I1). I controlli sono gli stessi per una prop singola e per un gruppo, ma un gruppo li applica chiave per chiave.')}</text>`,
        `<text class="sub" x="30" y="84">§ = sezione di src/js/mob/mob-core/store/doc/ARCHITETTURA.md · I = invariante (§11) · V = comportamento voluto (§14)</text>`
    );

    // Legenda
    {
        const lx = 1290;
        add(
            `<rect x="${lx}" y="18" width="${W - 30 - lx}" height="78" rx="8" fill="#ffffff" stroke="#cbd5e1"/>`
        );
        /**
         * @type {[number, ExitKind, string][]}
         */
        const rows = [
            [30, 'warn', 'errore di programmazione: esce con un warning'],
            [60, 'silent', 'filtro dichiarato: esce in silenzio'],
        ];
        for (const [y, kind, text] of rows) {
            const { fill, stroke } = EXIT_STYLE[kind];
            add(
                `<rect x="${lx + 14}" y="${y}" width="34" height="18" rx="4" fill="${fill}" stroke="${stroke}" stroke-dasharray="4 3"/>`,
                `<text class="l" x="${lx + 58}" y="${y + 13}">${text}</text>`
            );
        }
    }

    // Ingressi
    const ew = 400;
    const eGap = 40;
    const ex = (W - ew * 4 - eGap * 3) / 2;
    /**
     * @type {BoxContent[]}
     */
    const entrySpecs = [
        {
            title: '`set` · `update`',
            ref: '§4.1',
            lines: [
                'nome da stringa o `() => proxi.prop`',
                'target di un computed → warning, esce',
            ],
        },
        {
            title: 'scrittura via proxi',
            ref: '§4.1 · §7',
            lines: [
                'prop non propria, target di un computed,',
                'sola lettura → warning + `TypeError`',
            ],
        },
        {
            title: 'risultato di un computed',
            ref: '§6.2',
            lines: [
                'nessun controllo proprio:',
                'è la sola via che può scrivere il target',
            ],
        },
        {
            title: 'dichiarazione (`initializeStep`)',
            ref: '§3',
            lines: [
                'il dato resta sempre: niente ②, ⑤ e ⑥ non',
                'bloccano, gli errori danno validation `false`',
            ],
        },
    ];
    const entries = entrySpecs.map((spec, index) =>
        box({
            x: ex + index * (ew + eGap),
            y: 124,
            w: ew,
            kind: 'entry',
            ...spec,
        })
    );
    add(...entries);

    // storeSetEntryPoint
    const gate = box({
        x: W / 2 - 330,
        y: entries[0].y + entries[0].h + 56,
        w: 660,
        kind: 'phaseA',
        title: '`storeSetEntryPoint`',
        ref: '§4.2 · I1',
        lines: [
            '1. la prop esiste in questo store? · 2. è congelata? (`freezeProp`)',
            '3. con `update` chiama la funzione: `clone: true` → riceve una copia superficiale',
            '4. valore corrente oggetto e tipo non `any` → gruppo, altrimenti prop singola',
        ],
        badges: [
            ['store', 'durable'],
            ['frozenProp', 'durable'],
            ['type', 'event'],
        ],
    });
    const busY = gate.y - 28;
    for (const entry of entries) {
        const [sx, sy] = at(entry, 'bottom');
        add(arrow([[sx, sy], [sx, busY], [W / 2, busY], at(gate, 'top')]));
    }
    add(gate);

    // Uscite di storeSetEntryPoint
    {
        const left = exitBox(
            gate.x - EXIT.gap - EXIT.w,
            gate.y + gate.h / 2,
            'warn',
            ['1. inesistente: warning']
        );
        const right = exitBox(
            gate.x + gate.w + EXIT.gap,
            gate.y + gate.h / 2,
            'silent',
            ['2. congelata: in silenzio', '(computed: rimandato, §6.4)']
        );
        add(
            left,
            right,
            arrow([at(gate, 'left'), at(left, 'right')], { kind: 'call' }),
            arrow([at(gate, 'right'), at(right, 'left')], { kind: 'call' })
        );
    }

    // Due colonne allineate per riga
    const headY = gate.y + gate.h + 62;
    add(
        header(PROP_X, headY, 'PROP SINGOLA — setProp'),
        header(OBJ_X, headY, 'GRUPPO — setObj', '')
    );

    let y = headY + 18;
    /**
     * @type {{ prop: Shape; obj: Shape }[]}
     */
    const rows = [];
    for (const { prop, obj, propExit, objExit } of STEPS) {
        const h = Math.max(
            box({ x: PROP_X, y, w: COL.w, ...prop }).h,
            box({ x: OBJ_X, y, w: COL.w, ...obj }).h
        );
        const propShape = box({ x: PROP_X, y, w: COL.w, ...prop, minH: h });
        const objShape = box({ x: OBJ_X, y, w: COL.w, ...obj, minH: h });
        add(propShape, objShape);

        if (propExit) {
            const shape = exitBox(30, y + h / 2, ...propExit);
            add(
                shape,
                arrow([at(propShape, 'left'), at(shape, 'right')], {
                    kind: 'call',
                })
            );
        }
        if (objExit) {
            const shape = exitBox(
                OBJ_X + COL.w + EXIT.gap,
                y + h / 2,
                ...objExit
            );
            add(
                shape,
                arrow([at(objShape, 'right'), at(shape, 'left')], {
                    kind: 'call',
                })
            );
        }

        rows.push({ prop: propShape, obj: objShape });
        y += h + GAP;
    }

    const links = rows.slice(0, -1).entries();
    for (const [index, row] of links) {
        const next = rows[index + 1];
        add(
            arrow([at(row.prop, 'bottom'), at(next.prop, 'top')]),
            arrow([at(row.obj, 'bottom'), at(next.obj, 'top')])
        );
    }

    // storeSetEntryPoint → colonne
    {
        const first = rows[0];
        const splitY = gate.y + gate.h + 22;
        const lane = 60;
        const propX = first.prop.x + first.prop.w - lane;
        const objX = first.obj.x + first.obj.w - lane;
        add(
            arrow([
                [W / 2 - 60, gate.y + gate.h],
                [W / 2 - 60, splitY],
                [propX, splitY],
                [propX, first.prop.y],
            ]),
            arrow([
                [W / 2 + 60, gate.y + gate.h],
                [W / 2 + 60, splitY],
                [objX, splitY],
                [objX, first.obj.y],
            ])
        );
    }

    // Reazioni
    const last = rows.at(-1) ?? rows[0];
    const reactions = box({
        x: W / 2 - 420,
        y: y + 30,
        w: 840,
        kind: 'update',
        title: '⑧ Reazioni — saltate con `emit: false` e alla dichiarazione',
        ref: '§5 · §6 · I6',
        lines: [
            'prenota i watcher `wait` per il loop successivo → chiama i sincroni, in ordine di registrazione →',
            'prenota i computed di questo store e degli store che lo collegano (`bindInstanceBy`)',
        ],
        badges: [
            ['watcherByProp', 'durable'],
            ['computedPropsQueue', 'transit'],
            ['waitMap', 'transit'],
            ['useNextLoop', 'queue'],
        ],
    });
    add(
        reactions,
        arrow([
            at(last.prop, 'bottom'),
            [last.prop.x + last.prop.w / 2, reactions.y],
        ]),
        arrow([
            at(last.obj, 'bottom'),
            [last.obj.x + last.obj.w / 2, reactions.y],
        ])
    );

    return svgDocument({
        width: W,
        height: reactions.y + reactions.h + 30,
        title: 'MobStore — il percorso di una scrittura',
        desc: 'Ingressi di storeSetEntryPoint e controlli di setProp e setObj affiancati: forma, transform, tipo, validate, strict, skipEqual, scrittura, reazioni, con le uscite e il loro effetto.',
        body: body(),
    });
};
