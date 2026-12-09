# Piano a step

Ogni step è autosufficiente: si legge lo step, i documenti che cita, e si lavora senza rianalizzare la codebase.
A fine step si aggiorna il **log** in fondo (data, cosa è stato fatto, cosa è stato scoperto, decisioni prese).

Regole trasversali (`STRUTTURA.md` §8):

- se doc e codice divergono, **fa testo il codice**: il test fissa il codice e nello stesso step si aggiorna la doc;
- se il codice sembra un bug o un'incoerenza, **non si corregge e non si chiede subito**: si annota in
  `INCOERENZE.md` con un test `todo` che la riproduce, e si verifica tutto a lavoro finito (decisione 2026-12-09).

---

## Step 0 — Decisioni ✅ (2026-12-09)

- [x] Posizione dei test: `test/` alla radice.
- [x] Niente lint né typecheck sui test (`test/` fuori da `tsconfig.json`, negli `ignores` di ESLint).
- [x] `watch({ immediate: true })`: fa testo il codice, doc aggiornata.

Dettagli in `README.md` §1.

## Step 1 — Infrastruttura ✅ (2026-12-09)

Leggere: `STRUTTURA.md` (tutto), `MOB-JS.md` §2, `MOB-MOTION.md` §2.

- [x] `test/infra/node-setup.js` da `poc/node-setup.mjs`.
- [x] `test/infra/fake-browser.js` da `poc/fake-browser.mjs` + `warmup(hz)`.
- [x] `test/infra/browser-harness.js`: `test`, `eq`, `close`, `ok`, `frames`, `settle`, `done`; cattura degli
      errori non gestiti (`error`, `unhandledrejection`) come test falliti.
- [x] `test/infra/mob-js-app.js`: `mountApp({ components, layout, routes? })` → Promise risolta in `afterInit`.
- [x] `test/infra/browser-runner.js` da `poc/browser/run.mjs`: più file, una pagina per file, glob da riga di
      comando, errore di pagina = fallimento, viewport fissa.
- [x] Script npm `test`, `test:node`, `test:browser` (`STRUTTURA.md` §2).
- [x] `'test/**'` negli `ignores` di `eslint.config.js`; `test/` **non** in `tsconfig.json` (`STRUTTURA.md` §1).
- [x] Portare i 9 test del POC nella nuova struttura come smoke test.
- [x] Rimuovere `poc/` dopo che `npm test` è verde (deciso dall'utente: rimosso).

**Fatto quando**: `npm test` esegue Node + browser, 9/9 verdi, exit code 0; un test rotto apposta dà exit code 1
in entrambi i runner.

## Step 2 — Store (MobCore) ✅ (2026-12-09)

Leggere: `MOB-CORE.md` §1–§7.

- [x] Dichiarazione e lettura.
- [x] Scrittura (`set`, `update`, `quickSetProp`, Map/Set).
- [x] Reattività (`watch` + opzioni, `emit`, `emitAsync`, `computed` in tutte le forme).
- [x] Proxi e `setProxiReadOnlyProp`.
- [x] `bindStore`.
- [x] Ciclo di vita e memoria (`destroy`, `storeMap`).

**Fatto quando**: ogni voce di `MOB-CORE.md` §6 ha un test verde o un `todo` motivato; divergenze doc/codice
risolte (doc aggiornata), incoerenze annotate in `INCOERENZE.md`.

## Step 3 — Resto di MobCore (Node) ✅ (2026-12-09)

Leggere: `MOB-CORE.md` §8.

- [x] `checkEquality`, `cloneObj`.
- [x] `useNextLoop`, `useMicrotask`.
- [x] `debounce`, `throttle` (con `mock.timers` di `node:test`).
- [x] `LinkedList`.

**Fatto quando**: voci di §8 marcate "Node" coperte.

## Step 4 — MobMotion, calcolo puro ✅ (2026-12-09)

Leggere: `MOB-MOTION.md` §1, §3, §5 "Calcolo puro".

- [x] easing, `clamp`, utility.
- [x] stagger (default, radial, griglia, `from`), `createStaggers`.
- [x] spring config, default (`setDefault`/`getDefault`).
- [x] sequencer con `draw` a progressi noti.

## Step 5 — MobMotion con clock finto ✅ (2026-12-09)

Leggere: `MOB-MOTION.md` §2, §4, §5 "Con clock finto".

- [x] raf-utils di MobCore (`useFrame`, `useNextTick`, `useNextFrame`, `useFrameIndex`, `useCache`).
- [x] time tween, spring, lerp (60 e 120Hz in processi separati).
- [x] stagger su tween/spring.
- [x] sync timeline, async timeline.

**Fatto quando**: ogni animazione ha test di valore finale, Promise, interruzioni e invarianza 60/120Hz.

## Step 6 — MobJs base (browser)

Leggere: `MOB-JS.md` §2–§4, §7 "Base" e "Binding".

- [ ] inizializzazione, componenti, stato, `onMount`, refs.
- [ ] binding (`bindText`, `bindObject`, `bindEffect`, `bindProps`, eventi).

## Step 7 — MobJs struttura, memoria, router

Leggere: `MOB-JS.md` §5, §7 "Struttura", "Ciclo di vita e memoria", "Router".

- [ ] repeat (con/senza key, annidati), invalidate, slot.
- [ ] test di memoria con `MobJsInternal`.
- [ ] router.

## Step 8 — MobMotion DOM (browser)

Leggere: `MOB-MOTION.md` §3 "DOM", §5 "Browser".

- [ ] scroll trigger, parallax, pin.
- [ ] `mq`, `useVelocity`.
- [ ] plugin.

## Step 9 — Verifica delle incoerenze

Leggere: `INCOERENZE.md`.

- [ ] Per ogni voce: decidere con l'utente bug (correggere la libreria, togliere `todo`) o voluto (test che fissa
      il comportamento, doc aggiornata). Segnare esito e data.

## Step 10 — Opzionali (non pianificati)

- CI (serve Chrome + Node ≥ 22, `CHROME_PATH`).
- Firefox via WebDriver BiDi (`STRATEGIA.md` §5).
- Piano B per i test Node via esbuild se `module.registerHooks` cambiasse (`STRATEGIA.md` §5).

---

## Log di avanzamento

### 2026-12-09 — Analisi e proof of concept

- Analizzate le tre librerie; scelto lo stack vanilla (`STRATEGIA.md`).
- POC in `poc/`: store 4/4, tween 2/2 (60 e 120Hz), MobJs in Chrome headless 3/3.
- Scoperte: barrel `@mobCore` con side effect all'import; shim `Element`/`HTMLElement`/`NodeList` per lo store;
  prop avanzate con prefisso `__`; `setTimeout(0)` e non `setImmediate` nel clock finto; warm-up fps una volta per
  processo; MobJs non importabile in Node (`root.js`); wrapper da `htmlObject`; `delegateEvents` un evento per
  tick; `watch({ immediate })` asincrono via `emit`; `quickSetProp` salta la validazione ma fa scattare i watch.
- Scritti i documenti di questa cartella.

### 2026-12-09 — Step 0: decisioni

- `test/` alla radice; niente lint né typecheck sui test (Prettier sì).
- Doc vs codice: fa testo il codice, si aggiorna la doc. Applicato subito alle tre divergenze note dello store:
  `watch({ immediate })` (`store/readme.md`, `docs/data/mob-core/store.json`), snippet `useNextLoop`
  (`store/readme.md`), refuso `myProp` di `emitAsync` (`store/readme.md`, `docs/snippets/mob-core/emit-async*.js`).
- Prossimo: step 1 (infrastruttura).

### 2026-12-09 — Step 1: infrastruttura

- `test/infra/`: `node-setup.js`, `fake-browser.js` (+ `warmup(hz)`), `browser-harness.js`, `mob-js-app.js`,
  `browser-runner.js`. Script `test`, `test:node`, `test:browser`; `'test/**'` in `globalIgnores` di ESLint.
- Smoke test: `node/mob-core/store/smoke.test.js` (4), `node/mob-motion/clock/time-tween-smoke-{60,120}hz.test.js`
  (1+1, logica in `time-tween-smoke.shared.js`: una frequenza per processo), `browser/mob-js/counter-smoke.test.js`
  (3). `npm test` 9/9, exit 0, ~1s.
- Verificato exit 1 con: test rotto in Node, test rotto in browser, `done()` mai chiamato (timeout 10s), errore
  dopo `done()`, errore all'import prima dell'harness.
- Scoperte/decisioni:
    - `warmup(hz)` importa `mob-core/index.js` in modo dinamico (dopo gli shim) e avanza un frame alla volta fino a
      `useFps()` risolto: con il warm-up il tween da 500ms basta `advance(600)` (il POC usava 3000).
    - I file `*.shared.js` non matchano il glob `*.test.js`: si usano per parametrizzare per frequenza.
    - Runner: un bundle esbuild con `outbase: test/` e `outdir` per tutti i file; la pagina `/<file>.html` è
      generata dal server. Viewport 1280×800 DPR 1. Glob da CLI con `fs/promises.glob` (Node ≥ 22).
    - Errori di pagina: l'harness li registra come test falliti; il runner conta a parte solo quelli non già
      riportati (es. errore prima che l'harness sia caricato).
    - Limite: gli stack trace nel browser puntano al bundle, non al sorgente (sourcemap inline non applicata a
      `error.stack`). Un file che esplode all'import costa il timeout di 10s.
- Prossimo: step 2 (store).
- `poc/` rimosso su richiesta dell'utente; riferimenti nei documenti aggiornati a `test/infra/`.

### 2026-12-09 — Step 2: store

- `test/node/mob-core/store/`: `declaration`, `write`, `watch`, `computed`, `proxi`, `bind-store`, `lifecycle`
  (+ `helpers.js`: `nextLoop(n)`, `captureConsole(t)` che silenzia e cattura i warning). Rimosso lo smoke test dello
  store (coperto). `npm run test:node`: 132 pass, 4 todo, 0 fail.
- **Incoerenze** (test marcati `todo`, libreria non toccata), poi spostate in `INCOERENZE.md` §1–3:
    1. `store-proxi.js` `shouldFreeze`: `checkType(Object, value)` è falso per gli array → il ramo
       `Object.freeze([...value])` non è mai raggiunto; `proxi.list.push(2)` muta lo store senza reattività.
    2. `store-watch.js` `watchEntryPoint`: `watch` su prop inesistente senza bindStore → no-op silenzioso,
       `storeWatchWarning` irraggiungibile (set/emit/getProp invece avvisano).
    3. `store-set.js` `setObj`: `set('group', { x: { a: 1 } })` è accettato (controllo `dataDepth > 1`), mentre alla
       dichiarazione un oggetto dentro un gruppo dà warning di profondità.
- Comportamenti fissati (codice = spec), utili per gli step successivi:
    - `emit`/`immediate` passano la validation corrente (non `undefined`); `emitAsync` salta i watcher `wait`;
      `wait` disiscritto prima del loop viene eseguito comunque; `destroy` annulla i `wait` in coda.
    - `computed()` accoda un `emit` del target: il watcher del target riceve il valore iniziale al primo loop.
    - Proxi: scritture rifiutate (prop inesistente, read-only, target di computed, prop di store collegato) e
      oggetti congelati → `TypeError` in strict mode (ESM). Map/Set non congelati.
    - `__type: Object` si comporta come un gruppo (merge) e avvisa di usare `'any'` (doc: tipo omesso di proposito).
    - `__transform(value, previous)` non si applica al valore iniziale; il valore iniziale è impostato anche se
      fallisce la validazione con `__strict`.
    - bind circolare diretto: scatta prima il controllo conflitti ("prop conflict"), non quello circolare.
    - `__type` Element/HTMLElement/NodeList: in Node `isElement` usa `Document`, assente → `todo`, da fare in browser.
- Doc aggiornata (`store/readme.md`, `docs/data/mob-core/store.json`): `__transform`, `__strict` alla dichiarazione,
  watcher del target di un computed; `quickSetProp` con opzioni `emit`/`fireComputed` (solo readme: nel sito non c'è
  la sezione).
- Deciso con l'utente: le incoerenze non si correggono ora, si raccolgono in `INCOERENZE.md` e si verificano a
  lavoro finito. Messaggi `todo` nel formato `INCOERENZA <n> (…/INCOERENZE.md): …`.
- Prossimo: step 3.

### 2026-12-09 — Step 3: resto di MobCore (Node)

- `test/node/mob-core/utils/`: `next-loop` (useNextLoop/useMicrotask), `debounce-throttle`, `equality-clone`
  (checkEquality, cloneValueOrGet, deepClone), `linked-list`. 42 test: 40 pass, 2 todo.
- Scoperte/decisioni:
    - `throttle` misura con `performance.now()`, che `mock.timers` non controlla: nel test un orologio finto avanza
      1ms alla volta insieme a `mock.timers.tick(1)`. L'orologio parte da 1000 perché `throttle` tratta
      `lastRan === 0` come "mai eseguito" (in browser irrilevante).
    - `useNextLoop`/`useMicrotask` usano un `Set`: la stessa funzione accodata due volte nello stesso batch gira una
      volta; le funzioni accodate durante il flush vanno al batch successivo.
    - `checkEquality` per `Map` confronta i valori per riferimento, per `'any'` in profondità (anche Map annidate).
    - `LinkedList`: ogni test verifica avanti/indietro/size/first/last con un solo helper (`assertList`).
- Incoerenze annotate: 4 (`deepClone` mai usato; `update({ clone })` è superficiale), 5 (`LinkedList`: i nodi
  rimossi restano nel `WeakSet` e alterano `size`).
- MobCore in Node completo, esclusi raf-utils (step 5, con clock finto) e handler DOM (browser, bassa priorità).
- Prossimo: step 4 (MobMotion, calcolo puro).
- Su richiesta dell'utente corrette subito le incoerenze 4 e 5: `LinkedList` toglie i nodi rimossi da `#nodes`
  (test di regressione verificato rosso sul codice precedente); `deepClone` resta non usato, doc di `update({ clone })`
  precisata come copia superficiale. 41 test utils, 0 todo.

### 2026-12-09 — Incoerenze MobCore: voce 1

- Analizzato il percorso degli array letti via proxi (store, MobJs, app): bug confermato, intento documentato
  ovunque. Corretto `shouldFreeze` in `store-proxi.js`; 5 test in `proxi.test.js` al posto del `todo`. Dettagli in
  `INCOERENZE.md` §1. Suite: 178 pass, 3 todo.
- Verifica live dell'utente sulle pagine coinvolte: tutto regolare.

### 2026-12-09 — Incoerenze MobCore: voce 2

- Analisi: silenzio su prop mancante anche in `getProp`/`emit`/`emitAsync` con `bindStore`, e accumulo di unsubscribe
  vuoti con `watch`. Corretti i quattro entry point (`store-watch.js`, `store-get.js`, `store-emit.js`); nuovo
  `missing-prop.test.js`. Dettagli in `INCOERENZE.md` §2. Suite: 191 pass, 2 todo.
- Verifica live dell'utente: nessun warning nuovo.

### 2026-12-09 — Incoerenze MobCore: voce 3

- Off-by-one nel controllo di profondità di `setObj` (`store-set.js`): corretto, test aggiornati, doc precisata.
  Nessun impatto su app e librerie (scanner delle dichiarazioni). Dettagli in `INCOERENZE.md` §3.
- Incoerenze di MobCore tutte chiuse (1, 2, 3 corrette; 4 decisa; 5 corretta). Resta il `todo` dei tipi DOM
  (browser). Prossimo: step 4 (MobMotion, calcolo puro).

### 2026-12-09 — Step 4: MobMotion, calcolo puro

- `test/node/mob-motion/pure/`: `easing` (31 ease: estremi, valori noti, monotonìa/overshoot, simmetria In/Out,
  `getTweenFn`), `utils` (`animation-utils`, `mergeDeep`, `MobMotionCore.clamp`), `stagger` (`getStaggerFromProps` →
  `setStagger`: tutti i `from`, griglia col/row, radial come distanza di Chebyshev, scala sugli fps), `create-stagger`
  (`MobTween.createStaggers`: type equal/start/end/center, each, from, griglia, fallback), `defaults`
  (`setDefault`/`getDefault`/`printDefault`, preset spring, propagazione allo store di MobCore).
  `test/node/mob-motion/clock/sequencer.test.js`: `draw({ useFrame: true })` + un frame finto per consegnare i valori.
  Suite Node: 309 test, 305 pass, 4 todo.
- Infrastruttura: shim `Document` in `node-setup.js` (`isElement` lo usa: `createStaggers` esplodeva in Node).
- Doc aggiornata (fa testo il codice): default `mq` (`xLarge: 1600`, `xxLarge: 1980`, non 1400), `throttle` 60 (non
  100), `usePassive` false, `deferredNextTick` true: `docs/snippets/mob-motion/default-{media,throttle,passive}.js`,
  `docs/data/mob-motion/defaults.json`, JSDoc di `core.js` e `setup.js`.
- Scoperte/decisioni:
    - Il sequencer consegna i valori con `MobCore.useFrame`; `draw` senza `useFrame` passa prima da `useNextTick` (2
      frame). Per questo il test sta in `clock/`.
    - `add(fn, time)`: al primo draw scatta sempre (forzato, direzione in base alla posizione); poi solo superando la
      soglia (arrivarci esattamente non basta). `setStretchFactor` scala segmenti, label e `add`, non `getDuration`.
    - `goTo` accetta `start`/`end` fuori da `[0, duration]` senza warning (validati solo come numeri): non testato, la
      doc non dice nulla.
    - Lo stagger è scalato su `instantFps` (60 di default senza warm-up): nei test si forza con
      `MobCore.store.quickSetProp('instantFps', …)`.
    - Helper `captureConsole` importato da `test/node/mob-core/store/helpers.js` anche nei test di MobMotion.
- Incoerenze annotate: 6 (`from` numerico e `random` non scalano `each` sugli fps), 7 (`setDefault` riparte dai
  default a ogni chiamata: nell'app `MobPageScroller` annulla il `defaultMq: tablet` di `main.js`).
- Prossimo: step 5 (MobMotion con clock finto).

### 2026-12-09 — Incoerenze MobMotion: voce 6

- `from` numerico e `'random'` ora scalano `each` sugli fps come gli altri (`get-default-stagger.js`); `getRandomChoice`
  calcolato solo per `'random'`. Test di regressione in `stagger.test.js` (3 rossi sul codice precedente). Impatto
  nell'app: solo `animated-pattern/n0` variante random su schermi ≠ 60Hz. Dettagli in `INCOERENZE.md` §6. Suite:
  310 test, 308 pass, 2 todo.

### 2026-12-09 — Incoerenze MobMotion: voce 7

- `setDefault` parte dai valori correnti invece che dai default di fabbrica; un valore non valido lascia quello
  corrente (decisioni dell'utente). `setup.js`, `set-up-validation.js`. Effetto nell'app: il `defaultMq: tablet` di
  `main.js` ora vale davvero → `scroller/n0`, `scroller/n1` attivi da 768px. `defaults.test.js` riscritto con
  ripristino per test (`setForTest`); 5 rossi sul codice precedente. Doc `defaults.json` precisata. Dettagli in
  `INCOERENZE.md` §7. Suite: 313 test, 312 pass, 1 todo (tipi DOM dello store, browser).
- Incoerenze di MobMotion trovate allo step 4 tutte chiuse. Prossimo: step 5 (MobMotion con clock finto).

### 2026-12-09 — Step 5: MobMotion con clock finto

- `test/node/mob-core/raf/`: `raf-utils.test.js` (17: `useFrame`, `useNextTick`, `useNextFrame`, `useFrameIndex`,
  `useCache`, stop del loop a coda vuota, `deferredNextTick`) e `first-run-{60,120}hz.test.js` (primo avvio del loop).
- `test/node/mob-motion/clock/`, tutti `<nome>.shared.js` + `<nome>-{60,120}hz.test.js`:
    - `time-tween` (sostituisce lo smoke): durata, valore finale, frame, easing intermedi, `onComplete`, unsubscribe,
      interruzione, `stop`, `pause`/`resume`, `set`, `setImmediate`, `goFrom`, `goFromTo`, `relative`, `reverse`,
      valori funzione, `immediate`, `updateEase`, `resetData`, `destroy`;
    - `spring-lerp`: traiettorie contro riferimento misurato a 60Hz (`REFERENCE`; tolleranza 6 per la spring, 2.5 per il
      lerp: errore di discretizzazione, non bug), preset, `configProps`, `updateConfig`/`updateConfigProp`,
      `updateVelocity`/`updatePrecision`, cambio di destinazione in corsa, `stop`, `pause`, `set`, `goFrom`/`goFromTo`;
    - `stagger-clock`: distanza tra elementi in ms uguale a 60/120Hz (`subscribe` e `subscribeCache`), `waitComplete`,
      `from: 'end'`, `onComplete` per elemento, `stop` con e senza `clearCache`, `pause`;
    - `sync-timeline`: `play`, `onUpdate`, eventi, `repeat`, `yoyo`, `playReverse`, `playFrom`/`playFromReverse`,
      `pause`, `reverse`, `stop`, `useCurrent`, `destroy`;
    - `async-timeline`: sequenza `goTo`/`add`/`addAsync`, gruppi, `repeat`+`yoyo`, `suspend`, `playFrom(label)`,
      `playReverse`, `pause`, `stop`, `reverseNext`, `destroy`.
- Infrastruttura: `pendingFrames()` in `fake-browser.js`; shim `Document` in `node-setup.js`; `clock/helpers.js`
  (`setupClock`: warmup + loop oltre i 2000ms del primo avvio, vedi voce 8; `track` che gestisce sempre la
  rejection; `flush`).
- Incoerenze nuove: 8 (primo avvio del loop a 120Hz, tempo al doppio), 9 (due chiamate nello stesso tick: Promise
  pendente; time tween e sync timeline), 10 (stagger con meno `onComplete` che subscriber: TypeError), 11 (sync
  timeline con `repeat: 1`: fine anticipata di mezzo frame), 12 (async timeline: rejection interna a ogni `play()`,
  Promise pendente). Tutte con test `todo`.
- Doc allineata al codice: Promise con chiamate in corsa (`tween-spring-lerp.json`), `isPaused()` al posto di
  `isSuspended()` (`sync-timeline.json`), `label({ name })` e refuso in `async-timeline-set-tween.js`, rimosso lo
  snippet orfano `async-timeline-sync.js` (`sync` tolto in `e4ce9d28e`).
- Note per chi scrive test: i valori arrivano con `useFrame` (un frame dopo il calcolo); `unsubscribe`/`stop`
  lasciano passare il valore del frame già in coda; lo stagger va provato con `instantFps` forzato alla frequenza.
- Fuori dallo step (restano in `MOB-MOTION.md` §5): master sequencer e scroller tween pilotati a mano.
- Suite: 510 test, 494 pass, 16 todo, 0 fail.
- Prossimo: step 6 (MobJs base, browser) oppure step 9 sulle incoerenze 8–12.

### 2026-12-09 — Incoerenze MobMotion: voce 11

- Sync timeline: il mezzo frame di anticipo (voluto tra i giri) non scatta più alla fine con `repeat: 1`.
  `mob-sync-timeline.js`, `#updateTime`. Il `todo` è diventato test di regressione; `reverse()` verifica 0 esatto;
  tolleranze di fine adeguate (+1 frame al massimo). Dettagli in `INCOERENZE.md` §11.
- Suite: 510 test, 496 pass, 14 todo, 0 fail.

### 2026-12-09 — Incoerenze MobCore: voce 8

- Loop di MobCore: la compensazione del lag ricalcolava l'offset a ogni frame e forzava passi da `round(1000/fps)`,
  falsando la velocità per tutta la sessione del loop (x2 al primo avvio a 120Hz, x0,96 / x1,02 dopo ogni lag).
  Decisione dell'utente: nessun recupero del tempo perso (caso principale: cambio di workspace del Mac). Ora il lag
  conta un frame e poi il tempo scorre reale; il primo frame conta 0. `handle-frame.js`. Test nuovi in
  `test/node/mob-core/raf/lag.shared.js`; `first-run-120hz` da `todo` a regressione. Dettagli in `INCOERENZE.md` §8.
- Suite: 520 test, 507 pass, 13 todo, 0 fail (stabile su 3 esecuzioni).

### 2026-12-09 — Incoerenze MobMotion: voce 9

- Time tween resta a restart pulito (decisione dell'utente, motivo: async timeline). Corretta la Promise pendente con
  due chiamate nello stesso tick: `mob-time-tween.js` (`#startRaf`), `mob-sync-timeline.js` (`play`, `playReverse`,
  `playFrom`, `playFromReverse`). Dettagli in `INCOERENZE.md` §9.
- Voce 12 precisata: nel browser la rejection interna di `play()` non arriva in console (`catchAnimationReject`);
  resta il difetto della Promise pendente.
- Suite: 520 test, 511 pass, 9 todo, 0 fail (stabile su 2 esecuzioni).

### 2026-12-09 — Voce 9 rivista: una Promise per corsa

- Nuova decisione dell'utente: le chiamate fatte durante una corsa restituiscono la Promise della prima chiamata, che
  si risolve alla fine della corsa e viene rifiutata solo da uno stop esplicito. Vale per time tween, spring e lerp.
- Time tween: `#interrupt`, `#runId`, `#doAction` sincrona. Spring/lerp: restituiscono `#currentPromise`.
- Sync timeline: `#startId` (con due chiamate diverse nello stesso tick ora parte l'animazione dell'ultima chiamata;
  `stop` annulla l'avvio in attesa).
- Doc `tween-spring-lerp.json` aggiornata. Dettagli in `INCOERENZE.md` §9.
- Suite: 538 test, 529 pass, 9 todo, 0 fail (stabile su 2 esecuzioni).

- Verifica finale voce 9: corretti `goTo` + `stop` e `goTo` + `immediate` nello stesso tick (`#startRaf` di tween, spring, lerp).
  `setImmediate` in corsa rifiuta (voluto: utility senza Promise per la timeline), `immediate: true` risolve. Suite: 548 test, 539 pass, 9 todo, 0 fail.

### 2026-12-09 — Async timeline: delay più lungo del gruppo in freeMode

- Regressione segnalata dalla pagina di prova `freemode.js` (progetto mob-project): in un gruppo senza `waitComplete` un tween
  con `delay` più lungo del gruppo non partiva più. Causa: controllo "delay overrun" del commit `8f202c0aa`, non le
  modifiche della voce 9.
- Decisione: il controllo resta, ma è disattivato in `freeMode` (`#loopOnDelay`). Il tween in ritardo parte se la
  timeline è ancora in corsa quando il delay scade.
- Test nuovi in `async-timeline.shared.js` (freeMode true/false), doc `async-timeline.json` aggiornata.
- Suite: 556 test, 547 pass, 9 todo, 0 fail.

### 2026-12-09 — Async timeline: tween in ritardo fuori dal gruppo (regola unica)

- Regressione segnalata da `timlineMixTest.js` (mob-project), senza freeMode: in un gruppo `waitComplete: false` il tween
  con `delay` più lungo del gruppo (`tweenBox2`, delay 1000 contro 850ms) non partiva più. Stessa causa della voce
  precedente: controllo "delay overrun" di `8f202c0aa`, arrivato in mob-project con l'aggiornamento della libreria di
  oggi (la copia committata lì è dell'11 luglio). Verificato nel clock finto: versione di luglio ruota, `5cbbe3380` e
  attuale no; resto della timeline identico.
- Decisione (utente): il tween in ritardo parte sempre a delay scaduto, con o senza freeMode (sostituisce la
  decisione precedente, solo freeMode). Scartato solo se nel frattempo:
    - un passo successivo ha usato lo stesso tween (`#tweenClaims`: ogni passo registra un id per tween);
    - la direzione è cambiata (`#isReverse` diverso, o `reverseNext` in attesa);
    - la timeline è stata fermata o riavviata (`sessionId`, già in `resolveTweenPromise`).
- Test in `async-timeline.shared.js`: parte a delay scaduto (freeMode true/false), scartato con stesso tween usato dopo,
  con `reverseNext`, con `stop()`. Ogni caso verificato contro il codice precedente e contro "nessun controllo".
  Doc `async-timeline.json` aggiornata (`delay`, `freeMode`).
- Suite: 592 test, 591 pass, 1 todo, 0 fail.

### 2026-12-09 — Revisione di MobMotion contro `dev`

- Diff di `src/js/mob/mob-motion` con `dev`: modifiche coerenti con le decisioni registrate qui e in `INCOERENZE.md`.
- Trovato e corretto: spring e lerp, `goTo` + `stop` + `goTo` nello stesso tick al primo avvio, seconda Promise
  pendente (`#startRaf`, ordine del controllo `#fpsInLoading`). Test in `spring-lerp.shared.js`. Dettagli in
  `INCOERENZE.md` §9.
- App: `route-loader.js` non disabilita più il loader quando una nuova navigazione interrompe il fade-out (contatore
  di navigazione). Non verificato in browser.
- Da valutare (non corretto): async timeline, con un `delay` più lungo di un giro intero `isOverridden` non è
  controllato se la timeline è tornata allo stesso indice.
- Suite: 596 test, 595 pass, 1 todo, 0 fail.

### 2026-12-09 — MobMotion: pulizia responsabilità (nessun cambio di comportamento)

- Async timeline: `stop()` = `#transitionToStopped` + `#rejectPromise` + `#resetTweens` (nuovo, privato). `play()`
  senza freeMode usa `#resetTweens` invece di staccare/riattaccare `#currentReject` attorno a `stop()`.
- Async timeline: commenti di `play()`/`playReverse()` allineati al codice (`play()` attende gli fps e poi ferma; la
  catena `#run()` precedente si ferma sul `sessionId`, non su `#isStopped`).
- Spring e lerp: `#clearPromise()` come nel time tween; onComplete, `immediate`, `clearCurretPromise` e `stop` chiudono
  la Promise prima di risolverla/rifiutarla.
- Restano solo annotati: `setupValidation` ignora `fallback` per `deferredNextTick`/`usePassive`/`throttle` (doppia
  lettura dallo store di MobCore); controlli di `#loopOnDelay` estraibili in un metodo; `getEachByFps` calcolato due
  volte nello stagger; quattro nomi per lo stesso schema "avvio superato durante l'attesa degli fps" (`#runId`,
  `#currentPromise`, `#startId`, `#sessionId`).
- Suite: 596 test, 595 pass, 1 todo, 0 fail (2 esecuzioni); browser 3/3.
