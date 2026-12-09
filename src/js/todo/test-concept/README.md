# Test delle librerie Mob — concept

Concept per introdurre i test su `src/js/mob/` (MobCore, MobMotion, MobJs) **senza dipendenze esterne**.
Questi documenti raccolgono l'analisi della codebase già fatta, per procedere step by step senza rianalizzare tutto
ogni volta.

Stato: **concept + proof of concept verificato** (2026-12-09, Node 24.13.1, Chrome locale): 9/9 test verdi
(store 4, tween 2, MobJs in Chrome headless 3). Step 1 fatto: infrastruttura in `test/`, `npm test` verde (vedi `PIANO.md`).

---

## 1. Decisioni prese

- **Zero dipendenze nuove.** I pacchetti del progetto si aggiornano spesso in blocco: un test runner esterno
  costringerebbe a rivedere i test a ogni major. Si usano solo strumenti già presenti (vedi `STRATEGIA.md`).
- **Runner**: `node:test` + `node:assert/strict` (inclusi in Node).
- **Node vs browser**: tutto ciò che non tocca il DOM gira in Node; MobJs e la parte DOM di MobMotion girano in
  Chrome headless reale, pilotato via CDP con il `WebSocket` nativo di Node.
- **Bundle per il browser**: `esbuild`, già usato per la build.
- **Priorità**: lo store di MobCore viene prima di tutto, perché MobJs ci si appoggia.
- **Posizione**: `test/` alla radice del repo, separata dalle librerie (`STRUTTURA.md` §1). Decisa il 2026-12-09.
- **Niente lint né typecheck sui test**: `test/` resta fuori da `tsconfig.json` `include` e va negli `ignores` di
  ESLint, per non appesantire il parsing di editor e tooling. La verifica dei test è eseguirli. Prettier resta
  (`STRUTTURA.md` §1). Decisa il 2026-12-09.
- **Doc vs codice: fa testo il codice.** Se la documentazione diverge dal codice si aggiorna la documentazione
  (`readme.md` delle librerie, `docs/data/**`, `docs/snippets/**`), non si scrive un test contro la doc. Eccezione:
  se il codice sembra un bug o un'incoerenza, si annota in `INCOERENZE.md` con un test `todo` e si verifica a lavoro
  finito (`STRUTTURA.md` §8).

## 2. Decisioni aperte

- **CI**: per ora solo in locale. Su CI servirebbe Chrome (`CHROME_PATH`) e Node ≥ 22.
- **Altri browser**: Firefox/Safari esclusi dal perimetro iniziale (`STRATEGIA.md` §5).

## 3. Documenti

Ordine di lettura consigliato per riprendere il lavoro:

| File            | Contenuto                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------- |
| `PIANO.md`      | Step numerati con criterio di "fatto" e log di avanzamento. **Partire da qui.**           |
| `STRATEGIA.md`  | Perché vanilla, stack scelto, alternative scartate, limiti accettati.                     |
| `STRUTTURA.md`  | Layout delle cartelle, script npm, setup Node, isolamento, convenzioni, template.         |
| `MOB-CORE.md`   | Store: come caricarlo in Node, semantica temporale, stato globale, checklist.             |
| `MOB-MOTION.md` | Clock finto (rAF + `performance.now`), file puri vs DOM, checklist.                       |
| `MOB-JS.md`     | Runner CDP, tempi di aggiornamento del DOM, trappole trovate, test di memoria, checklist. |
| `INCOERENZE.md` | Possibili bug trovati dai test, da verificare uno per uno a lavoro finito.                |

## 4. Infrastruttura

Il POC (`poc/`) è stato portato in `test/` allo step 1 e poi rimosso. Dalla radice del repo:

```bash
npm test               # Node + browser
npm run test:node      # node:test, test/node/**/*.test.js
npm run test:browser   # Chrome headless via CDP, test/browser/**/*.test.js (CHROME_PATH opzionale)
```

| File                            | Ruolo                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `test/infra/node-setup.js`      | Resolve hook (alias tsconfig + import senza estensione) e shim `Element`/`HTMLElement`/`NodeList`/`Document`. |
| `test/infra/fake-browser.js`    | rAF e `performance.now()` finti, `advance(ms, hz)`, `warmup(hz)`.                                             |
| `test/infra/browser-harness.js` | `test`/`eq`/`close`/`ok`/`frames`/`settle`/`done`, errori non gestiti = test falliti.                         |
| `test/infra/mob-js-app.js`      | `mountApp()`: boilerplate di `MobJs.inizializeApp`.                                                           |
| `test/infra/browser-runner.js`  | esbuild → server statico → Chrome headless → CDP, una pagina per file.                                        |
