/**
 * `doc/architettura-tempo.svg`: come il timestamp del browser diventa `time`, `fps` e segnali di calo. Riferimenti § /
 * I / V a `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    at,
    box,
    createCanvas,
    header,
    rich,
    svgDocument,
} from '../../../../../mob-js/doc/diagrams/lib.js';

/**
 * @import { BoxContent, Shape } from '../../../../../mob-js/doc/diagrams/lib.js'
 */

/**
 * - `run`: il tempo del loop scorre come quello reale.
 * - `lag`: un frame lungo, contato come un frame nominale.
 * - `stop`: loop fermo o tab nascosta, non conta.
 *
 * @typedef {'run' | 'lag' | 'stop'} SpanKind
 */

const W = 1780;

/**
 * @type {Record<SpanKind, { fill: string; stroke: string; dash: string }>}
 */
const SPAN = {
    run: { fill: '#f0fdf4', stroke: '#16a34a', dash: '' },
    lag: { fill: '#fef2f2', stroke: '#dc2626', dash: '' },
    stop: { fill: '#f8fafc', stroke: '#94a3b8', dash: '5 4' },
};

/**
 * Esempio di sessione: durata reale e durata nel tempo del loop, in ms.
 *
 * @type {{ kind: SpanKind; real: number; loop: number; label: string }[]}
 */
const SESSION = [
    { kind: 'stop', real: 500, loop: 0, label: 'prima del primo frame' },
    { kind: 'run', real: 1000, loop: 1000, label: 'loop acceso' },
    { kind: 'lag', real: 600, loop: 17, label: 'blocco di 600ms' },
    { kind: 'run', real: 900, loop: 900, label: 'loop acceso' },
    { kind: 'stop', real: 900, loop: 0, label: 'loop fermo' },
    { kind: 'run', real: 1100, loop: 1100, label: 'loop acceso' },
];

/**
 * @returns {string}
 */
export const buildTempo = () => {
    const { add, body } = createCanvas();

    add(
        `<text class="title" x="30" y="44">Raf-utils — tempo, fps, segnali di calo</text>`,
        `<text class="sub" x="30" y="66">Cosa succede all'inizio di ogni render, prima delle code.</text>`,
        `<text class="sub" x="30" y="84">§ = raf-utils/doc/ARCHITETTURA.md · I = invariante (§11) · V = comportamento voluto (§14)</text>`
    );

    // 1. Casi
    add(
        header(
            30,
            128,
            '1 · CHE TIPO DI FRAME È',
            '§7 · `timeElapsed` = timestamp - `rawTime`, durata reale dal frame precedente'
        )
    );
    const colW = 560;
    const gap = (W - 60 - colW * 3) / 2;
    /**
     * @type {BoxContent[]}
     */
    const cases = [
        {
            kind: 'event',
            title: 'Ripartenza: `isStopped`',
            ref: '§3.2 · §3.3',
            lines: [
                'primo frame, loop che era fermo, tab nascosta',
                '`time`: + 0; `delta`: un frame nominale, `1000 / fps`',
                '`fps`: riparte da `instantFps`, contatori azzerati',
                '`realFps`: finestra svuotata, nessun segnale per 10 frame',
            ],
        },
        {
            kind: 'phaseB',
            title: 'Frame normale: fino a 100ms',
            ref: 'I9',
            lines: [
                '`time`: + durata reale; `delta`: durata reale',
                '`fps`: conta il frame; media ogni secondo di `time`',
                '`realFps`: la durata entra nella finestra di 10 frame',
                'nei primi 2 secondi la finestra resta vuota',
            ],
        },
        {
            kind: 'destroy',
            title: 'Interruzione: oltre 100ms',
            ref: 'I9 · §8.3',
            lines: [
                'main thread bloccato, cambio di workspace, ritorno alla tab',
                '`time` e `delta`: un frame nominale, `round(1000 / fps)`; il resto è perso',
                '`fps`: conta come un frame, la media non se ne accorge',
                '`realFps`: non entra nella finestra, nessun segnale',
            ],
        },
    ];
    const caseBoxes = cases.map((content, index) =>
        box({
            x: 30 + index * (colW + gap),
            y: 160,
            w: colW,
            ...content,
        })
    );
    add(...caseBoxes);
    const caseBottom = Math.max(...caseBoxes.map(({ y, h }) => y + h));
    add(
        box({
            x: 30,
            y: caseBottom + 16,
            w: W - 60,
            kind: 'note',
            title: 'Ritorno alla tab',
            ref: '§3.3',
            lines: [
                'Se `visibilitychange` (visible) arriva prima del primo frame, `isStopped` è già falso: il frame passa dalla terza colonna e non dalla prima. Il risultato è lo stesso: tempo assorbito, nessun segnale. Il cambio di workspace non manda eventi e passa sempre da lì.',
            ],
        })
    );

    // 2. Tempo reale e tempo del loop
    const ty = caseBottom + 130;
    add(
        header(
            30,
            ty,
            '2 · TEMPO REALE E TEMPO DEL LOOP',
            '§7 · il tempo perso non si recupera: nessuna rincorsa dopo un blocco'
        )
    );
    {
        const x0 = 220;
        const total = SESSION.reduce((sum, { real }) => sum + real, 0);
        const scale = (W - 40 - x0) / total;
        const realY = ty + 44;
        const loopY = realY + 104;
        const h = 36;
        add(
            `<text class="t" x="30" y="${realY + 22}">orologio</text>`,
            `<text class="t" x="30" y="${loopY + 16}">${rich('`time`')}</text>`,
            `<text class="ref" x="30" y="${loopY + 32}">tempo del loop</text>`
        );

        let real = 0;
        let loop = 0;
        for (const span of SESSION) {
            const { fill, stroke, dash } = SPAN[span.kind];
            const dashAttribute = dash ? ` stroke-dasharray="${dash}"` : '';
            const rx = x0 + real * scale;
            const rw = span.real * scale;
            const lx = x0 + loop * scale;
            const lw = Math.max(span.loop * scale, 3);
            add(
                `<rect x="${rx}" y="${realY}" width="${rw}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="1.4"${dashAttribute}/>`,
                `<text class="l" x="${rx + rw / 2}" y="${realY + 22}" text-anchor="middle">${span.label}</text>`
            );
            if (span.kind === 'run') {
                add(
                    `<polygon points="${rx},${realY + h} ${rx + rw},${realY + h} ${lx + lw},${loopY} ${lx},${loopY}" fill="#16a34a" fill-opacity="0.07"/>`,
                    `<rect x="${lx}" y="${loopY}" width="${lw}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>`,
                    `<text class="l" x="${lx + lw / 2}" y="${loopY + 22}" text-anchor="middle">+ ${span.loop}ms</text>`
                );
            } else {
                add(
                    `<line x1="${rx + rw / 2}" y1="${realY + h}" x2="${lx}" y2="${loopY}" stroke="${stroke}" stroke-width="1.3" stroke-dasharray="4 3"/>`,
                    `<text class="al" x="${lx}" y="${loopY + h + 16}" text-anchor="middle">+ ${span.loop}ms</text>`
                );
            }
            real += span.real;
            loop += span.loop;
        }
    }

    // 3. I quattro fps
    const fy = ty + 268;
    add(
        header(
            30,
            fy,
            '3 · QUATTRO VALORI DI FPS',
            '§8 · ognuno con un compito diverso'
        )
    );
    const fw = 330;
    const fgap = (W - 60 - fw * 4) / 3;
    /**
     * @type {BoxContent[]}
     */
    const values = [
        {
            kind: 'main',
            title: '`instantFps`',
            ref: '§8.1',
            lines: [
                '`loadFps`: una catena di rAF propria',
                '10 frame scartati, almeno 400ms',
                'e 20 campioni; mai sotto 60',
                "una volta sola, all'import",
            ],
            badges: [['eventStore', 'main']],
        },
        {
            kind: 'durable',
            title: '`fps`',
            ref: '§8.2',
            lines: [
                'a ogni ripartenza: `instantFps`',
                'poi la media di ogni secondo',
                'nei primi 2 secondi: `instantFps`,',
                'che vale 60 finché non è misurato',
            ],
            badges: [['handle-frame', 'durable']],
        },
        {
            kind: 'durable',
            title: '`maxFps`',
            ref: '§8.3 · V1',
            lines: [
                'riferimento: il valore più alto',
                'raggiunto da `fps`, mai sotto 60;',
                'non scende, il calo ha la',
                'precedenza sul cambio di schermo',
            ],
            badges: [['handle-frame', 'durable']],
        },
        {
            kind: 'durable',
            title: '`realFps`',
            ref: '§8.3',
            lines: [
                'media delle durate reali degli',
                'ultimi 10 frame, interruzioni escluse;',
                'il più lungo conta quanto il',
                'secondo più lungo',
            ],
            badges: [['frameDurations', 'durable']],
        },
    ];
    const valueBoxes = values.map((content, index) =>
        box({
            x: 30 + index * (fw + fgap),
            y: fy + 32,
            w: fw,
            minH: 136,
            ...content,
        })
    );
    add(...valueBoxes);
    const [v1, v2, v3, v4] = valueBoxes;
    add(
        arrow([at(v1, 'right'), at(v2, 'left')], { label: 'valore iniziale' }),
        arrow([at(v2, 'right'), at(v3, 'left')], { label: 'media di 1s' })
    );

    // Consumatori
    const uy = fy + 32 + Math.max(...valueBoxes.map(({ h }) => h)) + 56;
    /**
     * @param {number} x
     * @param {number} w
     * @param {BoxContent} content
     * @returns {Shape}
     */
    const user = (x, w, content) => box({ x, y: uy, w, ...content });
    const u1 = user(v1.x, fw, {
        kind: 'note',
        title: 'Stagger',
        ref: '§8',
        lines: [
            '`each` scalato sugli fps, una volta',
            'il tween attende `useFps()`',
        ],
    });
    const u2 = user(v2.x, fw, {
        kind: 'note',
        title: 'Frame nominale · `getFps()`',
        ref: '§7.1',
        lines: [
            'in ritardo fino a un secondo: spring',
            'e lerp avanzano invece di `delta`',
        ],
    });
    const u3 = user(v3.x, v4.x + v4.w - v3.x, {
        kind: 'update',
        title: '`shouldMakeSomething` · `mustMakeSomething`',
        ref: '§8.3',
        lines: [
            '`realFps` sotto 4/5 di `maxFps`: lo scroller arrotonda, lo smooth scroller mette `will-change`',
            '`realFps` sotto 3/5 di `maxFps`: lo scroller mette `will-change`. Alzati per 4 secondi',
        ],
    });
    add(
        u1,
        u2,
        u3,
        arrow([at(v1, 'bottom'), at(u1, 'top')]),
        arrow([at(v2, 'bottom'), at(u2, 'top')]),
        arrow([at(v3, 'bottom'), [v3.x + v3.w / 2, uy]], {
            label: 'soglia',
            offset: [10, 4],
            anchor: 'start',
        }),
        arrow([at(v4, 'bottom'), [v4.x + v4.w / 2, uy]], {
            label: 'misura',
            offset: [10, 4],
            anchor: 'start',
        })
    );

    return svgDocument({
        width: W,
        height: Math.max(...[u1, u2, u3].map(({ y, h }) => y + h)) + 30,
        title: 'Raf-utils — tempo, fps, segnali di calo',
        desc: 'I tre tipi di frame e il loro effetto su time, fps e realFps; confronto tra tempo reale e tempo del loop; i quattro valori di fps e chi li usa.',
        body: body(),
    });
};
