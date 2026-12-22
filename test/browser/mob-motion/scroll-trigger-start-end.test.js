/**
 * ScrollTrigger `start`/`end` e `dynamicStart`/`dynamicEnd`: a quale scroll inizia e finisce l'animazione, per tutte
 * le famiglie di valori (posizione, valore px/vh/vw con segno, aggiunte ±height/±halfHeight/±width/±halfWidth), in
 * verticale (scrollY della finestra) e in orizzontale (scrollX). Gira NEL BROWSER (viewport 1280×800).
 *
 * Valori attesi ricavati SOLO dalla doc (docs/data/mob-motion/scroll-trigger.json, "start/end", "dynamicStart"), non dal
 * codice:
 * - valore e aggiunta "sono sempre aggiunti dalla posizione scelta verso il centro dello schermo": il punto sullo
 *   schermo è a distanza d = valore + aggiunta dal lato indicato (top/left: d; bottom/right: schermo − d);
 * - "start bottom/right: inizia quando il top/left dell'elemento tocca il punto"; "start top/left: quando il
 *   bottom/right dell'elemento tocca il punto"; "il lato di start determina anche il riferimento di end";
 * - con start top/left la direzione di scroll è opposta: lo scroll di start è maggiore di quello di end;
 * - dynamicStart/dynamicEnd `{ position, value }` "funziona come l'equivalente in start/end" con valore in px.
 *
 * Misura: per ogni caso un elemento con `properties` x (verticale) o y (orizzontale) e `range: '100px'`; valore letto al
 * 25%, 50%, 75% dell'intervallo atteso. Tre punti sulla stessa retta fissano dove l'intervallo inizia e finisce.
 *
 * Spec e codice: mob-scroller.js (`#calcFixedLimit`, `#getFixedValue`), mob-scroller-utils.js. Lettura delle stringhe:
 * test/node/mob-motion/pure/scroller-start-end.test.js.
 */
import { MobScroll } from '@mobMotion';
import { test, ok, done } from '../../infra/browser-harness.js';
import { stage, scrollToY } from '../../infra/mob-motion-dom.js';

/** Geometria: viewport 1280×800; elemento 200 (asse dello scroll) × 300 (l'altro). */
const SCREEN = { vertical: 800, horizontal: 1280 };
const ITEM = { size: 200, cross: 300 };
/** Posizione dell'elemento sull'asse dello scroll. */
const OFFSET = { vertical: 2000, horizontal: 3000 };

const root = stage(
    '<div class="page" style="position:relative;width:6000px;height:6000px"></div>'
);
const page = /** @type {HTMLElement} */ (root.querySelector('.page'));

/** @param {'vertical' | 'horizontal'} direction */
const box = (direction) => {
    const el = document.createElement('div');
    // L'elemento è alto 200 e largo 300 in verticale, largo 200 e alto 300 in orizzontale (asse dello scroll = 200).
    el.style.cssText =
        direction === 'vertical'
            ? `position:absolute;top:${OFFSET.vertical}px;left:0;width:${ITEM.cross}px;height:${ITEM.size}px`
            : `position:absolute;top:100px;left:${OFFSET.horizontal}px;width:${ITEM.size}px;height:${ITEM.cross}px`;
    page.append(el);
    return el;
};

/**
 * Scroll atteso secondo la doc per una stringa start/end.
 *
 * @param {string} spec
 * @param {'vertical' | 'horizontal'} direction
 * @param {boolean} startFromTopLeft - Lato di start: top/left (riferimento bordo basso/destro dell'elemento).
 */
const expectedScroll = (spec, direction, startFromTopLeft) => {
    const screen = SCREEN[direction];
    const unit = screen / 100;
    // Altezza e larghezza reali dell'elemento (la doc: "height" e "width" dell'elemento).
    const height = direction === 'vertical' ? ITEM.size : ITEM.cross;
    const width = direction === 'vertical' ? ITEM.cross : ITEM.size;
    /** @type {Record<string, number>} */
    const additions = {
        '+height': height,
        '+halfheight': height / 2,
        '+width': width,
        '+halfwidth': width / 2,
        '-height': -height,
        '-halfheight': -height / 2,
        '-width': -width,
        '-halfwidth': -width / 2,
    };
    let side = 'bottom';
    let d = 0;
    for (const token of spec.split(' ').filter(Boolean)) {
        const lower = token.toLowerCase();
        if (['top', 'bottom', 'left', 'right'].includes(lower)) side = lower;
        else if (lower in additions) d += additions[lower];
        else if (lower.endsWith('px')) d += Number.parseFloat(lower);
        else d += Number.parseFloat(lower) * unit;
    }
    const pointOnScreen = side === 'top' || side === 'left' ? d : screen - d;
    const edge = startFromTopLeft ? ITEM.size : 0;
    return OFFSET[direction] + edge - pointOnScreen;
};

/**
 * @typedef {object} Case
 * @property {string} name
 * @property {'vertical' | 'horizontal'} direction
 * @property {Record<string, any>} options - start/end o dynamicStart/dynamicEnd.
 * @property {string} start - Equivalente stringa (per il valore atteso).
 * @property {string} end
 */

/** @type {Case[]} */
const cases = [
    // Verticale, start da bottom: riferimento = bordo alto dell'elemento.
    ['bottom', 'top'],
    ['bottom +100px', 'bottom +50vh'],
    ['bottom -100px', 'top'],
    ['bottom +height', 'top +halfHeight'],
    ['bottom -halfHeight', 'top -height'],
    ['bottom +width', 'top -width'],
    ['bottom +halfWidth', 'top -halfWidth'],
    ['bottom +25vh +height', 'top -10vh'],
    ['bottom', 'bottom +50vh -halfHeight'],
    ['+100px', '+50vh'],
    // Verticale, start da top: riferimento = bordo basso, direzione opposta.
    ['top', 'bottom'],
    ['top +100px', 'top +50vh'],
    ['top -height', 'bottom +halfHeight'],
    ['top +25vh', 'bottom -100px'],
].map(([start, end]) => ({
    name: `verticale: start '${start}', end '${end}'`,
    direction: /** @type {const} */ ('vertical'),
    options: { start, end },
    start,
    end,
}));

cases.push(
    {
        name: 'verticale: dynamicStart { bottom, 100 }, dynamicEnd { top, -200 }',
        direction: 'vertical',
        options: {
            dynamicStart: { position: 'bottom', value: () => 100 },
            dynamicEnd: { position: 'top', value: () => -200 },
        },
        start: 'bottom 100px',
        end: 'top -200px',
    },
    {
        name: 'verticale: dynamicStart { top, 100 }, dynamicEnd { bottom, 0 }',
        direction: 'vertical',
        options: {
            dynamicStart: { position: 'top', value: () => 100 },
            dynamicEnd: { position: 'bottom', value: () => 0 },
        },
        start: 'top 100px',
        end: 'bottom 0px',
    },
    ...[
        // Orizzontale, start da right: riferimento = bordo sinistro dell'elemento.
        ['right', 'left'],
        ['right +50vw', 'left +25vw'],
        ['right +width', 'left -halfWidth'],
        ['right +height', 'left'],
        // Orizzontale, start da left: riferimento = bordo destro, direzione opposta.
        ['left', 'right'],
        ['left +25vw', 'right +halfWidth'],
    ].map(([start, end]) => ({
        name: `orizzontale: start '${start}', end '${end}'`,
        direction: /** @type {const} */ ('horizontal'),
        options: { start, end },
        start,
        end,
    })),
    {
        name: 'orizzontale: dynamicStart { left, 100 }, dynamicEnd { right, 0 }',
        direction: 'horizontal',
        options: {
            dynamicStart: { position: 'left', value: () => 100 },
            dynamicEnd: { position: 'right', value: () => 0 },
        },
        start: 'left 100px',
        end: 'right 0px',
    }
);

/** @param {HTMLElement} el */
const readValue = (el) => {
    const match = el.style.transform.match(/translate[XY]\((-?[\d.]+)px\)/);
    return match ? Number(match[1]) : Number.NaN;
};

for (const { name, direction, options, start, end } of cases) {
    await test(name, async () => {
        const axis = direction === 'vertical' ? 'y' : 'x';
        await scrollToY(0, { axis: 'x' });
        await scrollToY(0, { axis: 'y' });
        const startFromTopLeft = /^(top|left)\b/i.test(
            start
                .split(' ')
                .find((t) => /^(top|bottom|left|right)$/i.test(t)) ?? ''
        );
        const from = expectedScroll(start, direction, startFromTopLeft);
        const to = expectedScroll(end, direction, startFromTopLeft);
        const el = box(direction);
        const instance = MobScroll.createScrollTrigger({
            item: el,
            direction,
            properties: direction === 'vertical' ? 'x' : 'y',
            range: '100px',
            ...options,
        });
        instance.init();

        /** @type {string[]} */
        const errors = [];
        for (const fraction of [0.25, 0.5, 0.75]) {
            const position = Math.round(from + (to - from) * fraction);
            await scrollToY(position, { axis });
            const value = readValue(el);
            if (!(Math.abs(value - fraction * 100) <= 0.5))
                errors.push(
                    `scroll ${position}: atteso ${fraction * 100}, letto ${Number.isNaN(value) ? `'${el.style.transform}'` : value}`
                );
        }
        instance.destroy();
        el.remove();
        ok(
            errors.length === 0,
            `intervallo atteso ${from} → ${to}; ${errors.join('; ')}`
        );
    });
}

await scrollToY(0, { axis: 'x' });
await scrollToY(0, { axis: 'y' });
done();
