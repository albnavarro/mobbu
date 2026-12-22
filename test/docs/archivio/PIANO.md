# Archivio — piano dei test a step

Storico chiuso (2026-12-09 – 2026-12-13): come è stata costruita la suite, step per step, con il log delle scoperte e
delle decisioni. Tutti gli step sono conclusi. Non si aggiorna: per scrivere test oggi si parte da
`test/docs/README.md`.

- "`INCOERENZE.md` §n" e "INCOERENZA n" sono le voci di `INCOERENZE.md` in questa cartella.
- `STRUTTURA.md`, `STRATEGIA.md` e `MOB-*.md` sono in `test/docs/`. File, conteggi e tempi sono quelli della data.
- Lo step 10 (opzionali) resta aperto in `test/docs/README.md` §2 e `STRATEGIA.md` §5.

---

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
- [x] Scrittura (`set`, `update`, Map/Set; `quickSetProp` rimosso, INCOERENZA 57).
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

## Step 6 — MobJs base (browser) ✅ (2026-12-10)

Leggere: `MOB-JS.md` §2–§4, §7 "Base" e "Binding".

- [x] inizializzazione, componenti, stato, `onMount`, refs.
- [x] binding (`bindText`, `bindObject`, `bindEffect`, `bindProps`, eventi).

## Step 7 — MobJs struttura, memoria, router ✅ (2026-12-10)

Leggere: `MOB-JS.md` §5, §7 "Struttura", "Ciclo di vita e memoria", "Router".

- [x] repeat (con/senza key, annidati), invalidate, slot.
- [x] test di memoria con `MobJsInternal`.
- [x] router.

## Step 8 — MobMotion DOM (browser) ✅ (2026-12-10)

Leggere: `MOB-MOTION.md` §3 "DOM", §5 "Browser".

- [x] scroll trigger, parallax, pin.
- [x] `mq`, `useVelocity`.
- [x] plugin (2026-12-10): senza doc, comportamento atteso dall'intento dei moduli (decisione dell'utente);
      `test/browser/mob-motion/plugin/`. INCOERENZE 23–26.

## Step 9 — Verifica delle incoerenze ✅ (2026-12-10)

Leggere: `INCOERENZE.md`.

- [x] Per ogni voce: decidere con l'utente bug (correggere la libreria, togliere `todo`) o voluto (test che fissa
      il comportamento, doc aggiornata). Segnare esito e data. Tutte le 26 voci hanno un esito; nessun `todo` aperto.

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
      `MobCore.store.set('instantFps', …)` (prima `quickSetProp`, rimosso: INCOERENZA 57).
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

### 2026-12-10 — Step 6: MobJs base (browser)

- `test/browser/mob-js/`: `component` (13: tag sostituito, stato iniziale, id, `debug`, `htmlObject`/`htmlString`,
  componente async, props di default/`staticProps`, attributi sul nodo componente), `initialize` (5: wrapper con
  componenti, rotta index in `contentId`, `afterInit` una volta, `componentDefaultProps.scoped` e override),
  `lifecycle` (11: `onMount` ordine/`element`/`scoped`/async/errore, cleanup, `remove`, `getRef`/`getRefs`),
  `state` (16 + 2 todo: `setState`/`updateState` con chiave stringa e proxi, proxi, `watch`, `computed`,
  `freezeProp`, `emit`/`emitAsync`, props non scrivibili dal figlio, watcher del componente rimosso), `bind` (17:
  `bindText`, `bindObject`, `bindEffect` in tutte le forme e su nodo componente, `bindProps` proxi/esplicito,
  `unBind`, `bindStore` con store esterno e `mainStore`), `events` (7 + 2 todo: `bindEvents`, `delegateEvents`,
  un evento per tick anche tra i due moduli, `:force`, errore nel callback).
- `test/browser/mob-core/store-dom-types.test.js` (4): `__type` Element/HTMLElement/NodeList, costruttori e stringhe;
  chiude il `todo` dello step 2 (in Node resta un commento che rimanda qui).
- Infrastruttura: `test(name, fn, { todo })` e `captureConsole(fn)` nell'harness; il runner conta i `todo` a parte (come
  `node:test`) e ne mostra la prima riga d'errore; `mountApp({ afterInit, options })` per passare altri parametri di
  `inizializeApp`.
- Incoerenze nuove: 13 (`freezeProp` aggirato da chiave proxi e scrittura sul proxi), 14 (`preventDefault` nei
  callback di `bindEvents`/`delegateEvents` senza effetto: il callback gira dopo `await tick()`).
- Doc allineata al codice: `exportState` → `props` (`bind-props`, `static-props`, `data-attribute`); `props` di
  `bindProps` con `observe` riceve solo gli stati osservati; `unBind` agisce sui bindProps che alimentano il
  componente che lo chiama; `style` di `htmlObject` in kebab-case/custom property (`setProperty`; `paddingTop` è
  ignorato) con snippet corretto; tipi dello store: `'HTMLElement'` e `'Any'` con apici (readme e `store.json`).
- Note per chi scrive test: `getRef` dà il primo nodo in ordine di documento; `onMount` dei figli prima del padre
  (non scoped); `unBind` va chiamato dal figlio; il blocco "un evento per tick" è condiviso tra `bindEvents` e
  `delegateEvents`; i componenti async e gli `onMount` async sono completati prima di `afterInit`.
- Non coperti (restano in `MOB-JS.md` §7): `getPropsFromParent` (usato dai web component), `value`/`index` nei
  callback degli eventi (repeat, step 7). Lo snippet `web-component-definition.js` usa ancora `name`/`exportState`: da
  sistemare quando si testano i web component.
- Suite: Node 595 pass, 0 todo; browser 8 file, 76 pass, 4 todo, 0 fail (stabile su 3 esecuzioni).
- Prossimo: step 7 (struttura, memoria, router) oppure step 9 sulle incoerenze 13–14.

### 2026-12-10 — Output dei test unificato

- Richiesta dell'utente: i test browser comparivano dopo il sommario Node con uno stile diverso. Ora un solo formato
  (`test/infra/report.js`) per entrambi: intestazione `Node` / `Browser (Chrome headless)`, titolo per macro-blocco
  (`MobCore · store`, `MobMotion · calcolo puro`, `MobJs · componenti nel browser`, …), file, test con durata, sommario
  sulla stessa riga.
- Node: reporter `test/infra/node-reporter.js` (`--test-reporter`); stampa un file alla volta al suo `test:summary`
  (il `file` dei test può essere il `*.shared.js`). Browser: `browser-runner.js` usa lo stesso formato; i
  `console.error` della pagina ora sono sotto il file che li produce; l'harness registra la durata dei test.
- `npm test` chiama i runner direttamente (niente intestazioni di npm). Verificato: test rotto e `todo` in Node, test
  rotto e `console.error` in browser, exit code 1 in entrambi. `STRUTTURA.md` §2 aggiornato.

### 2026-12-10 — Test per libreria

- Richiesta dell'utente: lanciare separatamente i test di MobCore, MobMotion, MobJs. Launcher `test/infra/run.js`
  (`core`, `motion`, `js`, combinabili); script `test:core`, `test:motion`, `test:js`; `npm test` ora usa lo stesso
  launcher con tutte le librerie.
- Differenza rispetto a prima: il browser gira anche se i test Node falliscono (prima `&&`), exit code 1 se uno dei
  due fallisce. Verificato con un test rotto in `browser/mob-core` e con una libreria sconosciuta.
- Conteggi: core 220 Node + 4 browser; motion 375 Node; js 76 pass + 4 todo browser.

### 2026-12-10 — Incoerenze MobJs: voci 13 e 14

- 13 (`freezeProp`): corretta. Chiave estratta prima del controllo in `setState`/`updateState`; nello store di MobCore
  insieme `frozenProp` con `freezeProp`/`unFreezeProp` (set, update e proxi saltati in silenzio), aggiornato da
  `freezePropById`/`unFreezePropById` di MobJs. Vale anche per il render di repeat/invalidate. Nuovo
  `test/node/mob-core/store/frozen-prop.test.js`; doc `freeze-prop.json`, `store/readme.md`.
- 14 (`preventDefault` nei callback): voluto, documentato; tolti i `preventDefault` inefficaci da snippet e app.
- Nuovi test verificati rossi sul codice precedente (13). Typecheck e lint puliti sui file toccati.
- Suite: Node 599 pass, 0 todo; browser 8 file, 81 pass, 0 todo, 0 fail. Nessuna incoerenza aperta.
- Prossimo: step 7 (MobJs struttura, memoria, router).

### 2026-12-10 — Step 7: MobJs struttura, memoria, router

- `test/browser/mob-js/`: `repeat` (16: con/senza key, riordino/inserimento/rimozione con nodi e componenti preservati,
  nodi nativi, `clean`, before/afterUpdate, annidati, eventi con `current` e value/index), `invalidate` (11: solo
  prop osservate, componenti distrutti e ricreati, un re-render per tick, render che restituisce array, annidati,
  repeat dentro invalidate, `getRefs` aggiornati), `structure` (18 + 3 todo: slot con e senza nome, utility per
  nome e per id, metodi, `getChildren`, `getParentId`, `watchParent`, `getTree`, `renderComponent`, `removeDOM`,
  `removeAndDestroyById`), `memory` (7: snapshot delle Map/Set di `MobJsInternal` uguale dopo cambio rotta, andata e
  ritorno ripetuti, repeat svuotato, aggiornamenti ripetuti, `remove`), `router` (17 + 1 todo).
- Infrastruttura: `routeLoaded(label)` e `navigate(url, { params, skipTransition })` in `mob-js-app.js`: attendono
  `onRouteLoading(false)`, non `afterRouteChange`, che scatta prima di `pageTransition` e del titolo.
- Incoerenze nuove: 15 (slot: `getParentId`/`getChildren`/`watchParent` usano il contenitore dello slot, `bindProps`
  il dichiarante), 16 (`loadUrl` verso l'hash corrente lascia parametri e `skipTransition` alla navigazione successiva).
- Note per chi scrive test:
    - un repeat senza key riusa i nodi per posizione: il contenuto va legato con `bindObject`/`bindProps`, un valore
      letto una volta da `current` non si aggiorna (come dice la doc);
    - value/index nei callback degli eventi arrivano solo sui **componenti** del repeat; sui nodi nativi `undefined`/`-1`
      (usare `current`);
    - `setStateByName`/`setStateById` funzionano solo sulle `props` (stato esportato), sullo `state` avvisano;
    - `removeAndDestroyById({ id })` vuole un oggetto; `removeDOM` svuota il nodo senza toglierlo;
    - durante `pageTransition` il clone della pagina vecchia ha anch'esso `id="content"`;
    - `redirect` riceve `location.hash` (con `#` e parametri).
- Doc allineata al codice: `redirect` (`routing.json`, snippet), `removeDOM` (`remove-dom.json`), descrizione di
  `renderComponent` (`render-dom.json` descriveva `removeDOM`), `getChildren` (tag), `html` → `htmlString` (`utils.json`,
  `utils-html.js`); snippet con API rimosse o sbagliate: `render-component.js`, `runtime.js`, `routing-async-function.js`,
  `bind-store.js` (`html`), `route-inizialization.js` (`name` → `hash`), `invalidate.js`, `refs-invalidate.js`
  (`.join('')` su elementi).
- Non fatto, da decidere: snippet orfani (non referenziati da `docs/data`) che usano ancora `html`: `bind-effect-2`,
  `bind-props-force`, `component`, `html`, `repeat-no-key`, `repeat-with-key`, `routing-function`, `slot-props`,
  `syncParent`, `watch-proxi`, `watchSync`; molti snippet referenziati importano ancora `html` senza usarlo.
- Non coperti: `restoreScroll`, rimozione DOM esterna, componenti utente / web component, `getPropsFromParent`.
- Suite: Node 599 pass; browser 12 file, 147 pass, 4 todo, 0 fail (stabile su 3 esecuzioni).
- Prossimo: step 8 (MobMotion DOM) oppure step 9 sulle incoerenze 15–16.

### 2026-12-10 — Incoerenze 15 e 16

- 15 (slot e padre): **voluto, documentato**. La relazione padre/figlio segue il DOM ed è usata da
  `removeAndDestroyById`; `bindProps` resta del dichiarante. Nota sugli slot in `get-parent-id`, `get-children`,
  `watch-parent`, `slot` (docs/data). I 3 `todo` sostituiti da test sul comportamento e da un test che distrugge il
  solo contenitore.
- 16 (`loadUrl` verso l'hash corrente): **corretto** in `route/router.js`; test su link e su `history.back()`.
- Suite: Node 599 pass; browser 13 file, 157 pass, 0 todo, 0 fail.

### 2026-12-10 — Step 8: MobMotion DOM (browser)

- `test/browser/mob-motion/`: `scroll-trigger` (18 + 1 todo: proprietà built-in e unità, start/end con offset e
  `-height`, reverse, eventi all'init e in sequenza, onTick, tween/sequencer, dynamic*, refresh, trigger/applyTo,
  breakpoint, lerp, force3D, destroy), `parallax` (11 + 1 todo: formula, range, align, reverse, onSwitch, opacity,
  fuori viewport, tween), `pin-marker` (2), `core-dom` (5: `mq`, `setDefault` dei breakpoint e `defaultMq`,
  `useVelocity` con pointermove sintetici).
- Infrastruttura: `test/infra/mob-motion-dom.js`. Scroll reale della finestra (viewport 1280×800 del runner);
  `scrollToY` attende l'evento scroll e 3 frame (con `scrollEnd: true` anche il debounce di fine scroll, ~200ms);
  `scrollGradually` scorre a 20px per frame dove conta la velocità (anticipo del pin).
- Note per chi scrive test:
    - durante lo scroll il transform ha il prefisso `translate3d(0px, 0px, 0px)` (force3D), tolto a fine scroll;
    - le subscribe dei tween pilotati dallo scroller arrivano qualche frame dopo: attendere la fine scroll;
    - un valore uguale al precedente non viene ridisegnato (es. tween allo start al primo scroll);
    - all'init scatta un evento che descrive la posizione (leaveBack / enter / leave);
    - il pin si attiva in anticipo in proporzione alla velocità: un salto di scroll grande lo attiva prima dello start;
    - un timeout di 10s per file: tanti scroll con `scrollEnd` vanno divisi tra file.
- Incoerenze nuove: 17 (`destroy` azzera tutto lo style inline), 18 (parallax `align` numerico dal bordo alto, la doc
  dice dal basso).
- Doc allineata al codice: `useVelocity` (parametri `pointerEnd`, `clientX/Y`, `rawSpeed*`), `mq` documentato in
  `utils.json` (snippet nuovo `mq.js`), eventi all'init (`scroll-trigger.json`), commenti degli snippet
  `parallax-on-switch.js` (`in-back`) e `parallax-align.js`, `xxLarge` nei tipi di scrollTrigger/parallax.
- Rimandati: plugin (manca la doc), `move()` e scroller diverso da window (si usano tramite i plugin).
- Prossimo: decidere le incoerenze 17–18, poi step 9.

### 2026-12-10 — Incoerenze 17 e 18

- 17 (`destroy` azzera lo style inline): **corretto**, reset mirato in `mob-scroller.js` (built-in: proprietà applicata
  e `will-change`; tween: tutto, come `refresh`) e `mob-scroller-pin.js` (stili copiati dal pin trasposto).
- 18 (parallax `align` numerico): **corretto** come la doc, percentuale dal bordo basso.
- Suite MobMotion: Node 375 pass; browser 4 file, 39 pass, 0 todo.

### 2026-12-10 — ScrollTrigger collegati (`move`)

- `test/browser/mob-motion/scroll-trigger-move.test.js` (5 + 1 todo): schema di `horizontal-scroller.js` (~riga 1080) e
  dello snippet `scroll-trigger-move.js` costruito a mano senza plugin: padre con pin che trasla una riga di sezioni,
  `onTick` → `move` su due figli con `scroller` = riga e `direction: 'horizontal'`.
- Incoerenza nuova: 19 (`move({ value: 0 })` ignorato, i figli restano all'ultimo valore dopo un salto allo start).
- Doc: `fromTo` tolto dallo snippet `scroll-trigger-move.js`, dal tipo `scroll-trigger-type.d.ts` e dal JSDoc di
  `scroller.js`/`mob-scroller.js` (nessun codice lo legge).
- Nota: questo file è vicino al timeout di 10s per file (~7s): passo lento solo dove si attraversano start/end del pin.
- Suite: Node 599 pass; browser 18 file, 201 pass, 1 todo.
- 19 **corretta** (`move` e `#updateEndValue`: `=== undefined` al posto del falsy). Suite: Node 599 pass; browser 18 file,
  202 pass, 0 todo.

### 2026-12-10 — Master sequencer

- `test/node/mob-motion/clock/master-sequencer.test.js` (8): draw inoltrato ai figli, getType, getDuration/setDuration,
  getLabels/setStretchFactor (il parametro è la durata di destinazione, non un fattore), onStop con isLastDraw, con
  createStaggers (ogni figlio nella sua finestra), dentro una sync timeline, destroy.
- Nessuna incoerenza nuova.

### 2026-12-10 — Verifica di robustezza rispetto ai tempi

Spunto: `useVelocity` in `core-dom.test.js` passava su Mac e falliva su Linux (direzione a 0: soglia legata alla
velocità, primo intervallo casuale perché il primo evento sintetico parte fuori dal rAF). Corretto il test (spostamenti

> 60px per evento, timeout del ritorno a 1 a 5s).

- **Runner, modalità stress** (opzionale, `STRUTTURA.md` §2): `MOB_TEST_CPU_THROTTLE`, `MOB_TEST_REPEAT`,
  `MOB_TEST_CHROME_FLAGS`. Misurato: Chrome headless gira a 60Hz fissi anche con `--disable-frame-rate-limit`.
- **Esecuzioni**: browser normale ×5 (1010 test), CPU ×4 ×3 (606), CPU ×10 ×2 (404); Node ×5 (607 ciascuna). Unico
  fallimento: "force3D" di `scroll-trigger.test.js` a CPU ×4 → **INCOERENZA 20** (debounce di `useScrollEnd` che
  sopravvive all'unsubscribe dell'ultimo callback e scatta sulle istanze del test successivo). Riproduzione
  deterministica in `test/browser/mob-core/scroll-end.test.js` (`todo`); il test force3D attende 250ms (`waitMs`,
  nuovo helper di `mob-motion-dom.js`) prima di creare le istanze.
- **Revisione statica** dei punti a tempo reale: `setTimeout` nei test browser (solo lavoro async simulato dentro
  componenti/rotte, attese deterministiche: `onMount` async è atteso dal parser), `settle()` (nessun fallimento in
  2020 esecuzioni dei test MobJs, anche con CPU ×10), anticipo del pin (a passi di scroll, non a tempo), `waitFor` e
  `routeLoaded` (navigazioni ≤ 135ms a CPU ×10 su 3s), Node (clock finto; `linked-list` async con ordine garantito
  dall'attesa sequenziale).
- **Timeout per file del runner**: 10s → 30s. I test DOM durano a frame, non a CPU (`scroll-trigger-move` ~6.9s anche a
  CPU ×10): con un Chrome sotto i 60fps andava in timeout senza bug.
- Regole nuove in `STRUTTURA.md` §5 "Tempo reale nei test browser".
- **INCOERENZA 20 corretta** (decisione dell'utente): `debounce` con `cancel()`; scroll start/end e resize annullano il
  debounce in coda alla chiusura della sessione (scroll: anche contatore di sessione). Test in
  `test/browser/mob-core/debounced-events.test.js` (ex `scroll-end.test.js`, 4 test, rossi sul codice precedente) e
  in `debounce-throttle.test.js`; tolta l'attesa `waitMs(250)` dal test force3D (helper `waitMs` resta per i test che
  misurano il tempo).
- **INCOERENZA 21 corretta** (`useVelocity`): l'ipotesi del debounce sopravvissuto era sbagliata (già annullato da
  `initPointerEnd` alla sessione nuova); lo stesso scenario ha mostrato rejection `animationStop` non gestite dei `goTo`
  interni e valori della spring vecchia alla sessione nuova. Corretti entrambi, 2 test in `core-dom.test.js` (rossi sul
  codice precedente). Suite: Node 608 pass; browser 19 file, 208 pass, 0 todo.

### 2026-12-10 — Code della cache (stagger) e limite dei frame

- `raf-utils.test.js` (+3): `remove` con consegne pendenti; `update({ frame: 0 })` da un callback della cache va al
  frame dopo e il loop si ferma (rosso con il segnalibro `firedFrame` disattivato: la entry non arriva mai); unFreeze
  con il frame della entry passato durante il freeze.
- `frame-limit.test.js` (2, nuovo): reset del contatore a 10M frame (`updateKeys`/`updateFrameId`) con i moduli
  interni pilotati nell'ordine di `handle-frame.js`: cache e frame index consegnati allo stesso frame reale, freeze a
  cavallo del limite. Rossi se lo spostamento delle chiavi è rotto. Non testato l'azzeramento del segnalibro al reset:
  dopo il reset il vecchio segnalibro vale `LIMIT - 1`, nessun caso lo rende osservabile.
- **INCOERENZA 22**: `unFreeze({ update: false })` (entry mai consegnate, loop sempre acceso), opzione non usata:
  **tolta** da `useCache.unFreeze` e `unFreezeStagger` (decisione dell'utente).
- Suite: Node 36 file, 613 pass; browser 19 file, 208 pass, 0 todo.

### 2026-12-10 — ScrollTrigger: start/end e dynamicStart/dynamicEnd

- Prima coperti pochi casi (start solo da bottom/right, solo `-height` tra le aggiunte, `dynamic*` solo con bottom); mai
  eseguito il lato invertito (start da top/left).
- `test/browser/mob-motion/scroll-trigger-start-end.test.js` (23): valori attesi da una funzione scritta dalla doc
  ("dalla posizione verso il centro dello schermo", bordo di riferimento scelto dal lato di start, direzione opposta con
  start top/left), valore letto al 25/50/75% dell'intervallo. Verificato che il test se ne accorge: rompendo la correzione
  del lato invertito e `+halfHeight` falliscono i 9 casi interessati.
- `test/node/mob-motion/pure/scroller-start-end.test.js` (8): ordine delle parti, maiuscole/minuscole, default `bottom`,
  tutte le aggiunte, px/vh/vw con segno, warning (numero senza unità: scartata tutta la stringa, posizione compresa;
  vh in orizzontale; vw in verticale), `processFixedLimit`.
- Nessuna incoerenza: il codice coincide con la doc in tutti i casi. Stress CPU ×4 ×4 verde.
- Suite: Node 37 file, 621 pass; browser 20 file, 231 pass, 0 todo.

### 2026-12-10 — Plugin di MobMotion

- Decisione dell'utente: niente doc dei plugin, il comportamento atteso si ricava dall'intento dei moduli (`type.d.ts`,
  codice, uso nell'app).
- `test/browser/mob-motion/plugin/` (blocco "MobMotion · plugin nel browser"), 7 file, 67 test:
    - `slide.test.js` (8): reset, down/up, inversioni a metà corsa, doppia subscribe, elementi non validi.
    - `body-scroll.test.js` (14): numero/nodo, durata, `overflow`, target non valido, interruzione con rotella, mousedown e
      touchstart, due chiamate di seguito, ease.
    - `page-scroll.test.js` (13): scatti, somma, limiti, `is-whelling`, freeze/unfreeze, scroll nativo e fine scroll,
      pagina che si allunga, integrazione con `MobBodyScroll`, destroy e nuova init.
    - `mouse-parallax.test.js` (5): centro della finestra o dell'elemento, range, scroll, destroy.
    - `smooth-scroller.test.js` (9) e `smooth-scroller-options.test.js` (7), helper in `smooth-scroller.shared.js`:
      rotella dentro/fuori, limiti, `move`/`set`, orizzontale e `useHorizontalScroll`, drag e click annullato,
      `is-whelling`, frecce, breakpoint, refresh, destroy, snap veloce e lento, figlio scrollTrigger.
    - `horizontal-scroller.test.js` (11): dimensioni e CSS, traslazione lineare, `reverse`, `useSticky`, eventi, drag,
      refresh, breakpoint, destroy.
- Incoerenze nuove: 23 (slide), 24 e 25 (body-scroll, la 25 con il page scroll), 26 (horizontal scroller). Ognuna
  verificata con una correzione provvisoria, poi tolta: con la correzione il `todo` passa e gli altri test restano verdi.
- Trovati scrivendo i test (non bug): il costruttore di `WheelEvent` mette `wheelDeltaY` con il segno di `deltaY`
  (Chrome reale: −1.2 × `deltaY`) e la normalizzazione legacy di MobCore lo legge → rotella al contrario (STRUTTURA §5);
  in smooth scroller la velocità dello snap non si calcola nei primi 100ms dopo il costruttore; una rotellata nello stesso
  frame di `InitMobPageScroll` si perde (prima notifica del `ResizeObserver`).
- Stress CPU ×4 ×3 su tutti i file dei plugin: 0 fallimenti (solo i 15 `todo` attesi).

### 2026-12-10 — Plugin: incoerenze 23–26 corrette

- Decisione dell'utente: correggere tutte e quattro, default di `MobBodyScroll` `easeOutQuad`.
- `slide.js` (23): `down` non rimette `height: auto` se un `up` ha reindirizzato il tween. `body-scroll.js` (24):
  senza ease valido usa `easeOutQuad`; (25) `to()` si risolve dopo il frame del valore finale. `horizontal-scroller.js`
  (26): `destroy` toglie `useResize`.
- Test: tolti i 5 `todo`; aggiunto "la Promise si risolve con la finestra già a destinazione" (body-scroll); i test di
  body-scroll leggono la posizione subito dopo l'`await`. Sul codice precedente 12 rossi nei 4 file, ora verdi.
- Typecheck, eslint, prettier puliti sui file della libreria.

### 2026-12-10 — Step 9 chiuso

- Tutte le voci di `INCOERENZE.md` (1–26) hanno un esito (corrette o lasciate per decisione dell'utente); nessun `todo`
  nella suite (Node 621, browser 299, verde anche su Linux).

### 2026-12-10 — Watcher dei bind su nodi nativi in repeat/invalidate

- Caso non esplicitato nella doc (osservazione forzata delle prop del repeat/invalidate in `bindEffect`/`bindText`/
  `bindObject`): nuovo `test/browser/mob-js/bind-cleanup.test.js` (5 test + 3 `todo`). Conta i watcher in
  `watcherByProp` dello store host (import diretto di `mob-core/store/store-map.js`). I bind osservano solo `flag`/
  `label`, mai modificati: i watcher devono tornare ai valori di riferimento per effetto della sola rimozione dei nodi.
- Rosso verificato: con le due chiamate `get…ObservedByComponentid` sostituite da `[]` nei tre moduli (backup nello
  scratchpad, poi ripristinato) 5/5 rossi (`flag`/`label` che crescono). Sul codice attuale verde, anche con CPU ×4 ×5.
- Trovato scrivendo il test: INCOERENZA 27. Un repeat/invalidate contenuto direttamente nella root dell'item del repeat
  esterno non viene distrutto alla rimozione dell'item. Indipendente dai bind: lo scenario annidato dei bind usa un
  wrapper intermedio, la 27 ha i suoi 3 `todo`.

### 2026-12-10 — INCOERENZA 27 corretta

- Causa: `getRepeatOrInvalidateInsideElement` escludeva il modulo il cui contenitore coincide con l'elemento passato.
  Quell'esclusione serve all'invalidate che ripulisce il proprio contenitore, ma nella rimozione di un item scartava il
  modulo annidato direttamente nella root dell'item. Correzione: opzione `includeParentElement`, attiva solo dalla
  rimozione degli item (`add-with-key.js`, `add-without-key.js`).
- `bind-cleanup.test.js`: tolti i 3 `todo`, aggiunte le forme con un componente nella root dell'item (ramo
  `repeaterInnerWrap`, con key e senza key). 5 rossi sul codice precedente, verdi ora.
- Nuovo `matrioska.test.js` (6) sulle pagine dell'app, come chiesto dall'utente: non-regressione, passa anche sul
  codice precedente (le pagine non hanno la forma della 27).
- Suite: Node 621, browser 315, nessun `todo`. Typecheck, eslint, prettier puliti.

### 2026-12-10 — Sospetto GC sulle WeakRef dei bind: INCOERENZA 28

- Sonda con Chrome `--js-flags=--expose-gc`: confermato. Se il nodo rimosso viene raccolto da un GC major prima del
  controllo `isConnected`, `ref?.deref() && …` è falso e i watcher di bindEffect/bindText/bindObject non si
  scollegano più. Un GC minor non basta a riprodurlo. Dettagli e finestre in `INCOERENZE.md` §28.
- `browser-runner.js`: `--js-flags=--expose-gc` tra gli argomenti fissi di Chrome (espone solo `globalThis.gc`).
- Nuovo `bind-gc.test.js` (1 test + 2 `todo`, deterministici: 0/10 verdi senza correzione con CPU ×4 ×5).
- Correzione candidata (`if (!ref?.deref()?.isConnected)`) provata e tolta: 10/10 verdi, suite browser verde. Da
  decidere con l'utente.

### 2026-12-10 — INCOERENZA 28 corretta

- Decisione dell'utente: applicare la correzione. `bind-effetc`, `bind-text`, `bind-object`:
  `if (!ref?.deref()?.isConnected)` (staccato o raccolto), commento aggiornato.
- `bind-gc.test.js`: tolti i 2 `todo`, aggiunto il controllo subito dopo la rimozione. Rossi sul codice precedente,
  verdi ora (CPU ×4 ×5: 15/15).
- Suite: Node 621, browser 318, nessun `todo`. Typecheck, eslint, prettier puliti.

### 2026-12-10 — Async timeline: tween che parte con la timeline in pausa (`validateInitialization`)

- Richiesta dell'utente: testare il controllo di sicurezza di `resolveTweenPromise` (`loop-callback.js`), che alla
  partenza installa `validateInitialization({ validation: isInPause, callback: tween.pause })`.
- Analisi: con il delay di un gruppo la pausa la gestiscono già `#loopOnDelay` (`deltaTimeOnpause`) e `#pauseAllTween`
  (il tween è tra quelli attivi prima del `goTo`). La validation è decisiva quando il passo **parte con la timeline già
  in pausa**: `#run` non controlla la pausa e il `goTo` azzera la pausa del tween (`#interrupt`).
- Test nuovi in `async-timeline.shared.js` (60 e 120Hz):
    - "passo che parte con la timeline in pausa resta fermo, resume lo fa ripartire": `addAsync` risolto in pausa, poi
      `goTo`; time tween, spring, lerp. Rossi tutti e 6 senza la validation (provato disattivandola, file ripristinato).
    - "gruppo con delay, pausa a N ms": pausa prima, durante e subito dopo la scadenza del delay (anche nei frame tra il
      `goTo` e il primo frame del tween). Non-regressione: passano anche senza la validation.
- Trovata **INCOERENZA 29**: spring e lerp consegnano un passo prima della pausa (`initRaf` esegue il frame di default
  prima della `callback`). Decisione dell'utente: accettata (caso limite, già noto), annotata come possibile
  miglioramento, nessun `todo`. Il test fissa il comportamento attuale (al più un valore in pausa, poi fermo).

### 2026-12-11 — Store: stato della mappa globale in watch/unwatch e bindStore

- Richiesta dell'utente: test granulari sullo stato interno di `storeMap`, non solo sul comportamento dei callback.
- Nuovo helper `mapSnapshot(store)` / `emptySnapshot()` in `test/node/mob-core/store/helpers.js`: watcher per prop
  (`watcherByProp`), `watcherMetadata`, `unsubscribeBindInstance`, `bindInstance`, `bindInstanceBy`.
- `watch.test.js` (+9): watch/unwatch singoli e multipli, prop rimossa a 0 watcher, unwatch doppio, ordine inverso,
  proxi, immediate, prop inesistente, unwatch durante la notifica, destroy con watcher attivi.
- `bind-store.test.js` (+11): due lati del bind (anche array), bind falliti senza tracce, watch collegati nel child con
  unsubscribe nel parent, unwatch collegato (anche doppio), watch misti, watch propri del child intatti, destroy del
  parent, due parent sullo stesso child, catena a tre livelli, ordine di destroy sbagliato.
- Rosso verificato (backup nello scratchpad, poi ripristinato): tolta la `delete` della prop vuota (8 rossi), della
  `watcherMetadata` (12), il filtro dell'unsubscribe collegato (3), l'unsubscribe collegato nel destroy (5), la pulizia di
  `bindInstanceBy` (6).
- Corretto su decisione dell'utente: col destroy del child prima del parent, il parent conservava l'id del child in
  `bindInstance` (innocuo: tutti i lettori saltano gli id mancanti). Ora `destroy.js` lo toglie dai parent
  (`removeSelfIdFromBindInstance` in `bind-store.js`). Lasciato `unsubscribeBindInstance` (funzioni senza id dello
  store, innocue, liberate da unwatch/destroy del parent). 2 test, rossi sul codice precedente.
- Suite: Node 658, browser 318, verdi. tsc, eslint, prettier puliti.

### 2026-12-11 — MobJs: mappe di passaggio vuote a render concluso

- Richiesta dell'utente: verificare lo stato interno delle mappe che i moduli usano per passare i dati utente dal parse
  all'inizializzazione (es. `bindEffectMap`). Comportamento non documentato.
- Niente namespace nuovo: si usa `MobJsInternal`. Aggiunto solo `eventToAdd` (delegate-events, ora esportato).
- Classificazione in `MOB-JS.md` §5 (di passaggio / legate al componente / registri degli eventi delegati). Sonda
  sulla pagina di `memory.test.js`: tutte le mappe di passaggio già a 0 dopo il render.
- `transit-maps.test.js` (11 test): controllo assoluto (size 0, con chiavi nel messaggio) dopo ogni passo. Scenari:
  montaggio con tutti i moduli, repeat/invalidate, annidati, bindProps, setState nello stesso tick, click delegato,
  `renderComponent`, contenuto senza slot corrispondente, `remove`, rotte.
- Scoperti scrivendo il test (comportamento atteso, non incoerenze): durante la costruzione della lista la prop del
  repeat è congelata, quindi i setState successivi nello stesso tick vengono scartati (vince il primo); `loadUrl` durante
  un caricamento viene ignorato (nessuna rotta interrotta da testare); il contenuto senza slot corrispondente non viene
  scartato (nome inesistente → slot senza nome, nessuno slot → root del componente).
- Rosso verificato (backup nello scratchpad, poi ripristinato): tolta la `delete` in `bindEffect` (tutti rossi) e in
  `getPropsFromParent`. Nel secondo caso `memory.test.js` non vede il residuo al cambio rotta (lo svuota
  `removeOrphanTempIds`), mentre il nuovo test lo segnala al primo montaggio.
- Suite browser: 329, verde.

### 2026-12-11 — MobJs: registri degli eventi delegati

- Esportati da `MobJsInternal`: `eventTargetRefs`, `activeHandlers`, `eventRegistered` (delegate-events).
- `delegate-registry.test.js` (8 test): stesse chiavi nei tre registri e uguali ai tipi della pagina, riferimenti vivi
  e uno per elemento, `eventToAdd` vuota, listener su `#root` (spia su add/removeEventListener) = `activeHandlers`,
  callback eseguita una volta sola. Scenari: rotta senza eventi, `:FORCE`, repeat che aggiunge/svuota un tipo,
  ri-registrazione, rotte ripetute.
- Potatura pigra (solo a fine parse): `memory.test.js` esclude i tre registri dallo snapshot (dopo `remove` senza parse
  resterebbero pieni).
- Rosso verificato (backup nello scratchpad, poi ripristinato): senza `cleanDelegateEvent()`, senza
  `removeEventListener` nella potatura, senza il controllo `eventRegistered` (listener doppi).
- Chiarimento con l'utente su delegateEvents e cambio rotta: la callback parte dopo `tick()` (repeat/invalidate/bindProps
  conclusi), un evento per tick. Il caricamento della rotta non è nella coda di `tick()` e il blocco si rilascia a fine
  callback: un `loadUrl` durante un caricamento è scartato da `routeIsLoading`. Il commento "If route is loading skip
  action" in `handleAction` non corrispondeva al codice (nessun controllo su `routeIsLoading`): su decisione dell'utente corretto solo il commento.
- Suite browser: 337, verde.

### 2026-12-11 — Solidità dei test sulle mappe (stress) e INCOERENZA 30

- Stress su `transit-maps`, `delegate-registry`, `memory`: CPU ×4 × 5 e velocità normale × 10 verdi; a CPU ×20
  `transit-maps` falliva a intermittenza con `queque` non vuota dopo `settle()` (scenari con cascata: bindProps verso
  `Group` → repeat/invalidate dei figli → bindProps dei nipoti).
- Causa, **INCOERENZA 30** (corretta, vedi voce successiva): `MobJs.tick()` può risolversi prima della fine della
  cascata. Il watcher di `bindProps` attende `repeaterTick()` e `invalidateTick()` **prima** di `incrementTickQueuque`
  (`modules/bind-props/index.js`): in quell'intervallo la coda è vuota e `tick()` si risolve. Sonda: anche a velocità
  normale, dopo il solo `await MobJs.tick()` il DOM dei figli non è ancora quello finale; a ×20 la coda torna piena dopo
  la risoluzione. La doc (`tick.json`) dice "awaits full computation of bindProps, repeaters, invalidate". Finora
  nascosto dai 2 frame di `settle()`.
- Test resi robusti senza toccare la libreria: nuovo `settleQueues()` in `test/infra/mob-js-app.js` (`settle()` ripetuto
  finché le tre code restano vuote per 2 giri consecutivi, come previsto da `MOB-JS.md` §3 "estendere settle in modo
  documentato"). `transit-maps.test.js` lo usa in ogni attesa e dentro `assertTransitEmpty`.
- Dopo la modifica: CPU ×20 × 10 verde (3 file), rosso ri-verificato togliendo la `delete` di `bindEffect`. Suite
  browser: 337, verde.

### 2026-12-11 — INCOERENZA 30 corretta

- Decisione dell'utente: correggere la libreria.
- `modules/bind-props/index.js`: il watcher di bindProps chiama `incrementTickQueuque` **prima** di
  `await repeaterTick()`/`invalidateTick()` e decrementa anche nell'uscita anticipata (`isWatchRunning`). Nessun
  deadlock: `repeaterTick`/`invalidateTick` leggono code proprie e nessun repeat/invalidate attende la coda principale
  (`tick()` è atteso solo da `load-page`, `delegate-events`, `bind-events`).
- `tick-cascade.test.js` (5 test), solo `await MobJs.tick()` senza frame: nodi di repeat/invalidate del figlio, stato dei
  nipoti via bindProps (key conservata), bindProps su due livelli, repeat esterno + figli nuovi; dopo `tick()` nessuna
  operazione entra più nelle code. 4 rossi sul codice precedente.
- `settleQueues()` resta in `transit-maps.test.js` (attesa indipendente dai tempi).
- Stress: CPU ×20 × 6 e ×4 × 5 verdi (`tick-cascade`, `transit-maps`, `memory`, `matrioska`). Suite: Node 658, browser
  342, verdi.
- Doc aggiornata (richiesta dell'utente): `docs/data/mob-js/tick.json` descrive la cascata coperta da `tick` e cosa non
  attende (scritture DOM di bindText/bindObject/bindEffect al frame successivo, `renderComponent` con la sua Promise,
  caricamento della rotta). Tolto "runtime components" dalla lista: `renderComponent` non entra nella coda (sonda: con
  `renderComponent` non atteso il componente è pronto dopo `tick()` solo per tempistica). Nota anche in
  `queque/readme.md` e nella tabella di `MOB-JS.md` §3.

### 2026-12-11 — `renderComponent` nella coda di `tick()`; INCOERENZA 31

- Decisione dell'utente: uniformare il rendering a runtime con repeat/invalidate.
- `renderComponent` (`parse/steps/get-params-for-component.js`) chiama `incrementTickQueuque` (nuovo
  `QUEQUE_TYPE_RENDER_COMPONENT` in `constant.js`) all'inizio e decrementa in un `finally` dopo il parse. La Promise
  restituita è invariata.
- `tick-render-component.test.js` (4 test): parse reso lento in modo deterministico (componente async nel repeat del
  runtime), `renderComponent` non atteso montato con la cascata al termine di `tick()`, due in parallelo, Promise
  attesa invariata, `onMount` che attende `tick()` senza blocchi. 2 rossi sul codice precedente.
- Trovata **INCOERENZA 31**: un componente la cui funzione (es. async) attende `MobJs.tick()`, renderizzato da
  `repeat`/`invalidate`/`renderComponent`, blocca per sempre `tick()` (il rendering è in coda e attende la funzione).
  Con `repeat` succedeva già sul codice precedente; con `renderComponent` è nuovo (prima funzionava). Decisione
  dell'utente: accettato come limite documentato (alternativa: attendere in `onMount`). Nessun test: il blocco lascia la
  coda piena per il resto della pagina.
- Doc: `tick.json` (runtime components di nuovo nella lista, nota sul limite), `runtime.json` (Promise e `tick`),
  `queque/readme.md`.

### 2026-12-12 — Store: gruppi × opzioni; INCOERENZE 48–53

- Analisi della copertura prop singola vs gruppo (`setProp` / `setObj`) per `__type`, `__transform`, `__validate`,
  `__strict`, `__skipEqual`: la prop singola era coperta, i gruppi quasi solo per merge, chiavi e profondità.
- `test/node/mob-core/store/group-options.test.js`: 16 test verdi (comportamenti fissati, anche a confronto con la
  prop singola) + 7 `todo` per le **INCOERENZE 48–53** (transform saltato nel gruppo, tipo tutto-o-niente vs strict per
  chiave, `__value` oggetto senza `'any'`, `TypeError` dopo `quickSetProp`, validate `undefined`, validation per
  riferimento). Da analizzare una per una con l'utente.
- Checklist `MOB-CORE.md` §6: nuova sezione "Gruppi × opzioni".

### 2026-12-12 — INCOERENZA 48: voluta, documentata

- Il transform saltato nei gruppi per valori uguali al corrente è il fix `1f0b03ba0` (lo spread non ritrasforma le
  chiavi invariate). Doc `__transform` (readme, `store.json`), commento in `setObj`, 3 test verdi al posto del `todo`.

### 2026-12-12 — INCOERENZA 49: voluta, documentata; aperta la 54

- Tipo tutto o niente vs `__strict` per chiave: regole presenti dal `setObj` originale (`a50f91623`). Errori strutturali
  (valore, chiave, tipo, profondità) rifiutano tutto con warning, `__strict` scarta la chiave in silenzio. Tabella in
  readme e lista in `store.json`; 2 test verdi al posto del `todo`.
- **INCOERENZA 54**: il controllo di profondità rifiuta il `set` dopo che la validation delle altre chiavi è già stata
  aggiornata (`todo` in `group-options.test.js`).

### 2026-12-12 — INCOERENZA 50: corretta (warning in dichiarazione)

- Prop avanzata con `__value` oggetto senza `'any'`: nessun uso nell'app né negli snippet. Nuovo warning dedicato in
  dichiarazione (`getDataRecursive`, `storeObjectValueNotAnyWarning`); comportamento a runtime invariato (uso non
  supportato). 3 test (1 rosso sul codice precedente), doc §__type. Warning a ogni scrittura: con la voce 52.

### 2026-12-12 — INCOERENZA 51: corretta (guardia di forma e merge in `quickSetProp`)

- Due `TypeError` simmetrici dopo un cambio di forma via `quickSetProp`. Guardia in `getQuickSetValue`, chiamata solo
  se c'è un oggetto di mezzo: gruppo → solo oggetti con merge, chiave non dichiarata rifiuta tutto; prop non `'any'` →
  niente oggetti. Misurato contro `HEAD`: numeri invariati (~127 ns), gruppi +~55 ns (merge). 7 test (4 rossi prima),
  readme §quickSetProp.

### 2026-12-12 — INCOERENZA 52: corretta (`__validate` deve restituire un booleano)

- `runValidate` comune a `setProp`/`setObj`: non booleano → warning e non valido (decisione dell'utente, nessuna
  conversione truthy). Gruppo: validate una volta per chiave anche con strict. Prop della voce 50: niente più warning a
  ogni scrittura. 16 test nuovi (12 rossi prima), un test di `declaration.test.js` aggiornato, doc §__validate.

### 2026-12-12 — INCOERENZA 53: watch corretto, `getValidation` voluto

- Validation dei gruppi con copia alla scrittura (come il valore): il watch/emit riceve un oggetto stabile.
  `getValidation()` resta un riferimento diretto come `get`/`getProp` (documentato: sola lettura, proxi per copie
  congelate). Ottimizzata anche `runValidate` (voce 52): `set` di gruppo allineato a `HEAD`. 3 test, doc §Get,
  §Get props, §__validate.

### 2026-12-12 — INCOERENZA 54: corretta; voci 48–54 chiuse

- Profondità controllata prima della validazione in `setObj` (come gli altri errori strutturali): un `set` rifiutato non
  chiama le validate e non tocca la validation, tranne il `false` sulla chiave profonda; dichiarazione invariata
  (voce 3). 4 test (2 rossi prima), doc regole di scarto.
- Tutte le incoerenze 48–54 dello store (gruppi × opzioni) hanno un esito; nessun `todo` aperto. Suite: Node 952,
  browser 347, verdi.

### 2026-12-12 — Readme dello store allineato al codice

- Vecchia sintassi `() => ({ value, type })` sostituita con `__value`/`__type` ("Nested object", "State params" in
  readme e `store.json`, snippet `set-proxi-map-set.js`). Corretta la frase "with any … no validation is applied":
  con `'any'` salta solo il controllo del tipo, `__validate`/`__strict`/`__transform`/`__skipEqual` valgono sul valore
  intero (verificato). Refuso `}),` corretto in due esempi del readme e in `set-params.js`. Tutti i blocchi JavaScript
  del readme passano `node --check` (tranne due interfacce TypeScript etichettate JavaScript).

### 2026-12-12 — Controllo di coerenza sulle modifiche dello store

- Riletto tutto il diff (codice, test, readme, `store.json`, snippet, build): coerente. Corretti i punti rimasti
  indietro:
    - warning della validate non booleana: `String(result)` lanciava `TypeError` su un oggetto senza prototipo (anche
      alla dichiarazione); oggetti e funzioni ora descritti con il tipo. Nuovo test, rosso sulla versione precedente.
    - `group-options.test.js`: l'helper `record` non copia più la validation (ogni test che lo usa verifica la voce
      53), commento di sezione aggiornato.
    - `INCOERENZE.md`: gli esiti 48, 51–54 citano i nomi attuali dei test.
    - `type.d.ts`: `quickSetProp` accetta `Partial<T[K]>` (merge sui gruppi, voce 51); commenti di `__type`
      (`Object` tolto), `__transform`, `__validate` allineati al readme.
    - JSDoc di `createStore` (`mob-core/modules.js`) e di `getDataRecursive`: sintassi `__value`/`__type`, elenco dei
      metodi reali.
    - readme/`store.json` §Get: con `bindStore` l'oggetto di primo livello è nuovo, i valori restano quelli interni.
    - esempio "Advanced implementations" (readme, `advanced-use.js`): transform idempotente (`Math.round`) e
      `__value` valido (prima dava il warning di validazione fallita alla dichiarazione); `**` → `__` nel testo.
    - sito: sezione `quickSetProp` aggiunta a `docs/data/mob-core/store.json` (tra BindStore e Map/Set, come nel
      readme), snippet `docs/snippets/mob-core/quick-set-prop.js`.
    - §`__transform`: l'equivalenza gruppo/singola con transform idempotenti vale solo se il valore corrente è già
      trasformato (non per `__value` iniziale o `quickSetProp`); documentati anche gli effetti dei transform non
      idempotenti sulla prop singola (riscrittura, `update`). 2 test nuovi in `group-options.test.js` (voce 48).

### 2026-12-12 — Secondo controllo di coerenza (stage)

- Doc §`__validate` (readme, `store.json`): la validate di un gruppo è chiamata per le chiavi passate, non per un
  `set` rifiutato da un errore strutturale; la validation ricevuta dal watch non cambia, ma un nuovo oggetto è scritto
  solo dai `set` che aggiornano la validation (non da quelli rifiutati o scartati del tutto da `__strict`).
- JSDoc `createStore` e `type.d.ts`: il transform non è applicato da `quickSetProp` (allineati al readme).
- Esempio di §`__transform` corretto: `update` riceve il valore salvato (già trasformato); "da 3 restituisce 8"
  partiva dal `__value` iniziale, mai trasformato, e non mostrava la doppia trasformazione.
- Snippet `default-controlled-object.js` (e stesso esempio nel readme): commento sull'input atteso dal transform
  (numero dell'opzione; una stringa è ritrasformata, `'option2'` → `'optionoption2'`, e fallisce `__validate`,
  verificato). `numLines` in `store.json` 20 → 22.

### 2026-12-12 — `quickSetProp` rimosso dallo store (INCOERENZA 57)

- Usato solo da `handle-frame.js` (`currentFrame`, a ogni frame) e `load-fps.js` (`instantFps`, una volta a fine
  misura); nessun osservatore su nessuna delle due prop.
- `currentFrame` → `events/raf-utils/frame-state.js` (`getCurrentFrame`/`setCurrentFrame`), letto da
  `handleFrameIndex.add` e `handleCache`; tolto da `eventStore` e da `EventStore`. `instantFps` resta nello store,
  scritto con `set`.
- Eliminati metodo, entrypoint, guardia, warning, tipi, doc (readme, `store.json`, snippet) e test di `quickSetProp`;
  `frame-limit.test.js` e i test dello stagger adattati. Voci 51 e 56 superate.

### 2026-12-12 — INCOERENZA 58: `set` troppo profondo non tocca più la validation

- Il `false` sulla chiave profonda nel `set` non descriveva il valore salvato e arrivava nei watch successivi.
  Opzione A (decisione dell'utente): uscita come per il tipo sbagliato, validation invariata; la dichiarazione resta
  com'è. 4 test aggiornati/nuovi, rossi sul codice precedente; readme, `store.json`, voci 3 e 54 rimandano alla 58.

### 2026-12-12 — Check globale dello store dopo la rimozione di `quickSetProp`: INCOERENZE 59 e 60 aperte

- Verificati diff da `c81b96732`, riferimenti residui (nessuno fuori da `test/docs`), contatore dei frame
  (`frame-state.js` scritto negli stessi 3 punti di `handle-frame.js`), `instantFps` via `set`, tipi, readme,
  `store.json`. `tsc` ed eslint puliti; suite Node 952 pass, browser 347 pass.
- Aperte due voci, con test `todo` in `group-options.test.js` (rossi sul codice attuale): 59 (gruppo dichiarato con
  una chiave non valida, spread sempre rifiutati) e 60 (validation riscritta su un `set` saltato da `skipEqual`).

### 2026-12-12 — INCOERENZA 59 documentata, 60 corretta

- 59 (opzione A): gruppo dichiarato con una chiave non valida, gli spread restano rifiutati; documentato (regole di
  scarto in readme e `store.json`), test riscritti per fissare il rifiuto e la correzione con `set` esplicito.
- 60 (opzione A): un `set` saltato da `skipEqual` non tocca più la validation (`setProp`, `setObj`). 2 test rossi sul
  codice precedente, 1 di non regressione (`__skipEqual: false`). Doc §`__skipEqual`, JSDoc `createStore`, `type.d.ts`.

### 2026-12-12 — Check finale dello store: INCOERENZA 61 documentata, pulizia

- Verificati codice, test, tipi, readme e `store.json` dopo le voci 59 e 60: coerenti. Unico punto di comportamento,
  voce 61 (opzione A): nei gruppi `skipEqual` vale per l'intero `set`, una chiave invariata ripassata dallo spread
  riceve una nuova validation. Documentato (§`__skipEqual`, JSDoc, `type.d.ts`), 1 test che fissa il comportamento.
- Pulizia: tolti `dataDepth` dallo stato (calcolato, mai letto), `storeComputedWarning` e il tipo
  `MobStoreSetEntryPoint` (mai usati); il warning di `emit` su prop inesistente dice "emit method" (diceva "set data
  method"); refuso in `type.d.ts`.
- Doc: `store.json` allineato al readme (`getId`, `setProxiReadOnlyProp`, `freezeProp` / `unFreezeProp` in "Other
  functions", snippet `other.js`; frase duplicata in §`__transform`; "explicitly define" nel computed con dipendenze
  esplicite); `MOB-CORE.md` con le voci 59, 60 e 61.

### 2026-12-12 — Il loop rAF si ferma a fine animazione (`loop-stop`) e rete di sicurezza dopo ogni test clock

- `test/node/mob-motion/clock/loop-stop.shared.js` + `loop-stop-{60,120}hz.test.js` (66 test per frequenza): time
  tween, spring e lerp con stagger in cache (`subscribeCache`), sync timeline con sequencer staggerato e con
  `createStaggers` + master sequencer, async timeline con tween staggerati. Percorsi: fine naturale, `stop` con e senza
  `clearCache`, pausa → resume / stop / destroy, pause/resume ripetuti, `goTo` sopra `goTo`, `play` sopra `play`,
  `reverse`, `unsubscribe` a metà, `destroy` a metà. Ogni scenario controlla causa (`getCacheCounter() === 0`) ed
  effetto (`pendingFrames() === 0`).
- Catena: un subscriber in cache che disegna un sequencer staggerato con `draw({ useFrame: true })`, l'unico percorso
  di MobMotion che chiama `useCache.update({ frame: 0 })` dentro `handleCache.fire` (segnalibro `firedFrame`). Un
  `goTo`/`set` chiamato dallo stesso callback disegna in un `useFrame` e non passa da lì.
- Pausa, comportamento fissato: lo stagger in pausa NON ferma il loop (`freeze` lascia le entry nella cache,
  contatore > 0); senza entry in cache spring e lerp in pausa lasciano fermare il loop, il time tween no (disegna in pausa per
  accumulare `#pauseTime`).
- Verifica con mutazioni su `handle-cache.js` (backup in scratchpad): `clean` o `unsubscribe` senza scalare il
  contatore, `unFreeze` senza spostare le chiavi, senza `firedFrame`. Tutte e quattro fanno fallire `loop-stop`.
- `clock/helpers.js`: `assertIdle(label)` e `guardLoopStop(hz)`, un `afterEach` che fa avanzare il clock solo finché il
  loop è vivo (max 5s finti) e poi richiede loop fermo e cache vuota. Registrato in tutti i file clock che usano
  `setupClock` (`time-tween`, `spring-lerp`, `stagger-clock`, `sync-timeline`, `async-timeline`, `master-sequencer`,
  `tween-getters`, `loop-stop`): 660 test verdi, nessun test esistente lasciava il loop acceso.
- Lerp che non si assesta (fix `9cab1111f`, `lerpGetValuesOnDraw`: settled anche quando l'arrotondamento a 4 decimali
  annulla il passo). Sweep velocity/precision in `loop-stop`: il blocco avviene a distanza ≈
  `0.00005 * fps / (60 * velocity)`, oltre `precision` il lerp non arriva mai e il loop non si ferma. Con i default
  (0.06 / 0.01) nessuna frequenza ci arriva: nessun test esistente vedeva la regressione. Togliendo il fix: a 120Hz
  falliscono 0.06/0.001 (il caso originale), 0.005/0.01 e 0.02/0.0001; a 60Hz solo 0.02/0.0001.

### 2026-12-13 — Coerenza del contenuto di repeat/invalidate: helper, hook `afterEach`, INCOERENZA 62 aperta

- I test di memoria vedevano solo le size: `repeatIdsMap`/`invalidateIdsMap` hanno per chiave il componente scope, un id
  vecchio rimasto nell'array non cambia la size; nessun test leggeva `componentChildren`, `currentData`,
  `nativeDOMChildren`, `scopeId`.
- `test/infra/mob-js-modules-check.js`: `checkModulesConsistency()` / `assertModulesConsistent()` (invarianti in
  `MOB-JS.md` §5). Array vuoto in `repeatIdsMap`/`invalidateIdsMap` ammesso (decisione dell'utente).
- `browser-harness.js`: `afterEach(fn)`, eseguito dopo ogni test passato; se lancia il test fallisce.
- Collegato a `repeat`, `invalidate`, `memory`, `matrioska`, `bind-cleanup`, `transit-maps` (afterEach + helper di
  passo). In `bind-cleanup` gli host `withComponent` (INCOERENZA 27) condividono di proposito il contenitore del repeat
  interno con un componente: opzione `sharedContainerScopes`.
- `modules-check.test.js` (21 test): ogni invariante verificato corrompendo un dato e richiedendo il messaggio.
- Sonda esplorativa (key/senza key, nativi/componenti, wrapper con più componenti, `clean`, repeat dentro invalidate,
  key duplicate, setState concatenati): unica violazione l'INCOERENZA 62 (repeat nativo con key duplicate,
  `nativeDOMChildren` dallo stato grezzo → item perso al riordino). Test `todo` in `repeat.test.js`; correzione
  candidata provata e tolta.
- Stile funzionale: richiesto per la libreria, non per i test (decisione dell'utente).

### 2026-12-13 — INCOERENZA 62 corretta

- `setRepeaterNativeDOMChildren` prende i valori da `currentData` (deduplicato per key), non dallo stato grezzo;
  parametro `id` tolto dai due chiamanti, commento del tipo aggiornato. Test in `repeat.test.js` senza `todo`, con
  controllo di coerenza al passo con le duplicate: rosso sul codice precedente (backup in scratchpad), verde ora.
  Suite completa verde (Node 1089, browser 369), typecheck ed eslint puliti.

### 2026-12-13 — Proxi `current` del repeat ↔ `currentRepeaterState`

- Controllo aggiunto a `mob-js-modules-check.js` (`trackRepeatProxi`, `PROXI_TOKEN_ATTR`/`PROXI_TOKEN_PROP`,
  `takeProxiCheckCount`): per ogni item registrato, proxi ↔ posizione nel DOM ↔ `currentData` ↔ `currentRepeaterState`.
  Nodi nativi: solo il proxi (indicazione dell'utente), niente confronto con `nativeDOMChildren` (registro interno, già
  confrontato con `currentData`).
- `repeat-proxi.test.js` (10 test) e 4 casi in `modules-check.test.js`. Nessuna incoerenza trovata. Ipotesi smentita:
  key `1` → `'1'` non disallinea, l'item viene distrutto e ricreato (scelta nuovo/persistente con `===`); tenuto come
  non-regressione.
- Due mutazioni provvisorie della libreria (backup in scratchpad), entrambe rosse su "con key: riordino". La prima
  (indice del proxi) non era vista da nessun test sul DOM.

### 2026-12-13 — Proxi del repeat letto dopo la rimozione: nessun errore

- `repeat-proxi-detached.test.js` (10 test): letture `value`/`index`/`value.label` dopo setState (prima
  dell'aggiornamento), item rimosso con e senza key (componenti e nativi), lista vuota, ripopolamento successivo, repeat
  annidato distrutto con l'item esterno, repeat dentro invalidate distrutto dal re-render, scope rimosso dal cambio
  rotta, proxi creato a repeat già distrutto (`getRepeatProxi` importato da `src`). Comportamento fissato dal codice
  (non documentato): `REPATE_PROXI_FAIL` a repeat distrutto; con key ultimo valore e indice 0; senza key indice limitato
  e valore della voce in quella posizione.
- Mutazioni provvisorie di `get-proxi.js` (backup in scratchpad), tutte rosse: senza controllo `alive` nel `get`, senza
  ripiego su `lastValue` con key (`TypeError` su `current.value.label`), senza `clamp` dell'indice senza key.
- Decisione dell'utente: la protezione del proxi è solo una misura contro i crash, a repeat vivo il valore restituito è
  indifferente. Test allentati (9 test): oggetto + indice nell'intervallo invece dei valori esatti; `REPATE_PROXI_FAIL`
  resta fissato (usato da `update/utils.js`). Le tre mutazioni restano rosse.

### 2026-12-13 — `bindProps`: argomenti `value`/`index` ↔ proxi dentro la callback

- `repeat-proxi.test.js`: ogni callback di `bindProps` confronta, quando scatta, gli argomenti (da
  `currentRepeaterState`) con il proxi `current`; i disallineamenti raccolti devono essere zero a ogni passo, e con item
  nella lista le callback devono essere scattate. Aggiunto un repeat con `observe` esplicito (`keyed-explicit`).
  Nessuna incoerenza: nelle chiamate reali le due fonti coincidono in tutti gli scenari.
- Scoperto scrivendo il test (voluto, non documentato): in modalità automatica `setBindProps` esegue la callback una
  volta alla creazione con `props({}, {}, 0)` per rilevare le dipendenze. Il test la riconosce (stato senza chiavi), non
  la confronta e la conta: al primo render 24 chiamate reali e 21 di rilevamento.
- Mutazione provvisoria (backup in scratchpad): `setRepeaterStateById` del watch ritardato di 20ms. Rosso solo per il
  confronto nella callback; il controllo a code ferme da solo non lo vede.
- Decisione dell'utente: il rilevamento delle dipendenze con argomenti segnaposto è un meccanismo interno senza effetti
  per l'utente, nessuna voce in `INCOERENZE.md`. Aggiunta una nota nella doc di `bindProps`: readme di MobJs
  (`README.md` e `doc/README.md`, sezione sull'inizializzazione dei moduli) e pagina dell'app
  (`docs/data/mob-js/bind-props.json`, sezione "With proxi").
