/**
 * `doc/architettura-bind.svg`: vita di un bind (bindText, bindObject, bindEffect), dal render allo scollegamento. Cosa
 * osserva, quando ridisegna, il ciclo disegno → letture → nuovi watcher, le due uscite. Riferimenti § / I / V a
 * `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    at,
    box,
    BRANCH,
    createCanvas,
    createStack,
    diamond,
    header,
    line,
    svgDocument,
} from './lib.js';

/**
 * @import { ArrowKind, BoxParams } from './lib.js'
 */

const W = 1890;
const TOP = 170;
const GAP = 26;
const BR = BRANCH;
const COL = {
    A: { x: 30, y: TOP, w: 380 },
    B: { x: 460, y: TOP, w: 390 },
    C: { x: 915, y: TOP + 86, w: 380 },
    D: { x: 1410, y: TOP, w: 420 },
};

/**
 * Bordo del gruppo `createBindWatcher` intorno alla colonna C.
 */
const GROUP_PAD = 14;
const GROUP_HEAD = 40;

/**
 * @returns {string}
 */
export const buildBind = () => {
    const { add, body } = createCanvas();

    // Titolo e legenda
    add(
        `<text class="title" x="30" y="44">MobJs — la vita di un bind</text>`,
        `<text class="sub" x="30" y="66">bindText, bindObject, bindEffect: tre modi di disegnare, un solo meccanismo (modules/bind-watcher).</text>`,
        `<text class="sub" x="30" y="84">§ = sezione di src/js/mob/mob-js/doc/ARCHITETTURA.md · I = invariante (§10) · V = comportamento voluto (§13)</text>`
    );
    {
        const lx = 1010;
        const ly = 18;
        add(
            `<rect x="${lx}" y="${ly}" width="${W - 25 - lx}" height="70" rx="8" fill="#ffffff" stroke="#cbd5e1"/>`
        );

        /**
         * @type {[number, number, ArrowKind, string][]}
         */
        const arrows = [
            [lx + 14, ly + 22, 'sync', 'sincrono'],
            [
                lx + 330,
                ly + 22,
                'async',
                `${BR} ramo asincrono (await, useNextLoop, frame)`,
            ],
            [
                lx + 14,
                ly + 48,
                'track',
                'ciclo: ogni disegno può aggiungere watcher',
            ],
            [lx + 330, ly + 48, 'call', 'il bind si scollega, per sempre'],
        ];
        for (const [x, y, kind, text] of arrows) {
            add(
                arrow(
                    [
                        [x, y],
                        [x + 34, y],
                    ],
                    { kind }
                ),
                `<text class="l" x="${x + 42}" y="${y + 4}">${text}</text>`
            );
        }
    }

    // Intestazioni di colonna
    add(
        header(
            COL.A.x,
            138,
            '1 · RENDER — FASE A',
            '§5.1 · dentro la funzione-componente, sincrono'
        ),
        header(
            COL.B.x,
            138,
            '2 · NASCITA — FASE B',
            '§3.3, §5.7 · a fine parse, il nodo è nel DOM'
        ),
        header(COL.C.x - GROUP_PAD, 138, '3 · COSA OSSERVA', '§6 · I14'),
        header(
            COL.D.x,
            138,
            '4 · AGGIORNAMENTO',
            '§6, §7.2 · fuori da `tick` (§7.4)'
        )
    );

    // Colonna A: render
    const renders = createStack(COL.A, GAP);
    const a1 = renders.add({
        kind: 'phaseA',
        title: '`bindText` · `bindObject`',
        ref: 'I5',
        lines: [
            'disegnano SUBITO: segnaposto + output',
            "salvano l'output (`initialRender`) e `render`",
            'nessun watcher, nessuna lettura tracciata',
        ],
        badges: [
            ['bind*ToInitializeMap', 'transit'],
            ['bind*PlaceholderMap', 'transit'],
        ],
    });

    // Colonna B: nascita
    const births = createStack(COL.B, GAP);
    const b1 = births.add({
        kind: 'phaseB',
        title: '`createContentBind`',
        ref: '§5.7',
        lines: [
            'da `switchBindTextMap` / `switchBindObjectMap`',
            'nodo = genitore del segnaposto, che viene rimosso',
            'rilegge con `render(track)`: prime letture tracciate',
            'output ≠ `initialRender` → stato perso: `update`',
        ],
    });

    // Seconda riga di A e B allineata: bindEffect
    const rowY = Math.max(renders.bottom(), births.bottom()) + 60;
    const a2 = box({
        ...COL.A,
        y: rowY,
        kind: 'phaseA',
        title: '`bindEffect`',
        ref: 'I5',
        lines: [
            'non disegna: mette solo un id come attributo',
            'salva `{ observe, toggle* }`, uno o un array',
        ],
        badges: [['bindEffectMap', 'transit']],
    });
    const b2 = box({
        ...COL.B,
        y: rowY,
        kind: 'phaseB',
        title: '`watchBindEffect`',
        ref: '§5.7',
        lines: [
            'da `applyBindEffect` / `…FromComponent`',
            "un bind indipendente per ogni oggetto dell'array",
            `\`firstDraw\`: ${BR} \`useFrame\`, disegna sempre una`,
            'volta, anche se non legge nulla',
        ],
    });
    add(a1, a2, b1, b2);
    add(
        arrow([
            [a1.x + a1.w, a1.y + 50],
            [b1.x, a1.y + 50],
        ]),
        arrow([
            [a2.x + a2.w, a2.y + 50],
            [b2.x, a2.y + 50],
        ])
    );

    // Colonna C: cosa osserva
    const sources = createStack(COL.C, 14);
    const c1 = sources.add({
        title: '① dichiarate',
        lines: [
            'gli `observe` espliciti',
            '`bindText`: prima prop di ogni chiave (`a.b` → `a`)',
        ],
    });
    const c2 = sources.add({
        title: '② lette mentre disegna · `track`',
        lines: [
            '`bindObject` e `bindEffect`, dove `observe` manca',
            'rilevate a OGNI disegno: le nuove si aggiungono,',
            'le vecchie restano',
        ],
    });
    const c3 = sources.add({
        title: '③ delle liste che contengono il nodo',
        lines: [
            'sempre, anche se il bind non le legge: servono',
            'a scollegarlo quando la lista toglie il nodo',
            '`getEnclosingObserved` risale fino alla radice',
            'dello scope; le altre liste non contano',
        ],
        badges: [
            ['moduleContainers', 'durable'],
            ['*InstancesMap', 'durable'],
        ],
    });
    const group = {
        x: COL.C.x - GROUP_PAD,
        y: COL.C.y - GROUP_HEAD,
        w: COL.C.w + GROUP_PAD * 2,
        h: c3.y + c3.h + GROUP_PAD - (COL.C.y - GROUP_HEAD),
    };
    add(
        `<rect x="${group.x}" y="${group.y}" width="${group.w}" height="${group.h}" rx="10" fill="#f0fdf4" stroke="#16a34a" stroke-width="1.5"/>`,
        `<text class="t" x="${group.x + GROUP_PAD}" y="${group.y + 18}"><tspan class="m">createBindWatcher</tspan></text>`,
        `<text class="l" x="${group.x + GROUP_PAD}" y="${group.y + 33}">un watcher per prop, sullo store dello scope</text>`,
        c1,
        c2,
        c3
    );
    const c4 = box({
        ...COL.C,
        y: group.y + group.h + 30,
        kind: 'durable',
        title: 'repeat · invalidate',
        ref: '§5.2',
        lines: ['`setParent*` registra contenitore → id del modulo'],
    });
    add(c4, arrow([at(c4, 'top'), at(c3, 'bottom')]));

    // Nascita → createBindWatcher
    add(
        arrow([
            [b1.x + b1.w, group.y + 34],
            [group.x, group.y + 34],
        ]),
        arrow([
            [b2.x + b2.w, b2.y + 30],
            [group.x, b2.y + 30],
        ])
    );

    // Colonna D: aggiornamento
    const D = COL.D;
    const updates = createStack(D, GAP);
    const d1 = updates.add({
        kind: 'update',
        title: '`update`',
        ref: '§7.4',
        lines: [
            'una prop osservata cambia: notifica sincrona',
            'oppure stato perso, alla nascita',
        ],
    });
    const d2 = updates.add({
        kind: 'update',
        title: `${BR} attende \`repeaterTick\`, poi \`invalidateTick\``,
        ref: '§7.2',
        lines: ['lo stesso cambio può togliere il nodo: prima le liste'],
        badges: [
            ['repeaterQueue', 'queue'],
            ['invalidateQueue', 'queue'],
        ],
    });
    const middle = D.x + D.w / 2;
    const q1 = diamond(
        middle,
        updates.skip(48) + 24,
        300,
        48,
        'nodo vivo e nel DOM?'
    );
    const d3 = updates.add({
        kind: 'update',
        title: `${BR} \`useNextLoop\` → \`useFrame\``,
        lines: [
            'deduplica (`isRunning`): più notifiche insieme,',
            'un solo disegno',
        ],
    });
    const q2 = diamond(
        middle,
        updates.skip(48) + 24,
        300,
        48,
        'ancora vivo e nel DOM?'
    );
    const d4 = updates.add({
        kind: 'main',
        title: 'disegna',
        ref: 'V9',
        lines: [
            '`bindText` · `bindObject`: ricalcola la stringa,',
            "   riscrive il nodo solo se l'output è cambiato",
            '`bindEffect`: riapplica classi, stili, attributi',
        ],
    });
    const d5 = updates.add({
        kind: 'destroy',
        title: 'scollegato',
        ref: 'I14 · V8',
        lines: [
            'toglie tutti i suoi watcher, `isActive = false`',
            'un disegno in attesa del frame non parte più',
            'altra via: `state.destroy()` dello scope',
        ],
    });
    add(d1, d2, q1, d3, q2, d4, d5);
    add(
        arrow([at(d1, 'bottom'), at(d2, 'top')], { kind: 'async' }),
        arrow([at(d2, 'bottom'), at(q1, 'top')]),
        arrow([at(q1, 'bottom'), at(d3, 'top')], {
            label: 'sì',
            offset: [10, 4],
            anchor: 'start',
        }),
        arrow([at(d3, 'bottom'), at(q2, 'top')], { kind: 'async' }),
        arrow([at(q2, 'bottom'), at(d4, 'top')], {
            label: 'sì',
            offset: [10, 4],
            anchor: 'start',
        })
    );

    // Uscite: no → scollegato
    {
        const bx = D.x + D.w + 26;
        const [q1x, q1y] = at(q1, 'right');
        const [q2x, q2y] = at(q2, 'right');
        const dy = d5.y + d5.h / 2;
        add(
            line(
                [
                    [q2x, q2y],
                    [bx, q2y],
                ],
                'call'
            ),
            arrow(
                [
                    [q1x, q1y],
                    [bx, q1y],
                    [bx, dy],
                    [d5.x + d5.w, dy],
                ],
                { kind: 'call', label: 'no', seg: 0, offset: [-18, -6] }
            ),
            `<text class="al" x="${(q2x + bx) / 2 - 18}" y="${q2y - 6}" text-anchor="middle">no</text>`
        );
    }

    // Watcher → update, stato perso → update, ciclo disegno → letture, primo disegno di bindEffect
    {
        const right = group.x + group.w;
        const gx = right + (D.x - right) / 2;
        const lostY = d1.y + 16;
        const notifyY = d1.y + d1.h - 14;
        const loopY = c2.y + c2.h / 2;
        const firstY = d4.y + d4.h - 18;
        const bottomX = b2.x + b2.w / 2;
        add(
            arrow(
                [
                    [b1.x + b1.w, lostY],
                    [D.x, lostY],
                ],
                {
                    label: 'stato cambiato tra il render e la nascita',
                    offset: [-40, -5],
                }
            ),
            arrow(
                [
                    [right, c1.y + 20],
                    [gx - 20, c1.y + 20],
                    [gx - 20, notifyY],
                    [D.x, notifyY],
                ],
                { label: 'notifica', seg: 2, offset: [0, 14] }
            ),
            arrow(
                [
                    [d4.x, d4.y + 24],
                    [gx, d4.y + 24],
                    [gx, loopY],
                    [c2.x + c2.w, loopY],
                ],
                {
                    kind: 'track',
                    label: 'nuove letture',
                    seg: 1,
                    offset: [0, 40],
                }
            ),
            arrow(
                [
                    [bottomX, b2.y + b2.h],
                    [bottomX, firstY],
                    [d4.x, firstY],
                ],
                {
                    kind: 'async',
                    label: `${BR} \`firstDraw\`: senza aspettare le code`,
                    seg: 1,
                    offset: [-254, -6],
                }
            )
        );
    }

    // Note
    const ny = d5.y + d5.h + 56;
    add(header(30, ny, 'PERCHÉ È FATTO COSÌ', '§6, §13'));
    const notes = [
        {
            title: 'Perché ③ anche se non le legge',
            lines: [
                'un nodo semplice non ha un ciclo di vita.',
                'La notifica che toglie la riga è di norma',
                "l'unica che può scollegare i suoi bind.",
                'Nodo tolto a mano: si scollega più tardi (V8)',
            ],
        },
        {
            title: 'Perché ② a ogni disegno',
            lines: [
                'una lettura dietro una condizione compare solo',
                'quando la condizione cambia. Rilevandola solo',
                'alla nascita, e con ③ limitato alle liste del',
                'nodo, quel bind resterebbe fermo',
            ],
        },
        {
            title: 'Perché due controlli sul nodo',
            lines: [
                'tra le code e il frame passa del tempo: una',
                'lista può togliere il nodo nel mezzo, e il',
                'disegno leggerebbe i dati di un item che',
                'non esiste più (I15)',
            ],
        },
        {
            title: 'E `bindProps`?',
            lines: [
                'segue un altro percorso (§6): scrive lo stato',
                'del figlio, non il DOM, ed entra in `tick`. I bind',
                'di questo schema no: dopo `await tick()` il loro',
                'disegno può arrivare al frame dopo',
            ],
        },
    ];
    const gap = 18;
    const nw = (W - 60 - (notes.length - 1) * gap) / notes.length;

    /**
     * @type {BoxParams[]}
     */
    const noteSpecs = notes.map((note, index) => ({
        x: 30 + index * (nw + gap),
        y: ny + 30,
        w: nw,
        kind: 'note',
        ...note,
    }));
    const noteH = Math.max(...noteSpecs.map((spec) => box(spec).h));
    add(...noteSpecs.map((spec) => box({ ...spec, minH: noteH })));

    return svgDocument({
        width: W,
        height: ny + 30 + noteH + 30,
        title: 'MobJs — la vita di un bind',
        desc: 'bindText, bindObject e bindEffect: render, nascita del watcher a fine parse, prop osservate (dichiarate, lette a ogni disegno, liste che contengono il nodo), aggiornamento dopo le code con due controlli sul nodo, ciclo tra disegno e nuove letture, scollegamento.',
        body: body(),
    });
};
