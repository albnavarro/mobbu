# Diagrammi di ARCHITETTURA.md

Generatore dei tre SVG in `src/js/mob/mob-js/doc/`. Script Node senza dipendenze: la libreria non lo importa mai.

```sh
node src/js/mob/mob-js/doc/diagrams/build.js
```

| File               | Genera                              | Contenuto                                                                                          |
| ------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------- |
| `panoramica.js`    | `../architettura-panoramica.svg`    | ingressi, passi del parse (fase A / fase B), aggiornamenti, stato globale, distruzione             |
| `aggiornamento.js` | `../architettura-aggiornamento.svg` | un `setState` nel tempo: corsie, attese sulle code, freeze, istanti in cui le code si svuotano     |
| `bind.js`          | `../architettura-bind.svg`          | vita di bindText, bindObject, bindEffect: cosa osservano, quando ridisegnano, quando si scollegano |
| `lib.js`           | —                                   | box, colonne di box, badge, frecce, pillole, rombi, documento SVG (stili e marker)                 |
| `build.js`         | —                                   | scrive i tre file                                                                                  |

Gli SVG sono generati: si modifica lo script e si rigenera, mai l'SVG a mano.

## Convenzioni

- Ogni box rimanda a `ARCHITETTURA.md`: § = sezione, I = invariante (§10). Se una sezione
  cambia numero, si aggiornano i riferimenti qui.
- Il testo tra backtick (`` `codice` ``) va in monospace (`rich` in `lib.js`).
- `⇢` (`BRANCH`) = qui si stacca un ramo asincrono (`await`, `useNextLoop`, frame).
- Badge = struttura globale letta o scritta in quel passo, colorata per durata (`BADGE` in `lib.js`): durabile (blu),
  di passaggio (arancio), coda (viola), `mainStore` (verde), registro eventi (grigio). Stessi gruppi di
  `ARCHITETTURA.md` §2.
- Frecce (`ArrowKind`): `sync` continua, `async` tratteggiata viola, `parse` punteggiata blu (richiesta via
  `mainStore`), `call` rossa (chiama la distruzione), `loop`, `track` verde (le letture di un disegno aggiungono
  watcher).

## Layout

- Coordinate assolute, in pixel. I box calcolano l'altezza da soli (titolo, righe, badge che vanno a capo); le colonne
  impilano i box con `createStack` (`lib.js`), quindi aggiungere una riga sposta in basso tutto quello che
  segue.
- La larghezza del testo non viene misurata: le righe si spezzano a mano. Dopo una modifica si guarda il risultato,
  soprattutto righe lunghe, badge in fondo a una riga, etichette delle frecce.
- Nella corsia del tempo (`aggiornamento.js`) le posizioni non sono tempi reali: `R`, `I`, `T` sono gli istanti in
  cui `repeaterTick`, `invalidateTick` e `tick` si svuotano; le barre mostrano ordine e attese.

## Verifica

```sh
xmllint --noout src/js/mob/mob-js/doc/*.svg
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars \
  --window-size=1860,1621 --screenshot=/tmp/panoramica.png \
  "file://$PWD/src/js/mob/mob-js/doc/architettura-panoramica.svg"
```

Le dimensioni (`width`/`height`) sono nella radice di ogni SVG. Chrome usa lo stesso motore con cui GitHub e VS Code
mostrano gli SVG; `rsvg-convert` va bene per un controllo veloce, ma disegna alcuni glifi in modo diverso.

I file `.js` sono dentro `src/js/mob/mob-js`: passano da eslint e dal typecheck (`tsconfig.json`) come il resto della
libreria.
