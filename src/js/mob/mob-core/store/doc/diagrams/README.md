# Diagrammi di ARCHITETTURA.md

Generatore dei tre SVG in `src/js/mob/mob-core/store/doc/`. Script Node senza dipendenze: la libreria non lo importa
mai.

```sh
node src/js/mob/mob-core/store/doc/diagrams/build.js
```

| File               | Genera                              | Contenuto                                                                     |
| ------------------ | ----------------------------------- | ----------------------------------------------------------------------------- |
| `panoramica.js`    | `../architettura-panoramica.svg`    | creazione, ingressi, scrittura, reazioni, stato, store collegati, distruzione |
| `scrittura.js`     | `../architettura-scrittura.svg`     | controlli di `setProp` e `setObj` affiancati, con le uscite                   |
| `aggiornamento.js` | `../architettura-aggiornamento.svg` | un `set` nel tempo: parte sincrona e loop successivi                          |
| `build.js`         | —                                   | scrive i tre file                                                             |

Box, badge, frecce e documento SVG vengono da `src/js/mob/mob-js/doc/diagrams/lib.js`, la stessa usata dai diagrammi di
MobJs: se cambia lì, vanno rigenerati anche questi. È un import tra script di documentazione, lo store non dipende da
MobJs.

Gli SVG sono generati: si modifica lo script e si rigenera, mai l'SVG a mano.

## Convenzioni

- Ogni box rimanda a `ARCHITETTURA.md`: § = sezione, I = invariante (§11), V = comportamento voluto (§14). Se una sezione
  cambia numero, si aggiornano i riferimenti qui.
- I badge usano i colori di `lib.js` con un significato proprio dello store: record in `storeMap` (blu), dati di
  passaggio (arancio), coda del loop successivo (viola), altri store (verde), opzioni della dichiarazione (grigio).
- Layout, larghezza delle righe e verifica visiva: come in `src/js/mob/mob-js/doc/diagrams/README.md`.
