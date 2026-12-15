/**
 * `doc/architettura-aggiornamento.svg`: un `setState` nel tempo. Corsie per repeat, invalidate nell'item, bindProps,
 * bindText ed evento; attese sulle code, freeze, istanti in cui le code si svuotano. Riferimenti § / I a
 * `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    box,
    BRANCH,
    createCanvas,
    header,
    rich,
    svgDocument,
} from './lib.js';

/**
 * @typedef {'repeat' | 'invalidate' | 'bindProps' | 'bindText' | 'events'} Lane
 *
 * @typedef {'sync' | 'work' | 'wait' | 'free'} SegmentKind
 */

const W = 1950;
const BR = BRANCH;
const X0 = 240;
const ROW_TOP = 210;
const ROW_H = 84;
const BAR_H = 44;

/**
 * Istanti in cui le code si svuotano (posizioni sull'asse, non tempi reali).
 */
const R = 1160;
const I = 1600;
const T = 1806;

/**
 * @type {{ key: Lane; title: string; sub: string }[]}
 */
const LANES = [
    {
        key: 'repeat',
        title: 'repeat',
        sub: '§5.4 · coda: tick + repeaterTick',
    },
    {
        key: 'invalidate',
        title: "invalidate nell'item",
        sub: '§5.5 · coda: tick + invalidateTick',
    },
    { key: 'bindProps', title: 'bindProps', sub: '§6 · coda: tick' },
    {
        key: 'bindText',
        title: 'bindText / Object / Effect',
        sub: '§6 · nessuna coda',
    },
    {
        key: 'events',
        title: 'evento (click)',
        sub: '§6 · lock un evento per tick',
    },
];

/**
 * @type {Record<SegmentKind, { fill: string; stroke: string; dash: string }>}
 */
const SEGMENT = {
    sync: { fill: '#ffffff', stroke: '#334155', dash: '' },
    work: { fill: '#faf5ff', stroke: '#7c3aed', dash: '' },
    wait: { fill: 'url(#hatch)', stroke: '#7c3aed', dash: '5 4' },
    free: { fill: '#f8fafc', stroke: '#94a3b8', dash: '3 3' },
};

/**
 * @param {Lane} lane
 * @returns {number}
 */
const laneY = (lane) =>
    ROW_TOP + LANES.findIndex(({ key }) => key === lane) * ROW_H;

/**
 * Barra di una corsia.
 *
 * @param {Lane} lane
 * @param {number} x1
 * @param {number} x2
 * @param {string[]} lines
 * @param {SegmentKind} [kind]
 * @returns {string}
 */
const segment = (lane, x1, x2, lines, kind = 'work') => {
    const y = laneY(lane) + 2;
    const { fill, stroke, dash } = SEGMENT[kind];
    const dashAttribute = dash ? ` stroke-dasharray="${dash}"` : '';
    const ty = lines.length === 1 ? y + 27 : y + 19;
    const texts = lines.map(
        (text, index) =>
            `<text class="l" x="${(x1 + x2) / 2}" y="${ty + index * 15}" text-anchor="middle">${rich(text)}</text>`
    );
    return `<rect x="${x1}" y="${y}" width="${x2 - x1}" height="${BAR_H}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.4"${dashAttribute}/>${texts.join('')}`;
};

/**
 * Prop osservata congelata (I10): da `setState` fino a `x2`.
 *
 * @param {Lane} lane
 * @param {number} x2
 * @returns {string}
 */
const frozen = (lane, x2) =>
    `<rect x="${X0}" y="${laneY(lane) + BAR_H + 6}" width="${x2 - X0}" height="7" rx="2" fill="#fecaca"/>`;

/**
 * Freccia di ripartenza quando una coda si svuota.
 *
 * @param {Lane} lane
 * @param {number} x
 * @returns {string}
 */
const resume = (lane, x) => {
    const y = laneY(lane) + 2 + BAR_H / 2;
    return arrow(
        [
            [x - 10, y],
            [x + 8, y],
        ],
        { kind: 'async' }
    );
};

/**
 *  * @returns {string}
 */
export const buildAggiornamento = () => {
    const { add, body } = createCanvas();

    // Titolo
    add(
        `<text class="title" x="30" y="44">MobJs — un aggiornamento nel tempo</text>`,
        `<text class="sub" x="30" y="66">Esempio: ${rich("`setState('items')`")} su uno scope con un repeat su items, un invalidate su items dentro l'item, bindProps e bindText che osservano items.</text>`,
        `<text class="sub" x="30" y="84">Le larghezze non sono tempi reali: mostrano l'ordine, i rami asincroni e chi aspetta chi. § = src/js/mob/mob-js/doc/ARCHITETTURA.md · I = invariante</text>`
    );

    // Legenda
    {
        const lx = 1290;
        const ly = 18;
        add(
            `<rect x="${lx}" y="${ly}" width="${W - 25 - lx}" height="78" rx="8" fill="#ffffff" stroke="#cbd5e1"/>`
        );
        /**
         * @type {[number, SegmentKind, string][]}
         */
        const swatches = [
            [lx + 14, 'sync', 'lavoro sincrono'],
            [lx + 170, 'work', `${BR} dopo un ramo asincrono`],
            [lx + 390, 'wait', 'in attesa di una coda'],
        ];
        for (const [x, kind, text] of swatches) {
            const { fill, stroke, dash } = SEGMENT[kind];
            const dashAttribute = dash ? ` stroke-dasharray="${dash}"` : '';
            add(
                `<rect x="${x}" y="${ly + 12}" width="34" height="18" rx="4" fill="${fill}" stroke="${stroke}"${dashAttribute}/>`,
                `<text class="l" x="${x + 42}" y="${ly + 25}">${text}</text>`
            );
        }
        add(
            `<rect x="${lx + 14}" y="${ly + 46}" width="34" height="8" rx="2" fill="#fecaca"/>`,
            `<text class="l" x="${lx + 56}" y="${ly + 55}">il modulo tiene la prop congelata</text>`,
            `<line x1="${lx + 290}" y1="${ly + 40}" x2="${lx + 290}" y2="${ly + 62}" stroke="#7c3aed" stroke-width="2" stroke-dasharray="5 4"/>`,
            `<text class="l" x="${lx + 300}" y="${ly + 55}">una coda si svuota: chi la attende riparte</text>`
        );
    }

    // Corsie
    for (const { key, title, sub } of LANES) {
        const y = laneY(key);
        add(
            `<rect class="lane" x="20" y="${y - 10}" width="${W - 40}" height="${ROW_H - 8}" rx="6"/>`,
            `<text class="t" x="34" y="${y + 16}">${rich(title)}</text>`,
            `<text class="ref" x="34" y="${y + 34}">${rich(sub)}</text>`
        );
    }

    // Assi: setState e code che si svuotano
    const top = ROW_TOP - 46;
    const bottom = ROW_TOP + LANES.length * ROW_H - 14;
    /**
     * @type {[number, string, string][]}
     */
    const axes = [
        [R, 'repeaterTick si svuota', '#7c3aed'],
        [I, 'invalidateTick si svuota', '#7c3aed'],
        [T, 'tick si svuota', '#0f172a'],
    ];
    for (const [x, label, color] of axes) {
        add(
            `<line x1="${x}" y1="${top + 6}" x2="${x}" y2="${bottom}" stroke="${color}" stroke-width="2" stroke-dasharray="5 4"/>`,
            `<text class="p" x="${x}" y="${top}" text-anchor="middle" fill="${color}">${label}</text>`
        );
    }
    add(
        `<line x1="${X0 - 10}" y1="${top + 6}" x2="${X0 - 10}" y2="${bottom}" stroke="#0f172a" stroke-width="2.5"/>`,
        `<text class="p" x="${X0 - 10}" y="${top}" text-anchor="middle">setState('items')</text>`,
        `<text class="hs" x="${X0 - 4}" y="${top - 24}">watcher sincroni (§7.4): tutti i rami partono qui</text>`
    );

    // repeat
    add(
        segment('repeat', X0, 370, [
            'guardia, code, freeze,',
            'dati allineati (I7)',
        ]),
        segment(
            'repeat',
            378,
            508,
            [`${BR} \`await\``, '`beforeUpdate`'],
            'work'
        ),
        segment(
            'repeat',
            516,
            650,
            ['`addWithKey` /', '`addWithoutKey` (sync)'],
            'sync'
        ),
        segment(
            'repeat',
            658,
            950,
            [
                `${BR} parse del contenitore (fasi A/B)`,
                "i nuovi leggono il proxi dell'item",
            ],
            'work'
        ),
        segment(
            'repeat',
            958,
            R - 10,
            [
                `${BR} \`useNextLoop\`: afterUpdate,`,
                'unfreeze, esce, initNested',
            ],
            'work'
        ),
        frozen('repeat', R - 10)
    );

    // invalidate nell'item
    add(
        segment('invalidate', X0, 370, ['entra in coda,', 'freeze']),
        segment(
            'invalidate',
            378,
            518,
            [`${BR} \`useNextLoop\` →`, '`await beforeUpdate`'],
            'work'
        ),
        segment(
            'invalidate',
            526,
            R - 10,
            [
                `${BR} \`await repeaterTick()\`: solo dentro un item (I7, INCOERENZA 66)`,
                'il proxi `current` legge `currentData`, aggiornato dal repeat',
            ],
            'wait'
        ),
        segment(
            'invalidate',
            R + 10,
            1300,
            ['distrugge annidati,', '`render` + contesto'],
            'sync'
        ),
        segment(
            'invalidate',
            1308,
            1420,
            [`${BR} parse del`, 'contenitore'],
            'work'
        ),
        segment(
            'invalidate',
            1428,
            I - 10,
            ['initNested, esce,', 'unfreeze, afterUpdate'],
            'work'
        ),
        frozen('invalidate', I - 10)
    );

    // bindProps
    add(
        segment('bindProps', X0, 330, ['entra', 'in `tick`'], 'sync'),
        segment(
            'bindProps',
            338,
            R - 10,
            [`${BR} \`await repeaterTick()\``],
            'wait'
        ),
        segment(
            'bindProps',
            R + 10,
            I - 10,
            [`${BR} \`await invalidateTick()\``],
            'wait'
        ),
        segment(
            'bindProps',
            I + 10,
            T - 10,
            [
                `${BR} \`useNextLoop\`: \`setStateById\``,
                'sul figlio → cascata, esce',
            ],
            'work'
        )
    );

    // bindText
    add(
        segment(
            'bindText',
            X0,
            R - 10,
            [`${BR} \`await repeaterTick()\``],
            'wait'
        ),
        segment(
            'bindText',
            R + 10,
            I - 10,
            [`${BR} \`await invalidateTick()\``],
            'wait'
        ),
        segment(
            'bindText',
            I + 10,
            T - 10,
            [`nodo vivo? ${BR} \`useNextLoop\``, '→ `useFrame`: scrive il DOM'],
            'work'
        ),
        segment(
            'bindText',
            T + 10,
            W - 30,
            ['DOM scritto', 'fuori da tick'],
            'free'
        )
    );

    // evento
    add(
        segment('events', X0, 330, ['click:', 'lock'], 'sync'),
        segment(
            'events',
            338,
            T - 10,
            [
                `${BR} \`await tick()\`: aspetta repeat, invalidate e la cascata dei bindProps`,
            ],
            'wait'
        ),
        segment(
            'events',
            T + 10,
            W - 30,
            ['callback,', 'lock rilasciato'],
            'work'
        )
    );

    // Ripartenze
    add(
        resume('invalidate', R),
        resume('bindProps', R),
        resume('bindText', R),
        resume('bindProps', I),
        resume('bindText', I),
        resume('events', T)
    );

    // Regole
    const ny = bottom + 40;
    add(
        header(
            30,
            ny,
            'REGOLE CHE QUESTO SCHEMA RENDE VISIBILI',
            '§7.2, §7.3, I9, I10'
        )
    );
    const notes = [
        {
            title: 'Si entra in coda subito',
            lines: [
                'ogni ramo entra nella sua coda prima del',
                'primo `await` ed esce in ogni percorso',
                '(uscite anticipate, `finally`). bindProps entra',
                'in `tick` prima di attendere le altre code:',
                'altrimenti `tick()` vedrebbe una coda vuota',
            ],
        },
        {
            title: 'Attese solo verso il basso',
            lines: [
                'repeat non attende nessuno; invalidate',
                "nell'item attende `repeaterTick`; i bind",
                'attendono entrambe. La coda dei repeat non',
                'attende mai quella degli invalidate: niente',
                'cicli, niente deadlock',
            ],
        },
        {
            title: 'Deadlock',
            lines: [
                'una funzione-componente renderizzata dentro',
                '"parse del contenitore" non deve fare',
                '`await tick()`: il repeat che la renderizza',
                'è in coda e aspetta lei. Si usa `onMount`',
            ],
        },
        {
            title: 'Freeze',
            lines: [
                'durante la barra rossa `setState`, `updateState`',
                'e proxi sulla prop osservata sono scartati:',
                'nello stesso tick vince il primo cambio.',
                '`emit` non passa dal freeze: un secondo',
                '`onUpdate` è fermato da `activeRepeatMap`.',
                'Ogni barra è un modulo che tiene la prop:',
                'stessa prop, resta congelata fino',
                "all'ultimo rilascio (contatore, §7.3)",
            ],
        },
        {
            title: 'Cosa non copre `tick`',
            lines: [
                'le scritture DOM di bindText, bindObject,',
                'bindEffect (`useFrame`) e il caricamento',
                'della rotta. Dopo `await tick()` lo stato e',
                'il DOM di repeat e invalidate sono stabili,',
                'il testo dei bind arriva al frame dopo',
            ],
        },
    ];
    const gap = 18;
    const nw = (W - 60 - (notes.length - 1) * gap) / notes.length;
    /**
     * @param {number} index
     */
    const noteX = (index) => 30 + index * (nw + gap);
    const noteH = Math.max(
        ...notes.map(
            (note, index) =>
                box({
                    x: noteX(index),
                    y: ny + 30,
                    w: nw,
                    kind: 'note',
                    ...note,
                }).h
        )
    );
    for (const [index, note] of notes.entries()) {
        add(
            box({
                x: noteX(index),
                y: ny + 30,
                w: nw,
                kind: 'note',
                minH: noteH,
                ...note,
            })
        );
    }

    return svgDocument({
        width: W,
        height: ny + 30 + noteH + 30,
        title: 'MobJs — un aggiornamento nel tempo',
        desc: "Dopo setState: rami asincroni di repeat, invalidate nell'item, bindProps, bindText e di un evento; quando ognuno è in coda, chi attende quale coda, quando la prop è congelata.",
        body: body(),
    });
};
