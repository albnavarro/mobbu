# Strategia: test vanilla, zero dipendenze

Perché i test si fanno senza librerie esterne, con quali strumenti, e quali limiti si accettano.

---

## 1. Vincoli

- Il progetto evita le dipendenze npm: le librerie Mob devono girare nel browser senza step di compilazione
  (`mob-js/doc/README.md`, "Premessa").
- I `devDependencies` vengono aggiornati spesso **in blocco**. Un framework di test (Vitest, Jest, Playwright…)
  porta configurazione, API di asserzione, mock e reporter che cambiano tra le major: ogni aggiornamento rischia di
  obbligare a rivedere i test. È il problema principale da evitare.
- I test devono restare validi finché il **comportamento** delle librerie non cambia. Devono rompersi solo per
  modifiche al codice di `src/js/mob/`, non per aggiornamenti di terzi.

## 2. Stack scelto

| Bisogno                                            | Strumento                            | Perché è stabile                                                                                                                                                                                                                                   |
| -------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runner, `describe`/`test`, hook, mock base         | `node:test`                          | Incluso in Node, stabile da Node 20. Cambia solo con le major di Node.                                                                                                                                                                             |
| Asserzioni                                         | `node:assert/strict`                 | Incluso in Node, API invariata da anni.                                                                                                                                                                                                            |
| Alias `@mobCore` ecc. e import senza `.js` in Node | `module.registerHooks` (~30 righe)   | Nessuna dipendenza. Vedi §5 per la stabilità.                                                                                                                                                                                                      |
| Superficie browser minima in Node                  | Shim scritti a mano (`fake-browser`) | Codice nostro, cambia solo se lo cambiamo noi.                                                                                                                                                                                                     |
| Bundle dei test browser                            | `esbuild`                            | **Già** dipendenza del progetto per la build: se si rompe, si rompe prima la build.                                                                                                                                                                |
| Browser reale                                      | Chrome headless                      | Già installato. Nessun pacchetto npm.                                                                                                                                                                                                              |
| Pilotaggio del browser                             | CDP via `WebSocket` nativo di Node   | Si usano 5 comandi CDP (`Target.createTarget`, `Target.attachToTarget`, `Runtime.enable`, `Page.navigate`, `Runtime.evaluate`) più 2 eventi (`Runtime.exceptionThrown`, `Runtime.consoleAPICalled`): sono la base su cui poggia Puppeteer da anni. |

Costo: circa 200 righe di infrastruttura da mantenere (setup Node, clock finto, runner CDP, harness browser).
È il prezzo dello zero dipendenze, ma è codice che cambia solo quando lo cambiamo noi.

## 3. Alternative scartate

- **Vitest / Jest**: configurazione, transform, API di mock e snapshot cambiano tra le major. Jest richiede anche
  trasformazioni ESM. Sono esattamente il tipo di dipendenza che obbliga a rivedere i test.
- **Playwright / Puppeteer**: scaricano i propri browser, API ampia in evoluzione. Ne serve una frazione minima, che
  si scrive in ~150 righe con CDP diretto.
- **jsdom / happy-dom / linkedom**: simulano il DOM ma non sono fedeli su ciò che MobJs usa davvero: custom
  elements e `connectedCallback`, `requestAnimationFrame`, layout (`getBoundingClientRect`, scroll), `WeakRef` sui
  nodi, `popover`. Un test verde su un DOM simulato non garantisce nulla nel browser. (`linkedom` è usato altrove nel
  progetto per il render headless di svg-3d-gpu, ma lì serve solo a far girare codice, non a verificarne il
  comportamento DOM.)

## 4. Criterio Node vs browser

- **Node** quando il modulo non legge né scrive il DOM: store, utility, easing, stagger, tween/spring/lerp,
  sequencer, timeline. Più veloce, deterministico, con clock finto.
- **Browser** quando il comportamento dipende dal DOM reale: tutto MobJs (non è nemmeno importabile in Node, vedi
  `MOB-JS.md` §1), scroller/parallax/pin, plugin di MobMotion, `mq` (`utils/media-manager.js`), handler di eventi
  DOM di MobCore (scroll, resize, mouse, pointer).

La classificazione file per file di MobMotion è in `MOB-MOTION.md` §3.

## 5. Limiti accettati

- **Solo Chrome.** CDP è specifico di Chrome: i bug specifici di Safari e Firefox (es. `.is-whelling` che blocca
  Safari, `translateZ` su Firefox Retina) restano fuori. In futuro Firefox si può aggiungere via WebDriver BiDi
  (protocollo standard, stessa idea a WebSocket): lavoro separato, non pianificato.
- **`module.registerHooks`** in Node 24 non è ancora marcato come del tutto stabile. Se cambiasse, il piano B è
  impacchettare anche i test Node con esbuild (stessi alias da `tsconfig.json`), al costo di stack trace sul bundle
  (mitigabile con `sourcemap: 'inline'` + `--enable-source-maps`).
- **Il clock finto non misura le prestazioni.** Verifica la logica a una frequenza data (60/120Hz), non che il
  frame stia nel budget. Per le prestazioni resta il benchmark del sito.
- **Chrome headless ha un layout reale ma niente schermo**: le misure dipendono dalla viewport impostata. Per i test
  di scroll/layout fissare la viewport via CDP (`Emulation.setDeviceMetricsOverride`) quando serviranno.

## 6. Rischi e mitigazioni

| Rischio                                                          | Mitigazione                                                                                                                                                                                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stato globale a livello di modulo che "sporca" i test successivi | Un file di test = un processo (`node:test` lo fa di default) / una pagina (runner browser). Vedi `STRUTTURA.md` §4.                                                                         |
| Test che fissano un comportamento sbagliato                      | Fa testo il codice; la doc (`docs/data/**`, `store/readme.md`) guida cosa testare. Se divergono si aggiorna la doc; si chiede solo se il codice sembra un bug evidente (`STRUTTURA.md` §8). |
| Test fragili sui tempi                                           | Mai `setTimeout` con millisecondi arbitrari: in Node clock finto, in browser `settle()` (tick + frame).                                                                                     |
| Path di Chrome diverso tra macchine                              | Variabile `CHROME_PATH`, default al path macOS.                                                                                                                                             |
