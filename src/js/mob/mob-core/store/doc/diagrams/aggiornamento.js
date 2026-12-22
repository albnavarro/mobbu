/**
 * `doc/architettura-aggiornamento.svg`: un `set` nel tempo. Parte sincrona e loop successivi per watcher, `wait`,
 * computed, cascata e store collegati. Riferimenti § / I / V a `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    box,
    createCanvas,
    header,
    rich,
    svgDocument,
} from '../../../../mob-js/doc/diagrams/lib.js';

/**
 * @typedef {'set' | 'watch' | 'wait' | 'computed' | 'target' | 'cascade' | 'parent'} Lane
 *
 * @typedef {'sync' | 'work' | 'wait'} SegmentKind
 */

const W = 1780;
const X0 = 290;
const ROW_TOP = 200;
const ROW_H = 76;
const BAR_H = 46;

/**
 * Confini tra un loop e il successivo (posizioni sull'asse, non tempi reali).
 */
const L1 = 830;
const L2 = 1400;

/**
 * @type {{ key: Lane; title: string; sub: string }[]}
 */
const LANES = [
    { key: 'set', title: "`set('a', 1)`", sub: '§4 · scrittura' },
    { key: 'watch', title: "`watch('a')`", sub: '§5.1 · sincrono' },
    {
        key: 'wait',
        title: "`watch('a', …, { wait })`",
        sub: '§5.2 · `waitMap`',
    },
    {
        key: 'computed',
        title: '`d = a * 2`',
        sub: '§6.2 · `fireComputed`',
    },
    { key: 'target', title: "`watch('d')`", sub: '§5.1 · watcher del target' },
    {
        key: 'cascade',
        title: '`e = d + 1`',
        sub: '§6.3 · computed di un computed',
    },
    {
        key: 'parent',
        title: 'store collegato',
        sub: '§8 · computed che legge `a`',
    },
];

/**
 * @type {Record<SegmentKind, { fill: string; stroke: string; dash: string }>}
 */
const SEGMENT = {
    sync: { fill: '#ffffff', stroke: '#334155', dash: '' },
    work: { fill: '#faf5ff', stroke: '#7c3aed', dash: '' },
    wait: { fill: 'url(#hatch)', stroke: '#7c3aed', dash: '5 4' },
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
 * @param {SegmentKind} kind
 * @returns {string}
 */
const segment = (lane, x1, x2, lines, kind) => {
    const y = laneY(lane);
    const { fill, stroke, dash } = SEGMENT[kind];
    const dashAttribute = dash ? ` stroke-dasharray="${dash}"` : '';
    const ty = lines.length === 1 ? y + 28 : y + 20;
    const texts = lines.map(
        (text, index) =>
            `<text class="l" x="${(x1 + x2) / 2}" y="${ty + index * 15}" text-anchor="middle">${rich(text)}</text>`
    );
    return `<rect x="${x1}" y="${y}" width="${x2 - x1}" height="${BAR_H}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.4"${dashAttribute}/>${texts.join('')}`;
};

/**
 * Freccia verticale tra due corsie: una reazione sincrona.
 *
 * @param {Lane} from
 * @param {Lane} to
 * @param {number} x
 * @returns {string}
 */
const drop = (from, to, x) =>
    arrow([
        [x, laneY(from) + BAR_H],
        [x, laneY(to)],
    ]);

/**
 * Freccia che attraversa il confine di un loop.
 *
 * @param {Lane} lane
 * @param {number} x
 * @param {number} end
 * @returns {string}
 */
const resume = (lane, x, end) => {
    const y = laneY(lane) + BAR_H / 2;
    return arrow(
        [
            [x - 12, y],
            [end, y],
        ],
        { kind: 'async' }
    );
};

/**
 * @returns {string}
 */
export const buildAggiornamento = () => {
    const { add, body } = createCanvas();

    add(
        `<text class="title" x="30" y="44">MobStore — un aggiornamento nel tempo</text>`,
        `<text class="sub" x="30" y="66">${rich("Esempio: `set('a', 1)` su uno store con due watcher di `a`, un computed `d`, un computed `e` che dipende da `d`, e uno store che lo collega con `bindStore`.")}</text>`,
        `<text class="sub" x="30" y="84">Le larghezze non sono tempi reali: mostrano l'ordine. § = src/js/mob/mob-core/store/doc/ARCHITETTURA.md · I = invariante · V = comportamento voluto</text>`
    );

    // Legenda
    {
        const lx = 1200;
        const ly = 102;
        /**
         * @type {[number, SegmentKind, string][]}
         */
        const swatches = [
            [lx, 'sync', 'dentro `set`'],
            [lx + 150, 'work', 'in un loop successivo'],
            [lx + 350, 'wait', 'prenotato, in attesa'],
        ];
        for (const [x, kind, text] of swatches) {
            const { fill, stroke, dash } = SEGMENT[kind];
            const dashAttribute = dash ? ` stroke-dasharray="${dash}"` : '';
            add(
                `<rect x="${x}" y="${ly}" width="34" height="18" rx="4" fill="${fill}" stroke="${stroke}"${dashAttribute}/>`,
                `<text class="l" x="${x + 42}" y="${ly + 13}">${rich(text)}</text>`
            );
        }
    }

    // Corsie
    for (const { key, title, sub } of LANES) {
        const y = laneY(key);
        add(
            `<rect class="lane" x="20" y="${y - 9}" width="${W - 40}" height="${ROW_H - 10}" rx="6"/>`,
            `<text class="t" x="34" y="${y + 18}">${rich(title)}</text>`,
            `<text class="ref" x="34" y="${y + 36}">${rich(sub)}</text>`
        );
    }

    // Confini
    const top = ROW_TOP - 34;
    const bottom = ROW_TOP + LANES.length * ROW_H - 14;
    for (const x of [L1, L2]) {
        add(
            `<line x1="${x}" y1="${top + 8}" x2="${x}" y2="${bottom}" stroke="#7c3aed" stroke-width="2" stroke-dasharray="5 4"/>`,
            `<text class="p" x="${x}" y="${top}" text-anchor="middle" fill="#7c3aed">useNextLoop: setTimeout(0)</text>`
        );
    }
    add(
        `<line x1="${X0 - 12}" y1="${top + 8}" x2="${X0 - 12}" y2="${bottom}" stroke="#0f172a" stroke-width="2.5"/>`,
        `<text class="p" x="${X0 - 12}" y="${top}" text-anchor="middle">set</text>`,
        `<text class="hs" x="${(X0 + L1) / 2}" y="${top}" text-anchor="middle">sincrono</text>`,
        `<text class="hs" x="${(L1 + L2) / 2}" y="${top}" text-anchor="middle">loop 1</text>`,
        `<text class="hs" x="${(L2 + W) / 2}" y="${top}" text-anchor="middle">loop 2</text>`
    );

    // set
    add(
        segment(
            'set',
            X0,
            570,
            ['controlli, scrittura,', '`updateMainMap` (I5)'],
            'sync'
        ),
        segment('set', 730, L1 - 12, ['`set`', 'ritorna'], 'sync')
    );

    // watch
    add(
        segment(
            'watch',
            540,
            690,
            ['callback(1, 0, true)', '`d` è ancora vecchio'],
            'sync'
        ),
        drop('set', 'watch', 555)
    );

    // wait
    add(
        segment(
            'wait',
            480,
            L1 - 12,
            [
                'voce in `waitMap`: altri `set` aggiornano',
                'il valore, resta il primo vecchio',
            ],
            'wait'
        ),
        segment(
            'wait',
            L1 + 14,
            1010,
            ['callback una volta,', 'ultimo valore'],
            'work'
        ),
        resume('wait', L1, L1 + 14)
    );

    // computed d
    add(
        segment(
            'computed',
            668,
            L1 - 12,
            ['`a` in', '`computedPropsQueque`'],
            'wait'
        ),
        segment(
            'computed',
            1020,
            1190,
            ['calcola tutti i risultati,', 'poi li scrive (I7)'],
            'work'
        ),
        resume('computed', L1, 1020)
    );

    // target d
    add(
        segment(
            'target',
            1130,
            1290,
            ['callback(2, 0, true)', 'dentro `fireComputed`'],
            'work'
        ),
        drop('computed', 'target', 1160)
    );

    // cascata e
    add(
        segment(
            'cascade',
            1250,
            L2 - 12,
            ['`d` in coda', 'per il loop 2'],
            'wait'
        ),
        segment(
            'cascade',
            L2 + 14,
            1640,
            ['ricalcola `e`, poi i suoi watcher', 'un loop per livello'],
            'work'
        ),
        drop('target', 'cascade', 1270),
        resume('cascade', L2, L2 + 14)
    );

    // store collegato
    add(
        segment(
            'parent',
            715,
            L1 - 12,
            ['`a` nella coda', 'del parent'],
            'wait'
        ),
        segment('parent', 1300, L2 - 12, ['ricalcola', 'il suo'], 'work'),
        resume('parent', L1, 1300)
    );

    // Regole
    const ny = bottom + 40;
    add(
        header(
            30,
            ny,
            'REGOLE CHE QUESTO SCHEMA RENDE VISIBILI',
            '§5, §6, I5, I6, I7'
        )
    );
    const notes = [
        {
            title: 'Dentro un watcher sincrono',
            lines: [
                'lo store ha già il valore nuovo, i computed',
                'no: arrivano al loop dopo.',
                'Un `set` della stessa prop fa arrivare ai',
                'watcher successivi prima il secondo valore,',
                'poi il primo (V1)',
            ],
        },
        {
            title: 'Ordine nel loop',
            lines: [
                'unica coda per tutta la pagina, eseguita',
                "nell'ordine di prenotazione. Per un `set`:",
                '`wait`, computed propri, computed dei parent.',
                'Chi ha prenotato prima, per esempio con un',
                '`set` precedente, parte prima',
            ],
        },
        {
            title: 'Un ricalcolo per loop',
            lines: [
                'più dipendenze cambiate nello stesso loop:',
                'ogni computed gira una volta.',
                'Se dipende da `x` e da un computed di `x`',
                'gira due volte, in due loop: la prima con un',
                'valore intermedio (§6.3)',
            ],
        },
        {
            title: 'Le altre vie',
            lines: [
                '`emit`: stesso schema, senza scrittura, con',
                '`(valore, valore)`. `emitAsync`: attende i',
                'watcher in fila, salta i `wait`, poi i computed.',
                '`immediate`: un `emit` al loop 1.',
                '`emit: false`: solo la prima barra',
            ],
        },
        {
            title: 'Cosa ferma la catena',
            lines: [
                'risultato uguale: `skipEqual` non propaga.',
                'Target congelato: riprende allo sblocco (§6.4).',
                '`destroy`: le funzioni prenotate girano a',
                'vuoto (§10). `unsubscribe`: non ferma un',
                '`wait` già prenotato (§5.2)',
            ],
        },
    ];
    const gap = 18;
    const nw = (W - 60 - (notes.length - 1) * gap) / notes.length;
    const noteBoxes = notes.map((note, index) =>
        box({
            x: 30 + index * (nw + gap),
            y: ny + 30,
            w: nw,
            kind: 'note',
            ...note,
        })
    );
    add(...noteBoxes);

    return svgDocument({
        width: W,
        height: ny + 30 + Math.max(...noteBoxes.map(({ h }) => h)) + 30,
        title: 'MobStore — un aggiornamento nel tempo',
        desc: 'Dopo set: watcher sincroni, watcher con wait e computed al loop successivo, watcher del target, computed a cascata al secondo loop, computed di uno store collegato.',
        body: body(),
    });
};
