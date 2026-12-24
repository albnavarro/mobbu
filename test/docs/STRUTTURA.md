# Struttura dei test: cartelle, script, convenzioni

Come organizzare e scrivere i test. Layout di §1 deciso il 2026-12-09 (`README.md` §1).

---

## 1. Layout proposto

```
test/
├── docs/                    # documentazione dei test: README, STRATEGIA, STRUTTURA, MOB-*, INCOERENZE, archivio/
├── infra/
│   ├── node-setup.js        # resolve hook + shim tipi DOM
│   ├── fake-browser.js      # rAF/performance.now finti, advance, warmup
│   ├── browser-harness.js   # test/eq/close/settle/frames → __TEST_RESULTS__
│   ├── mob-js-app.js        # mountApp(), navigate(), routeLoaded(): app MobJs e navigazione nei test
│   ├── mob-motion-dom.js    # stage(), frames(), scrollToY(), scrollGradually(), waitFor(): scroll reale per MobMotion
│   └── browser-runner.js    # esbuild + server + Chrome + CDP, più file
├── node/                    # gira in Node
│   ├── mob-core/
│   │   ├── store/<feature>.test.js
│   │   ├── utils/<feature>.test.js
│   │   └── raf/<feature>.test.js       # raf-utils e loop (clock finto)
│   └── mob-motion/
│       ├── pure/<feature>.test.js      # calcolo puro: easing, stagger, config
│       └── clock/                      # animazioni con clock finto, una frequenza per processo:
│           ├── helpers.js              #   setupClock, guardLoopStop, track, flush
│           ├── <feature>.shared.js     #   test parametrizzati su hz
│           └── <feature>-{60,120}hz.test.js  # <feature>(60) / <feature>(120)
└── browser/                 # gira in Chrome headless
    ├── mob-js/<feature>.test.js
    └── mob-motion/<feature>.test.js    # scroller, parallax, plugin
```

- `test/` alla radice: separato dal codice delle librerie, nessun rischio che finisca nel bundle di `docs/`.
- `package.json` ha `"type": "module"` → i `.js` sono già ESM.
- **Niente lint né typecheck** (decisione 2026-12-09):
    - `tsconfig.json` non include `test/` e **non va aggiunto**: il language server non carica i test nel
      programma del progetto. I JSDoc nei test servono solo come aiuto nell'editor.
    - ESLint copre `**/*.js`: `'test/**'` è tra i `globalIgnores` di `eslint.config.js`, altrimenti `npx eslint .` e
      l'estensione dell'editor li linterebbero (con errori sui globals di Node).
    - Prettier sì (formattazione al salvataggio). Lo script `npm run format` copre solo `./src/**/*`: per `test/`
      lanciare `npx prettier --write test/` o estendere lo script.
    - Se un'API delle librerie cambia nome, nessun typecheck lo segnala nei test: se ne accorge `npm test`, che è la
      verifica che conta.

## 2. Script npm

```json
{
    "test": "node test/infra/run.js",
    "test:core": "node test/infra/run.js core",
    "test:motion": "node test/infra/run.js motion",
    "test:js": "node test/infra/run.js js",
    "test:node": "node --import ./test/infra/node-setup.js --test --test-reporter=./test/infra/node-reporter.js \"test/node/**/*.test.js\"",
    "test:browser": "node test/infra/browser-runner.js \"test/browser/**/*.test.js\""
}
```

- **Per libreria** (`test/infra/run.js`): `npm run test:core`, `test:motion`, `test:js`; più librerie insieme con
  `node test/infra/run.js core js`; senza argomenti (`npm test`) tutte. Il launcher cerca
  `test/{node,browser}/<libreria>/**/*.test.js` e lancia solo i runner che hanno file (oggi MobJs solo browser,
  MobMotion solo Node). Gira entrambi gli ambienti anche se il primo fallisce; exit code 1 se uno fallisce.
- `test:node` / `test:browser`: un ambiente solo, tutte le librerie.
- **Stress dei test browser** (opzionale, variabili d'ambiente del runner; senza variabili nulla cambia):
  `MOB_TEST_CPU_THROTTLE=<n>` (CPU della pagina rallentata n volte: macchina lenta, CI carica),
  `MOB_TEST_REPEAT=<n>` (ogni file n volte: fallimenti intermittenti), `MOB_TEST_CHROME_FLAGS="…"` (flag extra).
  Es.: `MOB_TEST_CPU_THROTTLE=4 MOB_TEST_REPEAT=5 npm run test:browser`. Chrome headless gira a 60Hz fissi anche con
  `--disable-frame-rate-limit`: la frequenza dello schermo non si simula. Da usare dopo aver scritto test che
  dipendono dal tempo reale (vedi §5 "Tempo reale nei test browser").

- `node --test` accetta glob da Node 21.
- **Output unificato** (`test/infra/report.js`): Node (reporter `test/infra/node-reporter.js`) e browser stampano lo
  stesso formato: intestazione dell'ambiente, titolo per **macro-blocco** (cartella → titolo nella tabella `BLOCKS` di
  `report.js`; una cartella nuova va aggiunta lì, altrimenti il titolo è il path), nome del file, test con durata,
  `todo` con il motivo e la prima riga dell'errore, sommario `ℹ <ambiente> · file · test · pass · fail · todo · s`.
  I blocchi seguono l'ordine alfabetico dei path (è l'ordine in cui `node:test` consegna i file).
- Singolo file: `node --import ./test/infra/node-setup.js --test --test-reporter=./test/infra/node-reporter.js test/node/mob-core/store/watch.test.js`
  (senza `--test-reporter` si usa il reporter standard di Node).
- Filtro per nome: `--test-name-pattern="computed"`.
- Watch mode in sviluppo: `--watch` (incluso in Node).

## 3. Setup Node (`infra/node-setup.js`)

Riferimento eseguibile: `test/infra/node-setup.js`.

1. **Resolve hook** (`module.registerHooks`, sincrono, nello stesso thread):
    - alias di `tsconfig.json → paths` che puntano a codice: `@mobCore`, `@mobCoreUtils`, `@mobJs`, `@mobMotion`,
      `@mobMotionPlugin`. Gli alias di tipo (`@mobStoreType`, `@mobJsType`, `@mobMotionType`) compaiono solo nei
      commenti JSDoc: a runtime non servono.
    - import relativi senza estensione: il codice mescola `./store-map` e `./store-map.js`, `../utils` (cartella →
      `index.js`). Node ESM li rifiuta: l'hook prova `p`, `p.js`, `p/index.js`.
2. **Shim dei tipi DOM**: `Element`, `HTMLElement`, `NodeList` come classi vuote. Servono perché
   `store-type.js:197` li usa come etichette `case` nello switch dei tipi: senza, lo store esplode al primo `set`.
   `Document` serve a `isElement` (`instanceof Document`), usato da `MobTween.createStaggers`.

Il setup si carica con `--import`, quindi prima di qualunque modulo della libreria.

## 4. Isolamento e stato globale

Le librerie tengono molto stato **a livello di modulo** (Map/Set/let top-level). Elenco completo in
`MOB-CORE.md` §5 e `MOB-JS.md` §5. Regole:

- **Node**: `node:test` esegue ogni file in un **processo separato** (default `--test-isolation=process`). Un file
  = stato pulito. Dentro lo stesso file lo stato è condiviso tra i test.
- **Browser**: il runner apre **una pagina nuova per file**. `MobJs.initializeApp` si chiama una sola volta per
  pagina: tutti i test di un file condividono la stessa app.
- Quindi: **un file per scenario che richiede stato pulito**. Dentro un file, i test devono essere indipendenti
  dall'ordine oppure dichiarare esplicitamente la sequenza (es. `count: 2` poi `count: 3` nel POC).
- `loadFps()` misura gli fps **una volta per processo/pagina** (`load-fps.js`, `isFpsReady`): il primo tween di un
  file paga il warm-up, i successivi no. In Node chiamare `warmup()` nel setup del file per rendere i test
  indipendenti dall'ordine (`MOB-MOTION.md` §2).

## 5. Convenzioni

- **Nome file**: `<feature>.test.js`, in kebab-case, una feature per file (`watch.test.js`, `computed.test.js`).
- **Titolo del test**: descrive il comportamento atteso, non l'implementazione
  (`"watch con wait riceve solo l'ultimo valore del loop"`).
- **Fonte della specifica**: ogni file indica in testa da dove viene il comportamento atteso:
    ```js
    /** Spec: src/js/mob/mob-core/store/readme.md §Watch, docs/data/mob-core/store.json */
    ```
- **Asserzioni**: solo `node:assert/strict` in Node; in browser `eq`/`close`/`ok` dell'harness (`test(name, fn, { todo })`
  come in `node:test`; `captureConsole(fn)` per verificare o silenziare i warning). Niente snapshot:
  i valori attesi si scrivono esplicitamente.
- **Numeri in virgola mobile**: confronto con tolleranza (`close(actual, expected, eps)`), mai `===` su valori
  intermedi di un'animazione. Il valore **finale** invece deve essere esatto.
- **Tempo**: mai `setTimeout(…, 300)` "per sicurezza". In Node clock finto (`advance`), in browser `settle()`.
  `setTimeout(0)` è lecito solo per attendere `useNextLoop` dello store (`MOB-CORE.md` §4).
- **Tempo reale nei test browser** (verifica di robustezza 2026-12-10). In Chrome il tempo è reale: un test deve
  passare con qualsiasi allineamento degli eventi ai frame e su una macchina lenta.
    - **Soglie che dipendono dalla velocità** (px/ms da `performance.now()`, es. direzione di `useVelocity`): il primo
      evento sintetico parte fuori dal rAF, quindi il primo intervallo è una frazione casuale di frame. Scegliere
      input che superano la soglia con qualsiasi tempo (`useVelocity`: > 60px per evento), non valori tarati sui
      16.7ms.
    - **Debounce a tempo** (fine scroll 200ms, resize, fine movimento del puntatore): lo stato "prima del debounce"
      si verifica pochi frame dopo l'evento, mai vicino alla scadenza. I debounce di MobCore si annullano quando
      l'ultimo callback fa unsubscribe (INCOERENZA 20, corretta): un test che distrugge le sue istanze non lascia
      timer al test dopo. `waitMs(ms)` solo nei test che misurano il tempo stesso (`debounced-events.test.js`).
    - **Ritorno a riposo di una spring**: il valore finale viene attraversato più volte prima di fermarsi. Aspettare
      che non arrivino più chiamate per qualche frame, non il primo valore uguale a quello finale (`core-dom.test.js`,
      `useVelocity`).
    - **Durata a frame**: i test DOM durano un numero fisso di frame, non di CPU. Timeout con margine ampio
      (`waitFor` 3s di default: alzarlo se l'attesa normale supera ~1/3; runner 30s per file).
    - Dopo un test nuovo che dipende dal tempo: `MOB_TEST_CPU_THROTTLE=4 MOB_TEST_REPEAT=5` sul file (§2).
- **Rotella sintetica**: `new WheelEvent('wheel', { deltaY: 100 })` in Chrome ha `wheelDeltaY: 100` (segno di
  `deltaY`); un evento reale ha `-120`. La normalizzazione di MobCore (`normalize-wheel/legacy.js`) usa `wheelDeltaY`:
  l'evento sintetico scorre al contrario. Passare sempre `wheelDeltaY: -1.2 * deltaY` (e `wheelDeltaX` per l'asse X),
  `bubbles: true` se si spedisce su un elemento.
- **`await` di un tween e DOM**: la Promise si risolve un frame prima che l'ultimo valore arrivi ai subscriber
  (`MOB-MOTION.md` §2): il valore finale nel DOM si legge 1–2 frame dopo l'`await`.
- **API pubbliche prima**: si testa quello che usa l'app (`MobCore.createStore`, `MobTween.*`, `MobJs.*`). Le
  strutture interne (`storeMap`, `MobJsInternal.*`) solo per i test di memoria/leak.
- **Non modificare le librerie per renderle testabili** senza chiedere: se un modulo non è testabile così com'è,
  si annota e si chiede.

## 6. Template: test Node

```js
/** Spec: src/js/mob/mob-core/store/readme.md §Watch */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobStore } from '../../../../src/js/mob/mob-core/store/index.js';

const nextLoop = () => new Promise((resolve) => setTimeout(resolve, 0));

test('watch con wait riceve solo l’ultimo valore del loop', async () => {
    const store = mobStore({ count: 0 });
    const calls = [];
    store.watch('count', (value) => calls.push(value), { wait: true });
    store.set('count', 1);
    store.set('count', 2);
    assert.deepEqual(calls, []);
    await nextLoop();
    assert.deepEqual(calls, [2]);
    store.destroy();
});
```

(Il comportamento esatto di `wait` va verificato contro il codice di `fire-queue.js` quando si scrive il test:
qui è solo la forma.)

## 7. Template: test browser

Il file gira **nel browser** (bundle esbuild con gli alias di `tsconfig.json`). L'harness raccoglie i risultati,
`done()` li pubblica per il runner.

```js
/** Spec: docs/data/mob-js/bind-text.json */
import { MobJs, htmlObject } from '@mobJs';
import { test, eq, settle, done } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

const Counter = MobJs.createComponent({/* ... */});

await mountApp({
    components: [Counter],
    layout: () => htmlObject({ component: Counter }),
});

await test('bindText riflette lo stato', async () => {
    /* ... */
    await settle();
    eq(document.querySelector('.value')?.textContent, 'count: 1');
});

done();
```

## 8. Quando un test fallisce

Tre casi, da distinguere **prima** di toccare qualcosa:

1. **Il test è sbagliato** (API usata male, tempi non rispettati): si corregge il test. Nel POC: le proprietà
   avanzate vogliono il prefisso `__` (`__value`, `__type`), non `value`/`type`.
2. **Comportamento voluto ma non documentato**: si chiede conferma all'utente, poi il test lo **fissa** con un
   titolo esplicito. Nel POC: `delegateEvents` esegue un solo evento per tick (`MOB-JS.md` §4).
3. **Bug o incoerenza della libreria**: non si corregge la libreria e non si scrive un test che "accetta" il bug.
   Si scrive il test con il comportamento atteso marcato `{ todo: 'INCOERENZA <n> (test/docs/INCOERENZE.md): …' }`
   e si aggiunge la voce `<n>` in `INCOERENZE.md`, che contiene solo le voci aperte. Si decide con l'utente a lavoro
   finito, non mentre si scrivono i test; chiusa la voce, si sposta in `archivio/INCOERENZE.md`.

Se codice e documentazione divergono **fa testo il codice** (decisione 2026-12-09): il test fissa il comportamento
del codice e insieme si **aggiorna la documentazione** (`readme.md` della libreria, `docs/data/**/*.json`,
`docs/snippets/**`). Termini come "immediately" nella doc sono approssimazioni: vanno resi precisi, non presi alla
lettera. Se il comportamento del codice sembra un bug, vale il caso 3. Esempi già sistemati:
`watch({ immediate })`, snippet di `useNextLoop`, refuso `myProp` di `emitAsync` (`MOB-CORE.md` §1).
