# Diagrammi di ARCHITETTURA.md

Generatore dei tre SVG in `src/js/mob/mob-core/events/raf-utils/doc/`. Script Node senza dipendenze: la libreria non lo
importa mai.

```sh
node src/js/mob/mob-core/events/raf-utils/doc/diagrams/build.js
```

| File            | Genera                           | Contenuto                                                                  |
| --------------- | -------------------------------- | -------------------------------------------------------------------------- |
| `panoramica.js` | `../architettura-panoramica.svg` | ingressi, giro del loop, condizione di arresto, stato, cache dello stagger |
| `frame.js`      | `../architettura-frame.svg`      | due frame nel tempo e la tabella "da dove chiamo, quando gira"             |
| `tempo.js`      | `../architettura-tempo.svg`      | tipi di frame, tempo reale e tempo del loop, i quattro valori di fps       |
| `build.js`      | —                                | scrive i tre file                                                          |

Box, badge, frecce e documento SVG vengono da `src/js/mob/mob-js/doc/diagrams/lib.js`, la stessa usata dai diagrammi di
MobJs e MobStore: se cambia lì, vanno rigenerati anche questi. È un import tra script di documentazione, raf-utils non
dipende da MobJs.

Gli SVG sono generati: si modifica lo script e si rigenera, mai l'SVG a mano.

## Convenzioni

- Ogni box rimanda a `ARCHITETTURA.md`: § = sezione, I = invariante (§11), V = comportamento voluto (§14). Se una sezione
  cambia numero, si aggiornano i riferimenti qui.
- La tabella di `frame.js` (`MATRIX`) ripete quella di `ARCHITETTURA.md` §5.2: si aggiornano insieme.
- I badge usano i colori di `lib.js` con un significato proprio di questo modulo: code (arancio), stato del loop (blu),
  coda di `useNextLoop` (viola), `eventStore` (verde), soglie (grigio).
- Layout, larghezza delle righe e verifica visiva: come in `src/js/mob/mob-js/doc/diagrams/README.md`.
