# MobJs: test nel browser reale

MobJs è una libreria di componenti client-side basata su custom elements: si testa **solo** in Chrome headless
reale, pilotato via CDP. Niente DOM simulato (`STRATEGIA.md` §3).

---

## 1. Perché non in Node

- **Non è nemmeno importabile in Node**: `route/dom-ref/root.js` esegue `let root = document.createElement('div')`
  all'import. Anche `web-component/*.js` fanno `customElements.define(..., class extends HTMLElement)`.
- Il cuore del funzionamento è `connectedCallback` dei custom element (`mob-js/doc/README.md`, "Perché i
  custom-component?"): i componenti si registrano da soli quando entrano nel DOM. Va verificato con un parser e un
  ciclo di vita reali.
- Usa `WeakMap`/`WeakRef` sui nodi, `isConnected`, `CSS.escape`, `popover`, eventi delegati sul root.

## 2. Runner (CDP)

Riferimento eseguibile: `test/infra/browser-runner.js`. Flusso:

1. **Bundle** del file di test con `esbuild` (`bundle: true`, `format: 'esm'`, `sourcemap: 'inline'`,
   `tsconfig: tsconfig.json` → risolve `@mobJs`, `@mobCore`, `@mobMotion` e gli import senza estensione) in una
   cartella temporanea di sistema.
2. **Server http statico** su porta casuale (`listen(0)`): `index.html` con `<div id="root">` + `bundle.js`.
3. **Chrome**: `--headless=new --remote-debugging-port=0 --user-data-dir=<tmp> --js-flags=--expose-gc` (il
   flag GC espone `globalThis.gc()` per `bind-gc.test.js`, nient'altro). L'URL `ws://` si legge da stderr
   (`DevTools listening on ws://…`). Path da `CHROME_PATH`, default
   `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.
4. **CDP** con il `WebSocket` nativo di Node: `Target.createTarget` → `Target.attachToTarget { flatten: true }`
   (si ottiene `sessionId`) → `Runtime.enable` → `Page.navigate`.
5. **Risultati**: polling ogni 50ms di `Runtime.evaluate('JSON.stringify(globalThis.__TEST_RESULTS__)')`, timeout
   30s per file (×N con `MOB_TEST_CPU_THROTTLE`, vedi STRUTTURA.md §2). `Runtime.exceptionThrown` e `console.error`
   della pagina vengono stampati.
6. Exit code 1 se un test fallisce, se non arrivano risultati o se la lista è vuota.

Tempo del POC: ~1s in totale, avvio di Chrome compreso.

Con più file:

- un solo Chrome, **una pagina (target) nuova per file**, file in sequenza, poi `Target.closeTarget`;
- bundle di tutti i file in una sola chiamata esbuild (`entryPoints` multipli, `outdir`), una pagina
  `/<file>.html` per ognuno;
- errore non gestito nella pagina = test fallito;
- viewport fissa (`Emulation.setDeviceMetricsOverride`) per i test di layout/scroll;
- filtro da riga di comando (file o pattern).

Limite: gli stack trace nel browser puntano al bundle, non al sorgente (la sourcemap inline non vale per
`error.stack`).

## 3. Quando il DOM è aggiornato

Ogni modulo usa un meccanismo diverso; un test deve attendere quello giusto. Mappa ricavata dal codice
(2026-12-09):

| Cosa                                                           | Meccanismo                                                                                                                                                               | Dove                                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Coda principale (repeater, invalidate, bindProps in scrittura) | `MobJs.tick()`: attende finché la coda `queue` è vuota, ciclando con `awaitNextLoop`; copre la cascata bindProps → repeat/invalidate del figlio → nipoti (INCOERENZA 30) | `queue/tick.js`, `queue/readme.md`                                        |
| `bindText`, `bindObject`, `bindEffect`                         | `useNextLoop` → `useFrame`; primo disegno di `bindEffect`: solo `useFrame`                                                                                               | `modules/bind-watcher/index.js` (`update`, `firstDraw`)                   |
| `bindProps`                                                    | `useNextLoop`                                                                                                                                                            | `modules/bind-props/index.js:288`                                         |
| `repeat` (watch)                                               | `useNextLoop(async …)`                                                                                                                                                   | `modules/repeater/watch/index.js:319`                                     |
| `invalidate` (watch)                                           | `useNextLoop(async …)`                                                                                                                                                   | `modules/invalidate/action/initialize/initialize-invalidate-watch.js:106` |
| eventi delegati                                                | `await tick()` prima del callback                                                                                                                                        | `modules/delegate-events/index.js`                                        |

Helper `settle()` (nel POC): `await MobJs.tick()` + 2 `requestAnimationFrame`. Verificato per `bindText`. Se un
caso richiede di più (repeat annidati, invalidate con componenti figli), **estendere `settle` in modo
documentato** (es. `tick` → frame → `tick`), mai con un `setTimeout` a millisecondi.

## 4. Trappole trovate nel POC

- **Il `wrapper` di `initializeApp` deve restituire markup prodotto da `htmlObject`**: una stringa HTML grezza
  (`'<div id="content"></div>'`) è finita nel DOM come testo (`&lt;div…`) e l'app non ha montato nulla.
- **`delegateEvents` esegue un solo evento per tick** (`modules/delegate-events/index.js`, ~riga 133:
  `if (!force && !getFireEvent()) return;` + `preventFireEvent()` … `allowFireEvent()` nel `finally`). Due `click()`
  sincroni → una sola esecuzione. È voluto (serializza gli eventi a fine tick). Il suffisso `:FORCE` nel nome
  dell'evento (`FORCE_EVENT`, riga 16) salta il blocco. I test devono fare `click` → `settle()` → `click`.
- **`initializeApp` esce in silenzio** se `contentId` manca o `rootId` non trova l'elemento
  (`initialize-app/index.js`): nessun errore, nessun `afterInit`. Il runner lo vede come timeout.
- `afterInit` è il punto d'ingresso naturale dei test: l'app è montata, la prima rotta caricata.
- Le prop di stato del componente usano la sintassi avanzata dello store (`__value`, `__type`): vedi
  `MOB-CORE.md` §3.

## 5. Stato globale e test di memoria

Stato a livello di modulo (grep 2026-12-09), tutto vivo per la durata della pagina:

- componenti: `componentMap`, `instanceMap`, `nonPersistentComponentSet`, `availableComponentTag`,
  `availableComponent`, `weakElementMap`, `componentListMap`, `defaultComponent`;
- moduli: `tempDelegateEventMap`, `eventDelegationMap`, `eventTargetRefs`, `activeHandlers`, `eventToAdd`,
  `eventRegistered`, `bindPropsMap`, `bindComponentTobindId`, `staticPropsMap`, `bindEffectMap`,
  `bindTextToInitializeMap`, `bindTextPlaceholderMap`, `bindObjectToInitializeMap`, `bindObjectPlaceholderMap`,
  `bindEventMap`, `onMountCallbackMap`, `slotPlaceholder`, `userPlaceholder`, `shouldFireEvent`;
- repeat/invalidate: `repeatIdsMap`, `repeatInstancesMap`, `activeRepeatMap`, `currentRepeaterValueMap`,
  `invalidateIdsMap`, `invalidateInstancesMap` (l'host `<mobjs-repeat>`/`<mobjs-invalidate>` è il campo `host`
  dell'istanza, non una mappa a parte);
- code: `queue`, `repeaterQueue`, `invalidateQueue`;
- senza size (WeakMap/WeakSet, fuori dai test di memoria): `freezeHolders` (chi tiene congelata una prop, INCOERENZA
  70), `consumedPlaceholder` (segnaposto presi dal parse, INCOERENZA 63), `moduleContainers` (contenitore → id dei
  repeat/invalidate, usata dai bind);
- router: `routeList`, `indexPage`, `pageNotFound`, hash correnti/precedenti, `isFirstAppLoad`, `root`,
  `DOMContentElement`, `scrollMap`, page transition, redirect, `basePageName`.

**`MobJsInternal`** (`mob-js/internal.js`, esportato da `@mobJs`) espone gran parte di queste strutture: è la base
dei **test di memoria**. Schema: misurare le size → montare/smontare (cambio rotta, `remove`, repeat che svuota) →
`settle()` → le size devono tornare al valore iniziale. Fonte: `docs/data/mob-js/memory-management.json` e
l'overlay di debug dell'app (`src/js/component/common/debug/`), che legge le stesse mappe.

**Mappe di passaggio** (`transit-maps.test.js`, comportamento interno non documentato). Alcune strutture trasportano
i dati utente dal parse all'inizializzazione e devono essere **vuote** a render concluso (dopo `settle()`), anche con
la pagina montata. Il controllo è assoluto (size 0), non relativo come nei test di memoria. Classificazione
(2026-12-11, da dove avvengono `set`/`delete`):

- **di passaggio (attese a 0)**: `bindEffectMap`, `bindEventMap`, `bindObjectToInitializeMap`,
  `bindObjectPlaceholderMap`, `bindTextToInitializeMap`, `bindTextPlaceholderMap`, `bindPropsMap`,
  `bindComponentTobindId`, `staticPropsMap`, `tempDelegateEventMap`, `eventToAdd`, `onMountCallbackMap`,
  `slotPlaceholder`, `userPlaceholder`, `currentRepeaterValueMap` (letta e cancellata in creazione), `activeRepeatMap` (repeat in aggiornamento),
  `queue`, `repeaterQueue`, `invalidateQueue`;
- **legate alla vita del componente**: `componentMap`, `instanceMap`, `repeatIdsMap`, `repeatInstancesMap`,
  `invalidateIdsMap`, `invalidateInstancesMap`, `nonPersistentComponentSet`;
- **registri degli eventi delegati** (una voce per tipo di evento): `eventTargetRefs`, `activeHandlers`,
  `eventRegistered` (`delegate-registry.test.js`). La potatura (`cleanDelegateEvent`) è **pigra**: gira solo alla
  fine di un parse, quindi dopo un `remove` senza parse i registri restano pieni fino al parse successivo; per questo
  `memory.test.js` li esclude dallo snapshot. Invarianti dopo ogni parse: stesse chiavi nei tre registri, uguali ai
  tipi usati dalla pagina, riferimenti tutti vivi e uno per elemento, listener davvero attaccati a `#root` (spia su
  add/removeEventListener) uguali a `activeHandlers`.

Rete di sicurezza: `removeOrphanTempIds` (a ogni cambio rotta) svuota `bindPropsMap`, `bindComponentTobindId`,
`staticPropsMap`, `bindEventMap`, `currentRepeaterValueMap` (INCOERENZA 73). Un residuo in queste mappe sparisce alla rotta successiva e i test relativi non lo
vedono; il controllo assoluto con la pagina montata sì (verificato togliendo la `delete` in `getPropsFromParent`).

**Coerenza di repeat/invalidate** (`test/infra/mob-js-modules-check.js`, 2026-12-13). Le size non vedono il
**contenuto** delle mappe legate alla vita del componente: `repeatIdsMap`/`invalidateIdsMap` hanno per chiave il
componente scope, quindi un id vecchio rimasto nel suo array non cambia la size. `assertModulesConsistent()` attende le
code ferme (`settleQueues`) e confronta il contenuto con il rendering:

- mappe degli id ↔ mappe delle istanze: chiavi = componenti vivi, ogni id una sola volta, con la sua istanza, nell'array
  del suo `scopeId`. Un **array vuoto è ammesso**: un componente che ha avuto moduli e ora non più tiene la chiave con
  `[]` finché vive (`removeRepeatByRepeatId`/`removeInvalidateByInvalidateId` filtrano, `removeRepeaterId`/
  `removeInvalidateId` tolgono la chiave alla distruzione del componente). Decisione dell'utente;
- istanza: `initialized`, `host` consumato (segnaposto `<mobjs-repeat>`/`<mobjs-invalidate>` rimosso al primo accesso
  al contenitore), contenitore collegato e dentro l'elemento dello scope, prop osservate esistenti,
  `unsubscribe` (repeat: funzione; invalidate: uno per prop osservata), nessun contenitore condiviso tra due moduli
  (contenitore dedicato, `repeat.json`/`invalidate.json`);
- repeat vs DOM: un figlio del contenitore per voce di `currentData`; `currentData` sottosequenza ordinata dello stato
  osservato; `componentChildren` = componenti con quel `componentRepeatId`, radice dell'item
  (`repeaterInnerWrap ?? element`) figlia del contenitore, `currentRepeaterState` con l'indice della radice e il valore
  `currentData[indice]`; senza componenti `nativeDOMChildren` allineato ai figli (elemento, indice, valore);
- nessun componente di `componentMap` con l'elemento staccato dal DOM;
- proxi `current` ↔ stato salvato (solo item registrati con `trackRepeatProxi`): il proxi passato al `render`
  dell'item in posizione `i` dà `index === i` e `value` = `currentData[i]`, e coincide con `currentRepeaterState` di
  ogni componente dell'item. Due fonti per lo stesso item: il proxi (closure del render, ricalcola da `currentData`; con
  key cerca `item[key] === keyValue`) lo leggono `bindProps`/`bindObject`/`bindText`; `currentRepeaterState` (salvato
  dal watch, indice da `String(key)`) lo leggono `bindEvents`/`delegateEvents` e `bindProps` (secondo e terzo argomento
  della callback, accanto al proxi). I nodi nativi hanno solo il proxi.
  La libreria non salva il proxi: il render lo registra e lega il token alla radice dell'item (`PROXI_TOKEN_ATTR` sui
  nodi nativi e wrapper, prop `proxiToken` via `staticProps` sul componente radice).

Si registra con `afterEach(assertModulesConsistent)` (hook dell'harness, gira dopo ogni test passato) in `repeat`,
`invalidate`, `memory`, `matrioska`, `bind-cleanup`, `transit-maps`, e si chiama anche nei helper di passo (`setItems`,
`setLevel`, `set`, `scenario`) per i passi intermedi. Opzione `sharedContainerScopes`: tag degli host che violano di
proposito il contenitore dedicato (in `bind-cleanup` gli host `withComponent` dell'INCOERENZA 27). Il controllo è
verificato da `modules-check.test.js`: ogni test corrompe un dato e richiede il messaggio atteso. Ha trovato
l'INCOERENZA 62. `repeat-proxi.test.js` copre il proxi (key/senza key, componenti, nativi, wrapper con più componenti,
`clean`, annidati; riordino, inserimento, rimozione, valore cambiato, svuotamento, key duplicate, due `setState` nello
stesso tick, key numerica → stringa): a ogni passo il numero di proxi confrontati deve essere uguale alle radici di item
dei contenitori `.tracked`. Verificato con due mutazioni della libreria (proxi con key che restituisce l'indice di
creazione; `currentRepeaterState` dei persistenti non aggiornato): entrambe rosse.

Lo stesso file confronta le due fonti anche **dentro la callback di `bindProps`**, nel momento in cui scatta: gli
argomenti `value`/`index` (da `currentRepeaterState`) devono coincidere con `current.value`/`current.index` (proxi). Il
controllo a code ferme non vede un disallineamento transitorio durante l'aggiornamento, ma le props del figlio verrebbero
calcolate su dati misti. Coperte la modalità automatica (dipendenze dal proxi) e quella con `observe` esplicito (l'uso
documentato di `value`/`index`, snippet `bind-props-extra.js`). In modalità automatica `setBindProps` esegue la callback
una volta in più alla creazione, con argomenti segnaposto (`props({}, {}, 0)`), per rilevare le dipendenze: il risultato
è scartato, la chiamata si riconosce dallo stato senza chiavi, non si confronta e si conta a parte (meccanismo interno
senza effetti per l'utente, descritto nei readme di MobJs e in `docs/data/mob-js/bind-props.json`). Verificato
ritardando di 20ms l'aggiornamento di `currentRepeaterState` nel watch: rosso solo per il confronto nella callback, il
controllo a code ferme non lo vede.

**Matrice di dati** (`repeat-matrix-*.test.js`, app e controlli in `repeat-matrix.shared.js`). Ogni
`setState('items')` aggiorna insieme dieci varianti di primo livello (con e senza key × componente, componente con
`observe` esplicito, nativo, wrapper con due componenti, `clean`) e due repeat interni (con e senza key) in ogni gruppo
di un repeat esterno con key. Dopo ogni passo: i controlli di `repeat-proxi.test.js` (coerenza, proxi confrontati,
`bindProps` dentro la callback), testo e `bindEffect` (`data-effect` = `label:index`, classe `even`) attesi calcolati
dai dati (con key la prima voce per key), nodi conservati (con key per key, senza key per posizione, `clean` nessuno),
click su ogni item (`bindEvents`: value/index e proxi; `delegateEvents` dei nativi: proxi). Dati:

- `unique` / `duplicates-1` / `duplicates-2`: partenze (vuota, una voce, 3 e 6 uniche; doppioni adiacenti, sparsi,
  tutte uguali, misti) × 22 operazioni (shuffle: inverti, ruota, scambia, casuale; aggiunta in testa/mezzo/coda, tre
  sparse, doppione in testa/coda, raddoppio; rimozione in testa/mezzo/coda, alternata, tutte tranne una, svuota, togli
  doppioni; misti: label nuove sulle stesse key, tutte key nuove, togli+aggiungi+rimescola, metà + testa e coda).
- `fuzz-1..3`: 40 operazioni in catena per seed, key da un insieme di 8 (tornano e collidono), mutazioni dei gruppi,
  2–3 `setState` nello stesso tick. Con più `setState` nello stesso tick resta il primo che cambia la prop (il watch
  la congela, `freezePropById`): il test lo verifica sullo store.
- `nested`: `items` e `groups` nello stesso tick (INCOERENZA 63, trovata dal fuzz e corretta: un placeholder già preso
  dal parse, spostato dal repeat esterno, tornava in coda e il componente veniva registrato due volte).

File divisi per stare sotto il timeout di 30s per file (il più lento ~17s).

**Repeat e invalidate annidati** (`repeat-invalidate-*.test.js`, app e controlli in `repeat-invalidate.shared.js`).
L'invalidate da solo non ha diff (ricostruisce tutto): il rischio sta nelle combinazioni con il repeat. Stato `items`,
`groups`, `mode`; strutture: repeat con e senza key con, in ogni item, un invalidate su `mode` (componente con
`bindProps`/`bindEvents` dal proxi, nodo nativo con `bindObject`) e uno su `items` (la stessa prop del repeat, testo
statico letto dal proxi al render); invalidate su `mode` con due repeat su `items`; repeat su `groups` → invalidate su
`mode` → due repeat su `items`. Dopo ogni passo: coerenza (anche mappe di invalidate e componenti di render
precedenti), proxi confrontati, argomenti di `bindProps` nella callback, testo atteso, radici dei repeat conservate,
blocchi degli invalidate ricostruiti se e solo se la prop osservata è cambiata, click sul componente dentro
l'invalidate. Anche slot (radice dell'item = componente con slot con nome e senza nome, moduli dichiarati dall'host) e
`bindProps` verso figli con repeat propri (`ChildList`, al primo livello e in ogni gruppo), e un invalidate annidato
nell'invalidate dell'item (su `groups`: rinasce fuori dal render del repeat e deve conoscere comunque l'item). `fuzz-1..3`: 80 passi per seed (operazioni su `items`, gruppi, modo, più `setState` nello stesso tick in
ordine casuale). `nested`: passi deterministici dell'INCOERENZA 64 (trovata dal fuzz). `repeat-nested-destroy.test.js`: INCOERENZA 65
(rimozione di item con componente proprio e moduli annidati, trovata dal fuzz). `repeat-invalidate-hooks-fuzz-1..3`: lo stesso fuzz con
`beforeUpdate` asincrono (attese diverse a rotazione) e `afterUpdate` su ogni repeat e invalidate, più un secondo
aggiornamento su un'altra prop mentre i moduli aspettano (50 passi per seed). `repeat-invalidate-async-fuzz-1..3`:
fuzz di concorrenza: funzioni-componente asincrone (il parse si ferma dentro i moduli), con e senza `beforeUpdate`
asincrono, e da uno a tre aggiornamenti successivi su prop qualsiasi a distanze casuali (microtask → 45ms); lo stato
atteso si legge dallo store dopo ogni scrittura, senza i controlli sui nodi conservati (30 passi per seed; INCOERENZE
79–82). `async-parse-missed-update.test.js`: le stesse quattro in forma deterministica.
`repeat-mixed-items.test.js`: item con componente e item nativi nella stessa lista, e item che cambiano tipo con un
invalidate interno (INCOERENZA 83). `repeat-dom-moves.test.js`: con key si staccano solo i nodi rimossi o fuori ordine,
nel numero minimo (contati con un MutationObserver); focus, scroll e callback dei custom element che restano al loro
posto o si spostano. `custom-element-callbacks.test.js`: INCOERENZA 107 (componente con un custom element come radice
spostato da un repeat, a mano o dal pin di MobMotion: resta attivo; `disconnectedCallback` una volta sola, alla
distruzione). `repeat-current-lookup.test.js`: il proxi
`current` trova l'item senza scorrere la lista (letture della key contate, non tempi). `refs-order.test.js`: `getRefs` e `getRef` in ordine di DOM al momento della lettura, anche dopo un riordino
senza ref nuovi (INCOERENZA 108); aggiungere ref non confronta i nodi. `repeat-async-update.test.js`:
INCOERENZE 66 (invalidate nell'item e repeat lento sulla stessa prop) e 67 (modulo creato dal render di un repeat che
perde un cambio prima di attaccare il watch). `repeat-bind-missed-update.test.js`: INCOERENZA 68 (la stessa finestra nei moduli
bind di una riga nuova). `invalidate-bind-missed-update.test.js`: la 68 nel contenuto ricostruito da un
invalidate. `repeat-concurrent-update.test.js`: INCOERENZE 69 (secondo avvio dello stesso repeat durante il
`beforeUpdate`, guardia `activeRepeatMap`) e 70 (freeze contato tra moduli e blocco dell'utente), con una sequenza
casuale di `setState`/`emit` su repeat e invalidate della stessa prop. `tick-queue-limit.test.js`: INCOERENZA 71
(1001 righe con un invalidate e un repeat ciascuna aggiornati insieme: nessun warning di overflow delle code).
`parse-skip-component.test.js`: INCOERENZE 72 (componente che restituisce `''` o solo testo: warning, saltato, fratelli
montati), 73 (segnaposto uscito dal DOM durante l'await: si salta solo quel componente, niente onMount sui distrutti,
mappe di passaggio vuote) e 74 (`repeat()`/`invalidate()` dopo l'await di un componente distrutto).
`clear-node-modules.test.js`: INCOERENZA 75 (`removeDOM` e `renderComponent` su un nodo con repeat/invalidate del
componente stesso: moduli distrutti, nodo non riscritto, contenuto nuovo intatto).
`placeholder-hidden-content.test.js`: INCOERENZA 76 (il contenuto di un segnaposto non è visibile durante gli await del
parse, con e senza slot con nome; visibile negli slot dei componenti reali).
`uninitialized-modules-cleared.test.js`: INCOERENZE 77 e 78: moduli non ancora inizializzati in un nodo svuotato
(`removeDOM` in `onMount` con invalidate e con repeat; invalidate esterno ricostruito durante l'await del parse di un
invalidate o di un repeat interno: nessun modulo su un contenitore staccato, niente `afterUpdate` sul distrutto).

**Proxi scollegato** (`repeat-proxi-detached.test.js`, comportamento non documentato, fissato dal codice di
`repeater/update/get-proxi.js`). Il proxi può essere letto dopo la rimozione del suo item (bind che scattano ancora una
volta, callback differite, cleanup) e non deve lanciare:

- repeat distrutto (scope rimosso, item esterno rimosso, re-render dell'invalidate che lo contiene) o proxi creato a
  repeat già distrutto: `value` e `index` valgono `REPEAT_PROXI_FAIL` (`'__repeater_proxi_fail'`), `value.label` è
  `undefined`; la trap `set` rifiuta la scrittura;
- repeat vivo, item rimosso (con o senza key): `value` è un oggetto qualsiasi (oggi: con key l'ultimo valore
  dell'item, senza key la voce nella posizione limitata), `index` è limitato a `[0, lunghezza - 1]`.

È solo una misura di sicurezza contro i crash (decisione dell'utente, 2026-12-13): a repeat vivo il valore restituito è
indifferente e il test richiede solo un oggetto e un indice nell'intervallo; `REPEAT_PROXI_FAIL` invece è fissato
perché la libreria lo usa per saltare il render di item di un repeat distrutto (`update/utils.js`). La protezione copre
l'accesso di primo livello (`current.value.label`); uno più profondo su `REPEAT_PROXI_FAIL` lancerebbe, ma i moduli
bind (`bindEffect`, `bindText`, `bindObject`) controllano `isConnected` prima di leggere il proxi: scollegano i
watcher e non eseguono il render sul nodo staccato, quindi la protezione del proxi è la seconda rete. Dopo le letture
lo stato interno resta coerente e il repeat si aggiorna normalmente. Verificato togliendo una alla volta le tre
protezioni (controllo `alive` nel `get`, ripiego su `lastValue` con key, `clamp` dell'indice senza key): tutte rosse,
la seconda con il `TypeError` su `current.value.label`.

Conseguenza per l'isolamento: `initializeApp` si chiama **una volta per pagina** → una pagina per file
(`STRUTTURA.md` §4). Per scenari diversi nello stesso file si usano rotte diverse (`MobJs.loadUrl`).

## 6. API e fonti della specifica

Pubblica (`mob-js/modules.js`): `createComponent`, `useComponent`, `initializeApp`, `tick`, `loadUrl`,
`mainStore`, `getTree`, `getChildrenIdByName`, `getParentIdById`, `removeAndDestroyById`, `getStateById`,
`getStateByName`, `setStateById`, `setStateByName`, `updateStateByName`, `watchById`, `getPropsFromParent`,
`staticProps`, `getRoot`, `getPageTree`, `getPageTreeFromPath`, `getPagePath`, `getDebugMode`; più `htmlObject`,
`htmlString`.

Parametri della funzione componente (`type.d.ts`): `id`, `key`, `getProxi`, `getSelfProxi`, `getState`,
`setState`, `updateState`, `watch`, `watchParent`, `computed`, `emit`, `emitAsync`, `freezeProp`, `unFreezeProp`,
`bindProps`, `bindText`, `bindObject`, `bindEffect`, `bindEvents`, `delegateEvents`, `bindStore`, `staticProps`,
`invalidate`, `repeat`, `setRef`, `getRef`, `getRefs`, `onMount`, `getChildren`, `getParentId`, `remove`,
`renderComponent`, `addMethod`, `unBind`, `debug`.

Fonti: `docs/data/mob-js/*.json` (una per argomento: `component`, `initialization`, `html-object`, `bind-*`,
`delegate-events`, `repeat`, `invalidate`, `invalidate-vs-repeater`, `slot`, `routing`, `tick`, `memory-management`,
`watch`, `watch-parent`, `computed`, `emit`, `emit-async`, `freeze-prop`, `unfreeze-prop`, `static-props`, `refs`,
`on-mount`, `remove`, `remove-dom`, `get-children`, `get-parent-id`, `instance-name`, `methods`,
`use-method-by-name`, `use-method-array-by-name`, `set-state*`, `update-state*`, `get-state`, `get-proxi`,
`unbind`, `web-component`, `attributes`, `data-attribute`, `runtime`, `debug`…),
`mob-js/doc/README.md`, `mob-js/queue/readme.md`.

I componenti `benchmark` e `matrioska` del sito (`src/js/component/pages/`) sono già scenari complessi di
repeat/invalidate annidati: buoni candidati da cui ricavare test di integrazione.

## 7. Checklist

**Base**

- [x] `initializeApp`: wrapper, rotta index, `afterInit`, `componentDefaultProps` (`pageNotFound` → router).
- [x] `createComponent` + `useComponent`, tag, stato iniziale, `htmlObject`/`htmlString`, `attributes`.
- [x] `onMount` (e funzione di cleanup restituita), `setRef`/`getRef`/`getRefs`.
- [x] stato: `setState`, `updateState`, `getState`, proxi (`getProxi`/`getSelfProxi`), `watch`, `computed`.
- [x] `freezeProp`/`unFreezeProp` (INCOERENZA 13), `emit`/`emitAsync`.

**Binding**

- [x] `bindText`, `bindObject`, `bindEffect` (classi/stili), `bindProps` (padre → figlio).
- [x] `bindEvents` vs `delegateEvents` (un evento per tick, `:FORCE`; `preventDefault`: INCOERENZA 14).
- [x] `bindStore` (store esterni nel componente), `unBind`.
- [x] `staticProps`; `getPropsFromParent` rimandato ai web component.

**Struttura**

- [x] `repeat` senza key, con key (riordino, inserimento, rimozione), annidati.
- [x] `invalidate`, annidati; `invalidate` vs `repeat`.
- [x] `slot` (INCOERENZA 15), `instanceName`, `getChildren`, `getParentId`, `watchParent`, `getTree`. Componenti
      utente / web component: non coperti.
- [x] metodi per nome: `addMethod`, `useMethodByName`, `useMethodArrayByName`, `setStateByName`…

**Ciclo di vita e memoria**

- [x] `remove`, `removeAndDestroyById`, `removeDOM`, `renderComponent`. Rimozione DOM esterna (nodo tolto senza
      MobJs): non coperta.
- [x] cambio rotta: componenti della pagina precedente distrutti, mappe di `MobJsInternal` tornate alla size
      iniziale.
- [x] mappe di passaggio vuote a render concluso, dopo ogni passo (`transit-maps.test.js`): montaggio con tutti i
      moduli, repeat/invalidate (inserimento, rimozione, riordino, svuotamento), annidati nell'item, bindProps verso
      figli e slot, setState concatenati nello stesso tick, click delegato, `renderComponent`, contenuto senza slot
      corrispondente, `remove`, cambio rotta ripetuto.
- [x] `tick()` attende tutta la cascata bindProps → repeat/invalidate del figlio → bindProps dei nipoti, senza i
      frame di `settle()` (`tick-cascade.test.js`, INCOERENZA 30 corretta).
- [x] `renderComponent` nella coda di `tick()`: montato con la sua cascata anche senza `await`, in parallelo, `onMount`
      che attende `tick()` senza blocchi (`tick-render-component.test.js`). Limite accettato: INCOERENZA 31.
- [x] registri degli eventi delegati (`delegate-registry.test.js`): un listener per tipo (`:FORCE` sotto lo stesso
      tipo), riferimenti aggiunti senza listener nuovi, tipo rimasto senza elementi tolto alla potatura con listener
      scollegato dalla root, ri-registrazione, rotta senza eventi a 0, andata e ritorno senza accumulo.
- [x] repeat che svuota la lista: nessun residuo in `repeatInstancesMap` ecc. (`eventDelegationMap` è una WeakMap:
      senza size, fuori dal controllo).
- [x] contenuto di `repeatIdsMap`/`repeatInstancesMap`/`invalidateIdsMap`/`invalidateInstancesMap` coerente tra le
      mappe e con il rendering dopo ogni test e ogni passo (`mob-js-modules-check.js`, §5; `modules-check.test.js`).
      Repeat nativo con key e key duplicate: INCOERENZA 62 (corretta).
- [x] proxi `current` del render coerente con posizione nel DOM, `currentData` e `currentRepeaterState` dopo ogni
      aggiornamento (`repeat-proxi.test.js`, §5).
- [x] proxi letto dopo la rimozione dell'item o del repeat: nessun errore, `REPEAT_PROXI_FAIL` a repeat distrutto,
      un oggetto e un indice nell'intervallo a repeat vivo (`repeat-proxi-detached.test.js`, §5).
- [x] watcher di `bindEffect`/`bindText`/`bindObject` su nodi nativi dentro repeat/invalidate
      (`bind-cleanup.test.js`). Caso non esplicitato nella doc: il watcher vive nello store del componente che dichiara
      il bind e si scollega solo quando scatta e trova il nodo staccato. Per questo ogni bind osserva sempre anche le
      prop dei repeat/invalidate dello scope che contengono il nodo (`getEnclosingObserved`), così la rimozione stessa lo
      fa scattare. Il test conta `watcherByProp`
      dello store host (fuori da `MobJsInternal`), con bind che osservano solo prop mai modificate. Forme coperte: key,
      senza key, `clean`, annidati, invalidate. Rosso se si toglie l'osservazione forzata. Modulo annidato
      direttamente nella root dell'item: INCOERENZA 27 (corretta).
- [x] repeat/invalidate annidati distrutti con l'item del repeat esterno, anche quando sono il contenuto diretto della
      root dell'item (`bind-cleanup.test.js`, INCOERENZA 27). Pagine `#matrioska-repeat`/`#matrioska-invalidate`
      montate con i componenti reali (`matrioska.test.js`): crescita/calo dei tre livelli, `counter`, cambio rotta.
- [x] nodo con bind rimosso dal repeat e raccolto dal GC prima del controllo `isConnected`: watcher scollegati
      comunque (`bind-gc.test.js`, `globalThis.gc` con `--js-flags=--expose-gc`, INCOERENZA 28 corretta).
- [x] cosa osserva un bind e quando si scollega (`bind-watcher.test.js`): riga tolta prima del primo disegno, `observe`
      esplicito con `current`, `bindObject` con `${}` misti, bind fuori dalle liste, nodo tolto a mano.
- [x] quando un bind ridisegna (`bind-update.test.js`): un'altra lista non lo tocca, stesso risultato = stesso nodo e focus
      conservato, letture condizionali rilevate, `bindEffect` senza letture applicato una volta.

**Router**

- [x] `loadUrl`, hash con parametri, `redirect`, `pageNotFound`, `beforePageTransition`/`pageTransition`, titolo
      pagina (`basePageName`) (INCOERENZA 16). `restoreScroll` (navigazione storica): non coperto.
