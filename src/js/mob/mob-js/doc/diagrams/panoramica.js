/**
 * `doc/architettura-panoramica.svg`: ingressi, passi del parse (fase A / fase B), aggiornamenti, stato globale,
 * distruzione. Riferimenti § / I / O a `doc/ARCHITETTURA.md`.
 */

import {
    arrow,
    at,
    badge,
    badgeWidth,
    box,
    BRANCH,
    createCanvas,
    diamond,
    header,
    line,
    pill,
    svgDocument,
} from './lib.js';

/**
 * @import { ArrowKind, BadgeKind, BoxContent, BoxParams, Shape } from './lib.js'
 */

const W = 1860;
const COL = {
    A: { x: 30, w: 250 },
    B: { x: 340, w: 600 },
    C: { x: 1020, w: 420 },
    D: { x: 1500, w: 335 },
};
const TOP = 160;
const GAP = 26;
const BR = BRANCH;

/**
 * Colonna di box impilati.
 *
 * @param {{ x: number; w: number }} column
 * @param {number} gap
 * @returns {{ add: (content: BoxContent) => Shape; skip: (height: number) => number; bottom: () => number }}
 */
const createStack = ({ x, w }, gap) => {
    let y = TOP + 10;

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
 *  * @returns {string}
 */
export const buildPanoramica = () => {
    const { add, body } = createCanvas();

    // Titolo e legenda
    add(
        `<text class="title" x="30" y="44">MobJs — panoramica dell'architettura</text>`,
        `<text class="sub" x="30" y="66">Dal segnaposto al watcher, aggiornamenti, stato globale, distruzione.</text>`,
        `<text class="sub" x="30" y="84">§ = sezione di src/js/mob/mob-js/doc/ARCHITETTURA.md · I = invariante (§10) · O = osservazione (§14)</text>`
    );
    {
        const lx = 1010;
        const ly = 18;
        add(
            `<rect x="${lx}" y="${ly}" width="${W - 25 - lx}" height="104" rx="8" fill="#ffffff" stroke="#cbd5e1"/>`
        );

        /**
         * @type {[number, number, ArrowKind, string][]}
         */
        const arrows = [
            [lx + 14, ly + 22, 'sync', 'sincrono'],
            [
                lx + 130,
                ly + 22,
                'async',
                `${BR} si stacca un ramo asincrono (await, useNextLoop, frame)`,
            ],
            [lx + 14, ly + 48, 'parse', 'richiesta di parse via mainStore'],
            [lx + 300, ly + 48, 'call', 'chiama la distruzione'],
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
        add(
            pill(lx + 490, ly + 38, `${BR} await A`, 'async'),
            `<text class="l" x="${lx + 572}" y="${ly + 52}">il parse si ferma: altri parse girano</text>`
        );

        /**
         * @type {[BadgeKind, string][]}
         */
        const kinds = [
            ['durable', 'durabile'],
            ['transit', 'di passaggio'],
            ['queue', 'coda'],
            ['main', 'mainStore'],
            ['event', 'registro eventi'],
        ];
        let x = lx + 14;
        for (const [kind, text] of kinds) {
            add(badge(x, ly + 72, text, kind));
            x += badgeWidth(text) + 6;
        }
        add(
            `<text class="l" x="${x + 6}" y="${ly + 85}">badge = struttura globale letta o scritta in quel passo</text>`
        );
    }

    // Intestazioni di colonna
    add(
        header(COL.A.x, 138, '1 · INGRESSI', 'chi avvia un parse'),
        header(
            COL.B.x,
            138,
            '2 · PARSE — parseComponentsWhile',
            '§3 · un contenitore alla volta, preorder'
        ),
        header(
            COL.C.x,
            138,
            '3 · AGGIORNAMENTI',
            '§5.4–5.5, §6, §7 · watcher sincroni, rami asincroni'
        ),
        header(
            COL.D.x,
            138,
            '4 · STATO GLOBALE',
            '§2 · stessi colori dei badge'
        )
    );

    // Colonna A: ingressi
    const entries = createStack(COL.A, GAP);
    const a1 = entries.add({
        kind: 'entry',
        title: '`inizializeApp`',
        ref: '§3.1',
        lines: ["wrapper dell'app", '`persistent: true`'],
    });
    const a2 = entries.add({
        kind: 'entry',
        title: '`loadPage` (router)',
        ref: '§8',
        lines: [
            `${BR} \`await tick()\` → pulizia →`,
            'contenuto della rotta,',
            'non persistente',
        ],
        badges: [
            ['queque', 'queue'],
            ['routeIsLoading', 'main'],
        ],
    });
    const a3 = entries.add({
        kind: 'entry',
        title: 'richiesta di parse',
        ref: '§1.6',
        lines: [
            '`mainStore.emitAsync` (pub/sub:',
            'niente dipendenze circolari)',
            'da repeat · invalidate ·',
            '`renderComponent`; `persistent`',
            'ereditato dallo scope',
        ],
        badges: [['parserAsync', 'main']],
    });
    add(a1, a2, a3);

    // Colonna B: parse
    const B = COL.B;
    const parse = createStack(B, GAP);
    const p0 = parse.add({
        title: 'DOM inserito nel contenitore',
        ref: '§1.1 · §5.2',
        lines: [
            'segnaposto componente: `connectedCallback` legge gli attributi e si mette in coda',
            '`<mobjs-repeat>`/`<mobjs-invalidate>`: contenitore = `host.parentNode`',
        ],
        badges: [
            ['userPlaceholder', 'transit'],
            ['*InstancesMap.element', 'durable'],
            ['*InstancesMap.host', 'durable'],
        ],
    });
    const p1 = parse.add({
        title: '① `getFirstUserChildPlaceholder(contenitore)`',
        ref: '§3.2',
        lines: [
            'primo segnaposto in coda dentro il contenitore: gli altri parse restano fuori (I13)',
            'preso dal parse → non torna più in coda (I11)',
        ],
        badges: [
            ['userPlaceholder', 'transit'],
            ['consumedPlaceholder', 'transit'],
        ],
    });
    const p2 = parse.add({
        title: '② `getParamsFromPlaceholder`',
        ref: 'I2',
        lines: [
            '`parentId` = primo antenato DOM registrato (dopo gli slot)',
            'props = dataset + `staticProps` · contesto del repeat dagli attributi',
        ],
        badges: [
            ['weakElementMap', 'durable'],
            ['staticPropsMap', 'transit'],
            ['currentRepeaterValueMap', 'transit'],
        ],
    });
    const p3 = parse.add({
        title: '③ `addComponentToStore` · padre · bindProps iniziale',
        ref: 'I1',
        lines: [
            'crea lo store (MobStore), `element` = segnaposto · `child` del padre',
            'contesto repeat (`currentRepeaterState`, `repeaterInnerWrap`) · props iniziali',
        ],
        badges: [
            ['componentMap', 'durable'],
            ['instanceMap', 'durable'],
            ['nonPersisitentComponentSet', 'durable'],
            ['componentChildren', 'durable'],
            ['bindPropsMap', 'transit'],
        ],
    });
    const p4 = parse.add({
        kind: 'phaseA',
        title: '④ `await` funzione-componente — FASE A',
        ref: 'I5 · §5.1',
        lines: [
            'i moduli renderizzano SUBITO, in modo sincrono; il watcher arriva nella fase B',
            '`repeat()`/`invalidate()`: id sotto lo SCOPE, istanza `initialized: false`, item renderizzati',
            'ogni item: proxi `current`, `setRepeatAttribute`, `setInvalidateRepeatContext` (I7)',
            "bind*, staticProps, onMount: id nell'attributo, dati nelle mappe di passaggio",
        ],
        badges: [
            ['repeatIdsMap', 'durable'],
            ['repeatInstancesMap', 'durable'],
            ['invalidateIdsMap', 'durable'],
            ['invalidateInstancesMap', 'durable'],
            ['bindText/ObjectToInitializeMap', 'transit'],
            ['bindEffectMap', 'transit'],
            ['bindEventMap', 'transit'],
            ['tempDelegateEventMap', 'transit'],
            ['onMountCallbackMap', 'transit'],
        ],
    });
    const p5 = parse.add({
        title: '⑤ `convertToRealElement`',
        ref: '§3.2',
        lines: [
            'DOM dopo il segnaposto · contenuto negli slot · rimuove il segnaposto',
            "nessun elemento (`''`, o segnaposto uscito dal DOM durante l'await) → salta solo il componente (O8)",
        ],
        badges: [['slotPlaceholder', 'transit']],
    });
    const p6 = parse.add({
        title: '⑥ `setElementById` · `applyBindEvents` · `scoped`?',
        ref: '§3.2',
        lines: [
            'elemento reale nel record e in `weakElementMap`',
            `con \`scoped\`: ${BR} \`await onMount\` subito (await B)`,
        ],
        badges: [
            ['componentMap', 'durable'],
            ['weakElementMap', 'durable'],
            ['bindEventMap', 'transit'],
        ],
    });
    const dd = diamond(
        B.x + B.w / 2,
        parse.skip(52) + 26,
        330,
        52,
        'altro segnaposto nel contenitore?'
    );
    const p7 = parse.add({
        kind: 'phaseB',
        title: '⑦ Fase finale — figli prima dei padri — FASE B',
        ref: '§3.3 · §5.3 · §5.7',
        lines: [
            `per componente: ${BR} \`await onMount\` → moduli dello scope per id: repeat → invalidate → bindProps`,
            'per id = istanza letta ora: recupera lo stato perso dal render, attacca il watch, `initialized`',
            'saltati i componenti distrutti durante il parse: non più in `componentMap` (I15)',
            'poi refs · `delegateEvents` · `bindEffect` · `switchBindText/ObjectMap` (mappe globali, §3.4)',
        ],
        badges: [
            ['onMountCallbackMap', 'transit'],
            ['*InstancesMap.initialized', 'durable'],
            ['bindPropsMap', 'transit'],
            ['bindText/ObjectPlaceholderMap', 'transit'],
            ['eventDelegationMap', 'event'],
            ['eventTargetRefs', 'event'],
        ],
    });
    add(p0, p1, p2, p3, p4, p5, p6, dd, p7);

    const chain = [p0, p1, p2, p3, p4, p5, p6];
    const links = chain.slice(0, -1).entries();
    for (const [index, from] of links) {
        add(arrow([at(from, 'bottom'), at(chain[index + 1], 'top')]));
    }
    add(
        arrow([at(p6, 'bottom'), at(dd, 'top')]),
        arrow([at(dd, 'bottom'), at(p7, 'top')], {
            label: 'no',
            offset: [10, 4],
            anchor: 'start',
        })
    );

    // sì → torna a ① sul lato destro
    {
        const loopX = B.x + B.w + 18;
        const [dx, dy] = at(dd, 'right');
        const [, py] = at(p1, 'right');
        add(
            arrow(
                [
                    [dx, dy],
                    [loopX, dy],
                    [loopX, py],
                    [B.x + B.w, py],
                ],
                { kind: 'loop', label: 'sì', seg: 0, offset: [0, -6] }
            )
        );
    }

    // rami asincroni e uscita
    add(
        pill(B.x + B.w - 170, p4.y - 11, `${BR} await A`, 'async'),
        pill(B.x + B.w - 170, p6.y - 11, `${BR} await B (scoped)`, 'async'),
        pill(B.x + B.w - 170, p5.y - 11, 'salta (O8)', 'exit')
    );

    // ingressi → parse
    {
        const ex = B.x - 26;
        const ey = p0.y + 20;
        for (const entry of [a1, a2]) {
            const [sx, sy] = at(entry, 'right', 0.3);
            add(
                arrow([
                    [sx, sy],
                    [ex, sy],
                    [ex, ey],
                    [B.x, ey],
                ])
            );
        }
        const px = B.x - 12;
        const [sx, sy] = at(a3, 'right', 0.3);
        add(
            arrow(
                [
                    [sx, sy],
                    [px, sy],
                    [px, p0.y + 44],
                    [B.x, p0.y + 44],
                ],
                { kind: 'parse' }
            )
        );
    }

    // Colonna C: aggiornamenti
    const C = COL.C;
    const updates = createStack(C, GAP);
    const c1 = updates.add({
        kind: 'update',
        title: '`setState` / proxi sullo store dello scope',
        ref: '§7.4',
        lines: [
            'i watcher di MobStore scattano in modo sincrono',
            "durante l'update la prop osservata è congelata (I10):",
            'nello stesso tick vince il primo cambio',
        ],
    });
    const c2 = updates.add({
        kind: 'update',
        title: 'repeat · `onUpdate`',
        ref: '§5.4',
        lines: [
            'guardia · code · freeze · dati allineati allo store (I7)',
            `${BR} \`await beforeUpdate\` → esiste ancora? (I15)`,
            '`addWithKey`/`addWithoutKey` (sync, per item): toglie, riusa, crea',
            `${BR} parse del contenitore: i nuovi leggono il proxi dell'item`,
            `${BR} \`useNextLoop\`: esiste ancora? (I15) \`afterUpdate\`, \`releaseUpdate\``,
            '(guardia, freeze, code), `inizializeNestedRepeat/Invalidate` (I6)',
        ],
        badges: [
            ['queque', 'queue'],
            ['repeaterQueque', 'queue'],
            ['activeRepeatMap', 'transit'],
            ['currentData', 'durable'],
            ['componentChildren', 'durable'],
            ['nativeDOMChildren', 'durable'],
        ],
    });
    const c3 = updates.add({
        kind: 'update',
        title: 'invalidate · `onUpdate`',
        ref: '§5.5',
        lines: [
            'guardia `isWatchRunning` · `tick` + `invalidateTick` · freeze',
            `${BR} \`useNextLoop\` → \`await beforeUpdate\`;`,
            `   dentro un item ${BR} \`await repeaterTick\``,
            'distrugge moduli annidati e componenti, `render()`,',
            'dentro un item riapplica il contesto (I7)',
            `${BR} parse del contenitore → esiste ancora? (I15) →`,
            '`inizializeNested*` → `releaseUpdate` → `afterUpdate`',
        ],
        badges: [
            ['queque', 'queue'],
            ['invalidateQueque', 'queue'],
            ['repeatContext', 'durable'],
        ],
    });
    const c4 = updates.add({
        kind: 'update',
        title: 'moduli bind',
        ref: '§6 · I14',
        lines: [
            `\`bindProps\`: entra in \`tick\`, ${BR} attende \`repeaterTick\`, \`invalidateTick\``,
            `\`bindText/Object/Effect\`: ${BR} attendono le code → \`useFrame\``,
            'nodo staccato o raccolto → unsubscribe (pigro)',
        ],
        badges: [
            ['queque', 'queue'],
            ['repeaterQueque', 'queue'],
            ['invalidateQueque', 'queue'],
        ],
    });
    const c5 = updates.add({
        kind: 'update',
        title: 'eventi · router · utente',
        ref: '§7.1',
        lines: [
            `\`bindEvents\`/\`delegateEvents\`: lock + ${BR} \`await tick()\``,
            `\`loadPage\`, \`MobJs.tick()\`: ${BR} \`await tick()\``,
        ],
        badges: [
            ['shouldFireEvent', 'event'],
            ['queque', 'queue'],
        ],
    });
    add(c1, c2, c3, c4, c5);

    // FASE B → watcher attivi
    {
        const wx = C.x - 44;
        const [sx, sy] = at(p7, 'right', 0.3);
        add(
            arrow(
                [
                    [sx, sy],
                    [wx, sy],
                    [wx, c1.y + 24],
                    [C.x, c1.y + 24],
                ],
                {
                    label: 'watcher attivi',
                    seg: 0,
                    offset: [26, 4],
                    anchor: 'start',
                }
            )
        );
    }

    // setState → rami
    {
        const bx = C.x - 18;
        const sy = c1.y + c1.h - 16;
        add(
            line(
                [
                    [C.x, sy],
                    [bx, sy],
                    [bx, c5.y + 20],
                ],
                'async'
            )
        );
        for (const target of [c2, c3, c4, c5]) {
            add(
                arrow(
                    [
                        [bx, target.y + 20],
                        [C.x, target.y + 20],
                    ],
                    { kind: 'async' }
                )
            );
        }
    }

    // Colonna D: stato globale
    const states = createStack(COL.D, 16);
    add(
        states.add({
            kind: 'durable',
            title: 'Durabili',
            ref: '§2.1',
            lines: [
                '`componentMap` id → record (albero, store,',
                '   contesto repeat, refs, …)',
                '`weakElementMap` elemento → id',
                '`freezeHolders` store → chi tiene la prop (§7.3)',
                '`instanceMap` · `nonPersisitentComponentSet`',
                '`repeatIdsMap`/`invalidateIdsMap` scope → id',
                '`*InstancesMap` id → contenitore, host, scope,',
                '   `initialized`, `currentData`, figli, contesto',
                'pulizia: `removeAndDestroyById`, `destroyNested*`',
            ],
        }),
        states.add({
            kind: 'transit',
            title: 'Di passaggio — vuote a code ferme',
            ref: '§2.2 · I11',
            lines: [
                "id nell'attributo → dati nella mappa →",
                'il parse li consuma (delete on read)',
                '`userPlaceholder` `slotPlaceholder`',
                '`staticPropsMap` `currentRepeaterValueMap`',
                '`bindPropsMap` `bindEventMap` `bindEffectMap`',
                '`bind*ToInitializeMap` `tempDelegateEventMap`',
                '`onMountCallbackMap` `activeRepeatMap`',
                'rete: `removeOrphanTempIds` al cambio rotta',
            ],
        }),
        states.add({
            kind: 'queue',
            title: 'Code — gerarchia delle attese',
            ref: '§7 · I9',
            lines: [
                '`tick` ⊇ repeat, invalidate, bindProps,',
                '   `renderComponent`',
                '`repeaterTick`: repeat · `invalidateTick`: invalidate',
                'repeat → non attende nessuna coda',
                'invalidate in un item → `repeaterTick`',
                'bind* → `repeaterTick`, `invalidateTick`',
                'eventi, `loadPage` → `tick`',
                'si entra prima di ogni await, si esce sempre;',
                'mai attendere una coda che contiene se stessi',
            ],
        }),
        states.add({
            kind: 'main',
            title: '`mainStore`',
            ref: '§2.5',
            lines: [
                '`activeRoute` `activeParams` `routeIsLoading`',
                '`beforeRouteChange` `afterRouteChange`',
                '`parserAsync`: canale delle richieste di parse',
            ],
        }),
        states.add({
            kind: 'event',
            title: 'Eventi delegati',
            ref: '§2.3',
            lines: [
                'un listener per tipo di evento sulla root',
                '`eventDelegationMap` `eventTargetRefs`',
                '`activeHandlers` `eventRegistered`',
                'potatura pigra a fine parse',
            ],
        })
    );

    // repeat/invalidate → richiesta di parse
    const busY = p7.y + p7.h + 34;
    {
        const rx = C.x + C.w + 16;
        const y2 = c2.y + c2.h - 50;
        const y3 = c3.y + c3.h - 30;
        add(
            line(
                [
                    [C.x + C.w, y2],
                    [rx, y2],
                    [rx, y3],
                ],
                'parse'
            ),
            arrow(
                [
                    [C.x + C.w, y3],
                    [rx, y3],
                    [rx, busY],
                    [a3.x + a3.w / 2, busY],
                    at(a3, 'bottom'),
                ],
                {
                    kind: 'parse',
                    label: 'repeat e invalidate chiedono il parse del proprio contenitore',
                    seg: 2,
                    offset: [0, -6],
                }
            )
        );
    }

    // Banda inferiore: distruzione
    const hy = Math.max(busY + 44, states.bottom() + 20);
    add(
        header(
            COL.A.x,
            hy,
            '5 · DISTRUZIONE',
            '§4, §5.8, §11.1 · ordine: moduli → componenti → DOM (I8)'
        )
    );
    const xy = hy + 52;

    const x2Left = COL.A.x + 520 + 30;
    const x3Left = x2Left + 610 + 30;
    /**
     * @type {BoxParams[]}
     */
    const destroySpecs = [
        {
            x: COL.A.x,
            y: xy,
            w: 520,
            kind: 'destroy',
            title: '`removeAndDestroyById(id)`',
            ref: '§4',
            lines: [
                'listener `bindEvents` → `parentPropsWatcher` → figli da `child` (ricorsivo)',
                '→ `removeItselfFromParent` → callback `destroy` → `state.destroy()`',
                '   (spegne TUTTI i watcher dello store: repeat, invalidate, bind dello scope)',
                '→ `removeRepeaterId`/`removeInvalidateId` → mappe → DOM → `componentMap.delete`',
            ],
            badges: [
                ['componentMap', 'durable'],
                ['*IdsMap', 'durable'],
                ['*InstancesMap', 'durable'],
                ['instanceMap', 'durable'],
            ],
        },
        {
            x: x2Left,
            y: xy,
            w: 610,
            kind: 'destroy',
            title: 'Item rimosso / nodo svuotato',
            ref: '§5.8 · §11.1',
            lines: [
                '① `destroyNestedRepeat`/`destroyNestedInvalidate`(scope, contenitore):',
                '     unsubscribe + rimozione istanza; item rimosso → `includeParentElement: true`',
                '     tutti i moduli nel nodo, anche quelli non ancora inizializzati',
                '② `removeAndDestroyById` sui tracciati + `destroyComponentInsideNodeById(scope, nodo)`',
                "③ DOM: `remove()` sulla radice dell'item; nodo: `textContent = ''`",
                '①②③ su un nodo intero: `clearNodeById` (tutti i percorsi di §11.1)',
            ],
            badges: [
                ['*InstancesMap', 'durable'],
                ['componentChildren', 'durable'],
                ['nativeDOMChildren', 'durable'],
            ],
        },
        {
            x: x3Left,
            y: xy,
            w: W - 25 - x3Left,
            kind: 'destroy',
            title: 'Cambio rotta',
            ref: '§8 · I12',
            lines: [
                '`removeOrphanTempIds`: rete di sicurezza',
                '`removeCancellableComponent` distrugge',
                'tutti i componenti non persistenti',
            ],
            badges: [['nonPersisitentComponentSet', 'durable']],
        },
    ];
    const xh = Math.max(...destroySpecs.map((spec) => box(spec).h));
    const [x1, x2, x3] = destroySpecs.map((spec) => box({ ...spec, minH: xh }));
    add(x1, x2, x3);

    add(
        arrow(
            [
                [x2.x, xy + 50],
                [x1.x + x1.w, xy + 50],
            ],
            { kind: 'call' }
        )
    );

    // repeat/invalidate → item rimosso
    {
        const cx = C.x + C.w + 34;
        const ty = xy - 16;
        add(
            line(
                [
                    [C.x + C.w, c3.y + 50],
                    [cx, c3.y + 50],
                ],
                'call'
            ),
            arrow(
                [
                    [C.x + C.w, c2.y + 60],
                    [cx, c2.y + 60],
                    [cx, ty],
                    [x2.x + x2.w - 60, ty],
                    [x2.x + x2.w - 60, xy],
                ],
                {
                    kind: 'call',
                    label: 'rimozione di item, `clean`, rebuild',
                    seg: 2,
                    offset: [80, -6],
                }
            )
        );
    }

    // loadPage → cambio rotta
    {
        const lx = 14;
        const ty = xy - 26;
        const [sx, sy] = at(a2, 'left', 0.3);
        add(
            arrow(
                [
                    [sx, sy],
                    [lx, sy],
                    [lx, ty],
                    [x3.x + 40, ty],
                    [x3.x + 40, xy],
                ],
                { kind: 'call' }
            )
        );
    }

    return svgDocument({
        width: W,
        height: xy + xh + 30,
        title: "MobJs — panoramica dell'architettura",
        desc: 'Ingressi del parse, passi di parseComponentsWhile con fase A (render sincrono) e fase B (watcher), aggiornamenti di repeat, invalidate e bind con le code, stato globale per durata, percorsi di distruzione.',
        body: body(),
    });
};
