/**
 * Micro-libreria per i diagrammi SVG di `doc/`: box con titolo, righe e badge (altezza automatica), frecce su
 * polilinee, pillole, rombi. Nessuna dipendenza. Il testo tra backtick (`codice`) va in monospace.
 *
 * Le larghezze del testo non vengono misurate: le righe vanno spezzate a mano e controllate a occhio sull'SVG
 * generato (vedi README.md).
 */

export const FONT =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
export const MONO =
    "ui-monospace, Menlo, Consolas, 'Liberation Mono', monospace";

/**
 * Ramo asincrono (await, useNextLoop, frame).
 */
export const BRANCH = '⇢';

/**
 * @typedef {'durable' | 'transit' | 'queue' | 'main' | 'event'} BadgeKind
 *
 * @typedef {'step'
 *     | 'entry'
 *     | 'phaseA'
 *     | 'phaseB'
 *     | 'update'
 *     | 'destroy'
 *     | 'durable'
 *     | 'transit'
 *     | 'queue'
 *     | 'main'
 *     | 'event'
 *     | 'note'} BoxKind
 *
 * @typedef {'sync' | 'async' | 'parse' | 'call' | 'loop' | 'track'} ArrowKind
 *
 * @typedef {[number, number]} Point
 *
 * @typedef {object} Shape
 * @property {string} svg
 * @property {number} x
 * @property {number} y
 * @property {number} w
 * @property {number} h
 *
 * @typedef {object} BoxParams
 * @property {number} x
 * @property {number} y
 * @property {number} w
 * @property {string} [title] - Testo con `codice` tra backtick.
 * @property {string} [ref] - Riferimento (§, I, V) allineato a destra.
 * @property {string[]} [lines] - Righe già spezzate.
 * @property {[string, BadgeKind][]} [badges] - Strutture globali lette o scritte.
 * @property {BoxKind} [kind]
 * @property {number} [minH] - Altezza minima (box allineati in riga).
 *
 * @typedef {Omit<BoxParams, 'x' | 'y' | 'w'>} BoxContent
 */

/**
 * @type {Record<BadgeKind, { fill: string; stroke: string; text: string }>}
 */
export const BADGE = {
    durable: { fill: '#dbeafe', stroke: '#2563eb', text: '#1e3a8a' },
    transit: { fill: '#ffedd5', stroke: '#ea580c', text: '#7c2d12' },
    queue: { fill: '#ede9fe', stroke: '#7c3aed', text: '#4c1d95' },
    main: { fill: '#dcfce7', stroke: '#16a34a', text: '#14532d' },
    event: { fill: '#f1f5f9', stroke: '#64748b', text: '#1e293b' },
};

/**
 * @type {Record<BoxKind, { fill: string; stroke: string }>}
 */
const BOX = {
    step: { fill: '#ffffff', stroke: '#475569' },
    entry: { fill: '#f8fafc', stroke: '#334155' },
    phaseA: { fill: '#fefce8', stroke: '#ca8a04' },
    phaseB: { fill: '#f0fdf4', stroke: '#16a34a' },
    update: { fill: '#faf5ff', stroke: '#7c3aed' },
    destroy: { fill: '#fef2f2', stroke: '#dc2626' },
    durable: { fill: '#eff6ff', stroke: '#2563eb' },
    transit: { fill: '#fff7ed', stroke: '#ea580c' },
    queue: { fill: '#f5f3ff', stroke: '#7c3aed' },
    main: { fill: '#f0fdf4', stroke: '#16a34a' },
    event: { fill: '#f8fafc', stroke: '#64748b' },
    note: { fill: '#ffffff', stroke: '#cbd5e1' },
};

/**
 * @type {Record<ArrowKind, string>}
 */
const ARROW_COLOR = {
    sync: '#334155',
    call: '#dc2626',
    async: '#7c3aed',
    parse: '#0369a1',
    loop: '#475569',
    track: '#16a34a',
};

const PAD = 10;
const TITLE = 14;
const LINE = 16;
const BADGE_H = 17;

/**
 * Larghezza approssimata di un testo monospace a 10.5px (Menlo).
 *
 * @param {string} text
 * @returns {number}
 */
export const badgeWidth = (text) => Math.ceil(text.length * 6.35 + 12);

/**
 * @param {string | number} value
 * @returns {string}
 */
export const esc = (value) =>
    String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');

/**
 * Testo con segmenti `codice` in monospace.
 *
 * @param {string} text
 * @returns {string}
 */
export const rich = (text) =>
    text
        .split('`')
        .map((part, index) =>
            index % 2 ? `<tspan class="m">${esc(part)}</tspan>` : esc(part)
        )
        .join('');

/**
 * Badge singolo.
 *
 * @param {number} x
 * @param {number} y
 * @param {string} text
 * @param {BadgeKind} kind
 * @returns {string}
 */
export const badge = (x, y, text, kind) => {
    const { fill, stroke, text: color } = BADGE[kind];
    const w = badgeWidth(text);
    return (
        `<rect x="${x}" y="${y}" width="${w}" height="${BADGE_H}" rx="8.5" fill="${fill}" stroke="${stroke}" stroke-width="1"/>` +
        `<text class="b" x="${x + w / 2}" y="${y + 12.2}" text-anchor="middle" fill="${color}">${esc(text)}</text>`
    );
};

/**
 * Box con altezza automatica: titolo (con riferimento § allineato a destra), righe, badge che vanno a capo.
 *
 * @param {BoxParams} params
 * @returns {Shape}
 */
export const box = ({
    x,
    y,
    w,
    title = '',
    ref = '',
    lines = [],
    badges = [],
    kind = 'step',
    minH = 0,
}) => {
    const { fill, stroke } = BOX[kind];
    const content = [];
    let cy = y + PAD;

    if (title) {
        content.push(
            `<text class="t" x="${x + PAD}" y="${cy + TITLE - 2}">${rich(title)}</text>`
        );
        if (ref)
            content.push(
                `<text class="ref" x="${x + w - PAD}" y="${cy + TITLE - 2}" text-anchor="end">${esc(ref)}</text>`
            );
        cy += TITLE + 6;
    }

    for (const line of lines) {
        content.push(
            `<text class="l" x="${x + PAD}" y="${cy + 12}">${rich(line)}</text>`
        );
        cy += LINE;
    }

    if (badges.length > 0) {
        cy += 4;
        let bx = x + PAD;
        for (const [text, badgeKind] of badges) {
            const bw = badgeWidth(text);
            if (bx + bw > x + w - PAD) {
                bx = x + PAD;
                cy += BADGE_H + 5;
            }
            content.push(badge(bx, cy, text, badgeKind));
            bx += bw + 5;
        }
        cy += BADGE_H;
    }

    const h = Math.max(cy + PAD - y, minH);
    const rect = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
    return { svg: `<g>${rect}${content.join('')}</g>`, x, y, w, h };
};

/**
 * Colonna di box impilati, dall'alto verso il basso.
 *
 * @param {{ x: number; y: number; w: number }} column - `y`: inizio del primo box.
 * @param {number} gap
 * @returns {{ add: (content: BoxContent) => Shape; skip: (height: number) => number; bottom: () => number }}
 */
export const createStack = ({ x, y: top, w }, gap) => {
    let y = top;

    return {
        add: (content) => {
            const shape = box({ x, y, w, ...content });
            y = shape.y + shape.h + gap;
            return shape;
        },
        skip: (height) => {
            const start = y;
            y += height + gap;
            return start;
        },
        bottom: () => y,
    };
};

/**
 * Punto di ancoraggio sul bordo di una forma.
 *
 * @param {Pick<Shape, 'x' | 'y' | 'w' | 'h'>} shape
 * @param {'top' | 'bottom' | 'left' | 'right'} side
 * @param {number} [t] - Posizione lungo il lato, da 0 a 1.
 * @returns {Point}
 */
export const at = ({ x, y, w, h }, side, t = 0.5) => {
    if (side === 'top') return [x + w * t, y];
    if (side === 'bottom') return [x + w * t, y + h];
    if (side === 'left') return [x, y + h * t];
    return [x + w, y + h * t];
};

/**
 * @param {Point[]} points
 * @returns {string}
 */
const pathData = (points) =>
    points
        .map(([px, py], index) => `${index ? 'L' : 'M'}${px},${py}`)
        .join(' ');

/**
 * Polilinea senza punta (tratto di un bus).
 *
 * @param {Point[]} points
 * @param {ArrowKind} [kind]
 * @returns {string}
 */
export const line = (points, kind = 'sync') =>
    `<path class="a ${kind}" d="${pathData(points)}"/>`;

/**
 * Freccia su una polilinea, con etichetta opzionale su un segmento.
 *
 * @param {Point[]} points
 * @param {object} [options]
 * @param {ArrowKind} [options.kind]
 * @param {string} [options.label]
 * @param {number} [options.seg] - Indice del segmento che porta l'etichetta.
 * @param {Point} [options.offset] - Spostamento dell'etichetta dal centro del segmento.
 * @param {'start' | 'middle' | 'end'} [options.anchor]
 * @returns {string}
 */
export const arrow = (
    points,
    {
        kind = 'sync',
        label = '',
        seg = 0,
        offset = [0, -5],
        anchor = 'middle',
    } = {}
) => {
    const path = `<path class="a ${kind}" d="${pathData(points)}" marker-end="url(#m-${kind})"/>`;
    if (!label) return path;

    const [ax, ay] = points[seg];
    const [bx, by] = points[seg + 1];
    const lx = (ax + bx) / 2 + offset[0];
    const ly = (ay + by) / 2 + offset[1];
    return `${path}<text class="al" x="${lx}" y="${ly}" text-anchor="${anchor}">${rich(label)}</text>`;
};

/**
 * Pillola tratteggiata: punto di attesa (`async`) o uscita (`exit`).
 *
 * @param {number} x
 * @param {number} y
 * @param {string} text
 * @param {'async' | 'exit'} [kind]
 * @returns {Shape}
 */
export const pill = (x, y, text, kind = 'async') => {
    const w = Math.ceil(text.length * 6.4 + 16);
    const color = kind === 'async' ? '#7c3aed' : '#dc2626';
    return {
        svg:
            `<rect x="${x}" y="${y}" width="${w}" height="20" rx="10" fill="#ffffff" stroke="${color}" stroke-width="1.3" stroke-dasharray="4 3"/>` +
            `<text class="p" x="${x + w / 2}" y="${y + 14}" text-anchor="middle" fill="${color}">${rich(text)}</text>`,
        x,
        y,
        w,
        h: 20,
    };
};

/**
 * Rombo di decisione.
 *
 * @param {number} cx
 * @param {number} cy
 * @param {number} w
 * @param {number} h
 * @param {string} text
 * @returns {Shape}
 */
export const diamond = (cx, cy, w, h, text) => ({
    svg:
        `<polygon points="${cx},${cy - h / 2} ${cx + w / 2},${cy} ${cx},${cy + h / 2} ${cx - w / 2},${cy}" fill="#ffffff" stroke="#475569" stroke-width="1.5"/>` +
        `<text class="l" x="${cx}" y="${cy + 4}" text-anchor="middle">${rich(text)}</text>`,
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
});

/**
 * Intestazione di sezione con sottotitolo.
 *
 * @param {number} x
 * @param {number} y
 * @param {string} text
 * @param {string} [sub]
 * @returns {string}
 */
export const header = (x, y, text, sub = '') =>
    `<text class="h" x="${x}" y="${y}">${rich(text)}</text>` +
    (sub ? `<text class="hs" x="${x}" y="${y + 16}">${rich(sub)}</text>` : '');

/**
 * Raccoglitore di elementi SVG.
 *
 * @returns {{ add: (...items: (string | Shape)[]) => void; body: () => string }}
 */
export const createCanvas = () => {
    /**
     * @type {string[]}
     */
    const parts = [];

    return {
        add: (...items) => {
            for (const item of items)
                parts.push(typeof item === 'string' ? item : item.svg);
        },
        body: () => parts.join('\n'),
    };
};

/**
 * Documento SVG completo: stili, marker delle frecce, sfondo bianco.
 *
 * @param {object} params
 * @param {number} params.width
 * @param {number} params.height
 * @param {string} params.title
 * @param {string} params.desc
 * @param {string} params.body
 * @returns {string}
 */
export const svgDocument = ({ width, height, title, desc, body }) => {
    const markers = Object.entries(ARROW_COLOR)
        .map(
            ([kind, color]) =>
                `<marker id="m-${kind}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${color}"/></marker>`
        )
        .join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">
<title id="title">${esc(title)}</title>
<desc id="desc">${esc(desc)}</desc>
<!-- Generato da doc/diagrams/build.js: non modificare a mano, modificare il generatore. -->
<defs>
<style>
text { font-family: ${FONT}; fill: #0f172a; }
.m { font-family: ${MONO}; font-size: 0.93em; }
.t { font-size: 13.5px; font-weight: 700; }
.ref { font-size: 11px; fill: #64748b; }
.l { font-size: 12px; }
.b { font-family: ${MONO}; font-size: 10.5px; }
.p { font-size: 11px; font-weight: 600; }
.h { font-size: 15px; font-weight: 800; letter-spacing: 0.04em; fill: #334155; }
.hs { font-size: 11.5px; fill: #64748b; }
.title { font-size: 22px; font-weight: 800; }
.sub { font-size: 12.5px; fill: #475569; }
.al { font-size: 11px; fill: #334155; paint-order: stroke; stroke: #ffffff; stroke-width: 4px; stroke-linejoin: round; }
.a { fill: none; stroke-width: 1.6; }
.a.sync { stroke: ${ARROW_COLOR.sync}; }
.a.call { stroke: ${ARROW_COLOR.call}; stroke-width: 1.3; }
.a.async { stroke: ${ARROW_COLOR.async}; stroke-dasharray: 7 4; }
.a.parse { stroke: ${ARROW_COLOR.parse}; stroke-dasharray: 2 3; stroke-width: 2; }
.a.loop { stroke: ${ARROW_COLOR.loop}; }
.a.track { stroke: ${ARROW_COLOR.track}; stroke-width: 2.2; }
.lane { fill: #f8fafc; stroke: #e2e8f0; }
</style>
<pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#f5f3ff"/><line x1="0" y1="0" x2="0" y2="8" stroke="#ddd6fe" stroke-width="3"/></pattern>
${markers}
</defs>
<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>
${body}
</svg>
`;
};
