/**
 * `doc/architettura-frame.svg`: due frame nel tempo (rAF, next tick, rAF successivo) e la tabella "da dove chiamo,
 * quando gira". Riferimenti § / I / V a `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    box,
    createCanvas,
    header,
    rich,
    svgDocument,
} from '../../../../../mob-js/doc/diagrams/lib.js';

/**
 * @typedef {'counter' | 'frame' | 'index' | 'cache' | 'tick' | 'next'} Lane
 *
 * @typedef {'raf' | 'tick' | 'wait' | 'idle'} SegmentKind
 *
 * @typedef {'now' | 'tick' | 'next' | 'late' | 'wait'} CellKind
 */

const W = 1780;
const X0 = 290;
const ROW_TOP = 200;
const ROW_H = 70;
const BAR_H = 44;

/**
 * Confini sull'asse (posizioni, non tempi reali): fine del rAF N, inizio e fine del next tick, inizio e fine del rAF
 * N + 1.
 */
const RAF_END = 830;
const TICK_START = 900;
const TICK_END = 1190;
const RAF2_START = 1290;

/**
 * @type {{ key: Lane; title: string; sub: string }[]}
 */
const LANES = [
    { key: 'counter', title: '`currentFrame`', sub: '§9.1' },
    { key: 'frame', title: '① `useFrame`', sub: '§4.1 · `callback`' },
    {
        key: 'index',
        title: '② `useFrameIndex`',
        sub: '§9.2 · `indexCallbackMap`',
    },
    { key: 'cache', title: '③ `useCache`', sub: '§6 · `subscriberMap`' },
    { key: 'tick', title: '④ `useNextTick`', sub: '§4.2 · per priorità' },
    { key: 'next', title: '⑤ `useNextFrame`', sub: '§4.2' },
];

/**
 * @type {Record<SegmentKind, { fill: string; stroke: string; dash: string }>}
 */
const SEGMENT = {
    raf: { fill: '#f0fdf4', stroke: '#16a34a', dash: '' },
    tick: { fill: '#faf5ff', stroke: '#7c3aed', dash: '' },
    wait: { fill: 'url(#hatch)', stroke: '#7c3aed', dash: '5 4' },
    idle: { fill: '#ffffff', stroke: '#94a3b8', dash: '' },
};

/**
 * @type {Record<CellKind, { fill: string; text: string }>}
 */
const CELL = {
    now: { fill: '#dcfce7', text: '#14532d' },
    tick: { fill: '#ede9fe', text: '#4c1d95' },
    next: { fill: '#f8fafc', text: '#334155' },
    late: { fill: '#ffedd5', text: '#7c2d12' },
    wait: { fill: '#fee2e2', text: '#7f1d1d' },
};

/**
 * Tabella di `ARCHITETTURA.md` §5.2: una riga per punto di chiamata.
 *
 * @type {{ from: string; cells: [CellKind, string][] }[]}
 */
const MATRIX = [
    {
        from: 'callback di `useFrame`',
        cells: [
            ['now', 'N'],
            ['now', 'N'],
            ['now', 'N'],
            ['tick', 'tick di N'],
            ['next', 'N + 1'],
        ],
    },
    {
        from: 'callback di `useFrameIndex`',
        cells: [
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['now', 'N'],
            ['tick', 'tick di N'],
            ['next', 'N + 1'],
        ],
    },
    {
        from: 'callback della cache',
        cells: [
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['tick', 'tick di N'],
            ['next', 'N + 1'],
        ],
    },
    {
        from: 'tra il rAF e il next tick',
        cells: [
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['tick', 'tick di N'],
            ['next', 'N + 1'],
        ],
    },
    {
        from: 'callback di `useNextTick`',
        cells: [
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['tick', 'tick di N'],
            ['next', 'N + 1'],
        ],
    },
    {
        from: 'fuori dal giro, loop acceso',
        cells: [
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['next', 'N + 1'],
            ['tick', 'tick di N + 1'],
            ['late', 'N + 2'],
        ],
    },
    {
        from: 'loop fermo',
        cells: [
            ['next', 'N + 1, lo accende'],
            ['next', 'N + 1, lo accende'],
            ['wait', 'aspetta'],
            ['wait', 'aspetta'],
            ['wait', 'aspetta'],
        ],
    },
];

const MATRIX_HEAD = [
    '`useFrame(fn)`',
    '`useFrameIndex(fn, 0)`',
    '`update({ frame: 0 })`',
    '`useNextTick(fn)`',
    '`useNextFrame(fn)`',
];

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
    const ty = lines.length === 1 ? y + 27 : y + 19;
    const texts = lines.map(
        (text, index) =>
            `<text class="l" x="${(x1 + x2) / 2}" y="${ty + index * 15}" text-anchor="middle">${rich(text)}</text>`
    );
    return `<rect x="${x1}" y="${y}" width="${x2 - x1}" height="${BAR_H}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.4"${dashAttribute}/>${texts.join('')}`;
};

/**
 * Passaggio da una corsia alla successiva nello stesso frame.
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
 * @returns {string}
 */
export const buildFrame = () => {
    const { add, body } = createCanvas();

    add(
        `<text class="title" x="30" y="44">Raf-utils — un frame nel tempo</text>`,
        `<text class="sub" x="30" y="66">Il frame N, il suo next tick e il frame N + 1, con deferredNextTick attivo (default).</text>`,
        `<text class="sub" x="30" y="84">Le larghezze non sono tempi reali: mostrano l'ordine. § = raf-utils/doc/ARCHITETTURA.md · I = invariante · V = comportamento voluto</text>`
    );

    // Legenda
    {
        const ly = 102;
        /**
         * @type {[number, SegmentKind, string][]}
         */
        const swatches = [
            [1090, 'raf', 'dentro il rAF'],
            [1245, 'tick', 'next tick'],
            [1385, 'wait', 'in attesa'],
        ];
        for (const [x, kind, text] of swatches) {
            const { fill, stroke, dash } = SEGMENT[kind];
            const dashAttribute = dash ? ` stroke-dasharray="${dash}"` : '';
            add(
                `<rect x="${x}" y="${ly}" width="34" height="18" rx="4" fill="${fill}" stroke="${stroke}"${dashAttribute}/>`,
                `<text class="l" x="${x + 42}" y="${ly + 13}">${text}</text>`
            );
        }
    }

    // Corsie
    for (const { key, title, sub } of LANES) {
        const y = laneY(key);
        add(
            `<rect class="lane" x="20" y="${y - 8}" width="${W - 40}" height="${ROW_H - 10}" rx="6"/>`,
            `<text class="t" x="34" y="${y + 18}">${rich(title)}</text>`,
            `<text class="ref" x="34" y="${y + 36}">${rich(sub)}</text>`
        );
    }

    // Confini
    const top = ROW_TOP - 34;
    const bottom = ROW_TOP + LANES.length * ROW_H - 12;
    /**
     * @type {[number, string, string][]}
     */
    const limits = [
        [X0 - 12, 'rAF N', '#0f172a'],
        [TICK_START - 12, 'setTimeout(0)', '#7c3aed'],
        [RAF2_START - 12, 'rAF N + 1', '#0f172a'],
    ];
    for (const [x, text, color] of limits) {
        add(
            `<line x1="${x}" y1="${top + 8}" x2="${x}" y2="${bottom}" stroke="${color}" stroke-width="2"/>`,
            `<text class="p" x="${x}" y="${top}" text-anchor="middle" fill="${color}">${text}</text>`
        );
    }
    add(
        `<text class="hs" x="${(X0 + RAF_END) / 2}" y="${top}" text-anchor="middle">render: scrivere nel DOM</text>`,
        `<text class="hs" x="${(TICK_START + TICK_END) / 2 + 20}" y="${top}" text-anchor="middle">nextTickFn: leggere, calcolare</text>`,
        `<text class="hs" x="${(RAF2_START + W) / 2}" y="${top}" text-anchor="middle">di nuovo render</text>`
    );

    // Contatore
    add(
        segment('counter', X0, 760, ['vale `N`'], 'idle'),
        segment(
            'counter',
            764,
            1640,
            ['vale `N + 1`: anche il next tick di `N` lo vede già aumentato'],
            'idle'
        ),
        segment('counter', 1644, W - 34, ['`N + 2`'], 'idle')
    );

    // Frame N
    add(
        segment('frame', X0, 470, ['esegue la lista,', 'poi la svuota'], 'raf'),
        segment('index', 430, 610, ['chiave `N`', '`firedFrame = N`'], 'raf'),
        segment('cache', 570, 760, ['chiave `N`', '`firedFrame = N`'], 'raf'),
        drop('frame', 'index', 450),
        drop('index', 'cache', 590)
    );

    // Next tick
    add(
        segment(
            'tick',
            X0,
            TICK_START - 18,
            [
                'le funzioni aggiunte in qualunque punto del frame N',
                'aspettano qui, in `useNextLoop`',
            ],
            'wait'
        ),
        segment(
            'tick',
            TICK_START,
            1070,
            ['ordina ed esegue', '`{ time, fps, delta }` di N'],
            'tick'
        ),
        segment(
            'next',
            X0,
            TICK_START - 18,
            [
                'le funzioni aggiunte durante il frame N o il suo next tick',
                'restano qui fino al punto ⑤',
            ],
            'wait'
        ),
        segment(
            'next',
            1030,
            TICK_END,
            ['passa in `callback`,', 'altro lavoro? rAF'],
            'tick'
        ),
        drop('tick', 'next', 1050)
    );

    // Frame N + 1
    add(
        segment(
            'frame',
            RAF2_START,
            1460,
            ['prima `useFrame`,', 'poi `useNextFrame`'],
            'raf'
        ),
        segment('index', 1420, 1550, ['chiave', '`N + 1`'], 'raf'),
        segment('cache', 1510, 1640, ['chiave', '`N + 1`'], 'raf'),
        drop('frame', 'index', 1440),
        drop('index', 'cache', 1530),
        arrow(
            [
                [TICK_END, laneY('next') + BAR_H / 2],
                [RAF2_START - 50, laneY('next') + BAR_H / 2],
                [RAF2_START - 50, laneY('frame') + BAR_H / 2],
                [RAF2_START, laneY('frame') + BAR_H / 2],
            ],
            { kind: 'async' }
        )
    );

    // Tabella
    const my = bottom + 44;
    add(
        header(
            30,
            my,
            'DA DOVE CHIAMO, QUANDO GIRA',
            '§5.2 · N = frame in corso; nelle ultime due righe, ultimo frame eseguito'
        )
    );
    const headY = my + 34;
    const rowH = 32;
    const labelW = 250;
    const cellW = (W - 60 - labelW) / MATRIX_HEAD.length;
    for (const [index, text] of MATRIX_HEAD.entries()) {
        add(
            `<text class="t" x="${30 + labelW + (index + 0.5) * cellW}" y="${headY + 14}" text-anchor="middle">${rich(text)}</text>`
        );
    }
    for (const [row, { from, cells }] of MATRIX.entries()) {
        const y = headY + 26 + row * rowH;
        add(
            `<text class="l" x="34" y="${y + 19}">${rich(from)}</text>`,
            ...cells.map(([kind, text], index) => {
                const x = 30 + labelW + index * cellW;
                const { fill, text: color } = CELL[kind];
                return (
                    `<rect x="${x + 2}" y="${y + 2}" width="${cellW - 4}" height="${rowH - 4}" rx="4" fill="${fill}" stroke="#e2e8f0"/>` +
                    `<text class="l" x="${x + cellW / 2}" y="${y + 20}" text-anchor="middle" style="fill:${color}">${text}</text>`
                );
            })
        );
    }

    // Regole
    const ny = headY + 26 + MATRIX.length * rowH + 40;
    add(
        header(
            30,
            ny,
            'REGOLE CHE QUESTO SCHEMA RENDE VISIBILI',
            'I1, I2, I5, I6'
        )
    );
    const notes = [
        {
            title: 'Subito, nella stessa lista',
            lines: [
                '`useFrame` dentro `useFrame`, `useNextTick`',
                'dentro `useNextTick`: girano in fondo alla',
                'lista in corso. Chi si richiama così blocca la',
                'pagina: per un ciclo serve `useNextFrame`',
                '(V3)',
            ],
        },
        {
            title: 'Il segnalibro',
            lines: [
                'durante ② e ③ il contatore vale ancora N, ma',
                'la chiave N è già eseguita: una voce nuova con',
                '`frame: 0` va a N + 1. Da ② verso ③ invece',
                'arriva in tempo (§9.2)',
            ],
        },
        {
            title: 'Con n > 0',
            lines: [
                'la chiave è `currentFrame + n`.',
                '`useFrameIndex(fn, 2)`: N + 2 se chiamata',
                'durante `render`, N + 3 se chiamata nel next',
                'tick, perché il contatore è già avanzato',
            ],
        },
        {
            title: 'Un solo giro alla volta',
            lines: [
                '`isFrameRunning` è vero dal rAF fino alla fine',
                'di ⑤: una `useFrame` nel mezzo si mette in',
                'coda e non chiede un secondo rAF (I1).',
                'Se una funzione lancia il giro riprende al loop',
                'dopo, con lo stesso N (§4.4, I11)',
            ],
        },
        {
            title: '`deferredNextTick: false`',
            lines: [
                'niente `setTimeout`: ④ e ⑤ girano in fondo',
                'allo stesso rAF, prima dei microtask.',
                "L'ordine delle code non cambia (§4.3)",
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
        title: 'Raf-utils — un frame nel tempo',
        desc: 'Ordine delle code dentro il frame N, next tick in un setTimeout, frame N + 1, e tabella del frame in cui gira una funzione a seconda del punto da cui è messa in coda.',
        body: body(),
    });
};
