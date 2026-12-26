# Archivio — incoerenze 1–124

Storico chiuso (2026-12-09 – 2026-12-27): ogni voce è corretta oppure confermata come comportamento voluto. Non si
aggiorna. Le voci aperte e le nuove stanno in `test/docs/INCOERENZE.md`.

- I numeri sono quelli citati come "INCOERENZA n" nel codice, nei test e nei documenti di `test/docs/`. Non sono in
  ordine: le voci sono raggruppate per libreria.
- Il testo è quello del momento in cui la voce è stata chiusa: file, funzioni e sezioni possono essere cambiati. Per
  il comportamento attuale valgono il codice e i tre `ARCHITETTURA.md`.
- "ARCHITETTURA §14 O<n>" rimanda alle osservazioni, ora in `OSSERVAZIONI.md` (in questa cartella).

---

## MobCore — store

### 1. Array letti via proxi non congelati

- **Dove**: `src/js/mob/mob-core/store/store-proxi.js`, `shouldFreeze` (trap `get`).
- **Cosa**: `shouldFreeze` usa `checkType(Object, value)`, falso per gli array. Il ramo
  `Array.isArray(value) ? Object.freeze([...value]) : …` non è mai raggiunto.
- **Effetto**: `proxi.list.push(2)` muta l'array dello store senza watch né computed. Gli oggetti invece sono
  restituiti come copie congelate (mutazione → `TypeError`).
- **Test**: `test/node/mob-core/store/proxi.test.js` → "array letti via proxi sono copie congelate".
- **Analisi** (2026-12-09): intento esplicito fin dal commit d'origine `6d12d558d` (solo Map/Set esclusi), dal
  commento in `shouldFreeze` ("Congela solo Array e Object normali"), dal ramo `Array.isArray` già presente e dalla doc
  (readme §GetProxi, `docs/data/mob-core/store.json`: "array or object … frozen copy"). MobJs non legge mai dal
  proxi (usa `store.get()` e i valori del watch) e non muta array di stato in place: la correzione tocca solo il
  codice applicativo. Nell'app nessuna mutazione in place di array letti via proxi; due `bindProps` passano array
  (`SearchOverlaySuggestion.list`, `DynamicListRepeater.data`), entrambi con `__type: Array` → confronto per
  contenuto, nessun watch in più nonostante la copia nuova a ogni lettura. Nessuna lettura di array via proxi dentro
  cicli (costo della copia trascurabile).
- **Esito** (2026-12-09): **corretto**. `shouldFreeze` include gli array (`checkType(Object) || checkType(Array)`).
  Test di regressione in `proxi.test.js` (verificati rossi sul codice precedente). Doc invariata: descriveva già il
  comportamento corretto. Da tenere presente: una prop **senza `__type`** che riceve un array letto dal proxi lo
  confronta con `===`, quindi la copia fa scattare il watch a ogni assegnazione.
- **Verifica live** (2026-12-09, utente, `npm run dev`): ricerca/suggerimenti, `#dynamic-list`, debug overlay,
  move-3d, scroll-to: tutto regolare, nessun errore in console.

### 2. Prop inesistente senza warning (`watch`; `getProp`/`emit`/`emitAsync` con `bindStore`)

- **Dove**: `src/js/mob/mob-core/store/store-watch.js`, `watchEntryPoint`.
- **Cosa**: se la prop non è nello store, il codice la cerca negli store collegati; senza `bindStore` l'id trovato è
  `''`, `watchMobStore` non trova lo stato e restituisce un no-op. `storeWatchWarning` (in `subscribeWatch`) non è
  raggiungibile per questo caso.
- **Effetto**: un refuso nel nome della prop passa in silenzio; `set`, `emit`, `getProp` invece avvisano.
- **Test**: `test/node/mob-core/store/watch.test.js` → "watch su una prop inesistente: warning".
- **Analisi** (2026-12-09): il problema era più ampio. `watch`, `getProp`, `emit`, `emitAsync` cercano la prop
  nello store e poi negli store collegati; se non la trovano proseguono con id `''` ed escono in silenzio. `watch`
  sempre, gli altri tre solo con `bindStore` (caso frequente in MobJs: `mainStore`, store globali). In più ogni `watch`
  su prop mancante aggiungeva una funzione vuota a `unsubscribeBindInstance` (liberata solo al `destroy`). In MobJs le
  chiavi osservate vengono da stringhe dell'utente o dall'autodetect del proxi del componente (prop collegate
  incluse): una chiave mancante è sempre un errore dell'utente. L'app collega gli store globali con `bindStore` e non
  legge proxi globali nei binding: nessun warning nuovo atteso.
- **Esito** (2026-12-09): **corretto**. Nei quattro entry point, se nessuno store (proprio o collegato) ha la prop:
  warning esistente (`storeWatchWarning`, `storeGetPropWarning`, `storeEmitWarning`) e uscita neutra (`watch` → unsubscribe
  vuoto non registrato, `getProp` → `undefined`, `emitAsync` → `{ success: false }`). Test:
  `test/node/mob-core/store/missing-prop.test.js` (matrice 5 metodi × con/senza `bindStore` + accumulo; 7 rossi sul
  codice precedente). Nota non corretta: `emitAsync` su store distrutto restituisce `''` invece di
  `{ success: false }`.
- **Verifica live** (2026-12-09, utente, `npm run dev`): nessun warning nuovo in console.

### 3. Profondità degli oggetti: dichiarazione vs `set`

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj` (controllo `dataDepth > 1`);
  `store-utils.js`, `getDataRecursive` (dichiarazione).
- **Cosa**: alla dichiarazione un oggetto dentro un gruppo (`{ group: { inner: { deep: 1 } } }`) dà warning di
  profondità. Con `set('group', { x: { a: 1 } })` lo stesso livello è accettato; viene rifiutato solo da
  `{ x: { a: { b: 1 } } }` in su.
- **Effetto**: un gruppo può ricevere via `set` una sotto-chiave oggetto che in dichiarazione non sarebbe ammessa.
- **Test**: `test/node/mob-core/store/write.test.js` → "sotto-chiave con oggetto di un livello".
- **Analisi** (2026-12-09): regola documentata (readme §"Default (controlled) object"): massimo due livelli (prop
  dello store + chiavi del gruppo); oltre, warning e validation `false`. Il controllo in `setObj` era
  `maxDepth(value) > 1`: un oggetto di un livello (terzo livello effettivo) passava in silenzio con `set` e con
  validation `true` in dichiarazione. Scanner dei blocchi `state:`/`props:`/`createStore(` in `src/js` (verificato su
  un file di prova): nessuna dichiarazione coinvolta; i dati delle forme Move3D arrivano al gruppo `component` di
  `Move3DItem`, la cui sotto-chiave `props` è `'any'` (controllo saltato).
- **Esito** (2026-12-09): **corretto**. `setObj` rifiuta qualunque oggetto semplice come valore di una sotto-chiave
  non `'any'` (`dataDepth === 0` per passare; gli array restano ammessi). Dichiarazione: dato aggiunto, validation
  `false`, warning. `set`: rifiutato, validation `false`, warning. Test in `write.test.js` e `declaration.test.js`
  (2 rossi sul codice precedente). Doc precisata (readme, `docs/data/mob-core/store.json`).
- **Rivista** (2026-12-12, voce 58): nel `set` la validation resta invariata anche sulla chiave profonda; la
  dichiarazione non cambia.

### 4. `deepClone` non usato

- **Dove**: `src/js/mob/mob-core/store/clone-obj.js`.
- **Cosa**: `deepClone` non è importato da nessun modulo di `src/` (né esportato da `MobCore`). `update` con
  `clone: true` usa `cloneValueOrGet` (`store-utils.js`), che è una copia **superficiale**.
- **Effetto**: codice morto; la doc di `update` ("Creates a copy of original data") non dice che la copia è
  superficiale.
- **Test**: `test/node/mob-core/utils/equality-clone.test.js` testa `deepClone` (verde) e `cloneValueOrGet`
  (superficiale, verde). Nessun `todo`: da decidere se rimuovere `deepClone`, usarlo, o precisare la doc.
- **Esito** (2026-12-09): `deepClone` resta nel codice, non usato per ora (decisione dell'utente). Doc di `update`
  precisata: `clone` è una copia superficiale (`store/readme.md`, `docs/data/mob-core/store.json`).

### 48. Gruppi, `__transform`: saltato se il valore grezzo è uguale al vecchio valore trasformato — **voluto, documentato**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj` (blocco "Transform value",
  `checkEquality(…, subVal, subValOld)`).
- **Cosa**: per ogni chiave il gruppo applica `__transform` solo se il valore **grezzo** passato è diverso dal vecchio
  valore **già trasformato**. La prop singola (`setProp`) trasforma sempre.
- **Effetto**: con `__transform: v => v * 2`, dopo `set(4)` (→ 8) un `set(8)` dà 16 sulla prop singola e 8 nel
  gruppo. Il commento nel codice dichiara l'intento (non ritrasformare le chiavi non cambiate, utile con lo spread di
  `update`), ma il confronto è tra grandezze diverse (grezzo vs trasformato).
- **Test**: `test/node/mob-core/store/group-options.test.js` → "nuovo valore uguale al vecchio già trasformato".
- **Da decidere**: (a) trasformare sempre come `setProp` (lo spread di `update` ritrasforma anche le chiavi non
  cambiate: con transform non idempotenti cambia il valore); (b) saltare il transform solo per le chiavi non presenti
  nel payload, o (c) confrontare con `checkEquality` dopo il transform; (d) voluto, documentarlo.
- **Analisi** (2026-12-12): il controllo è stato introdotto apposta (`1f0b03ba0`, "transform only mutated props"):
  `update` con spread e `proxi.g = { ...proxi.g, x }` ripassano tutte le chiavi; senza controllo un transform non
  idempotente deriva a ogni scrittura su un'altra chiave (`v => v * 2`: 8 → 16 → 32). Lo store vede solo il valore:
  non può distinguere una chiave invariata dello spread da un valore grezzo che coincide col valore trasformato, quindi
  (a), (b), (c) reintroducono la deriva (lo spread si usa anche con `set` e con il proxi). La differenza dalla prop
  singola esiste solo con transform non idempotenti; con quelli idempotenti saltare o applicare dà lo stesso valore.
  Transform in `src/js`: tutti idempotenti (`toUpperCase`, `Math.round`, `clamp`, ordinamento) tranne
  `src/js/test/store-test/store-test.js` (`obj.prop4`, `value + 1`, pagina di prova); `matrioska` dipende da `oldVal`
  ma è una prop singola. Al contrario è la prop singola a derivare: `update('n', v => v)` ritrasforma (lasciato così).
- **Esito** (2026-12-12): **voluto, documentato** (decisione dell'utente). Codice invariato, commento in `setObj`
  precisato. Doc: `store/readme.md` e `docs/data/mob-core/store.json` (§`__transform`: nei gruppi transform solo sulle
  chiavi cambiate, consigliati transform idempotenti). Test in `group-options.test.js`: il `todo` diventa "un valore
  uguale a quello corrente non è trasformato, sulla prop singola sì"; nuovi "lo spread di update e del proxi non
  ritrasforma le chiavi invariate" e "__transform idempotente (clamp): gruppo e prop singola danno lo stesso
  risultato". Precisazione (2026-12-12, controllo di coerenza): l'equivalenza con
  transform idempotenti vale solo se il valore corrente è già passato dal transform; `__value` iniziale e
  `quickSetProp` non trasformano (`__value: 15` con clamp a 10: `set` di 15 → 10 sulla singola, 15 nel gruppo).
  Documentato in readme e `store.json` con l'effetto dei transform non idempotenti anche sulla prop singola
  (riscrittura e `update` ritrasformano); test "valore corrente non trasformato (__value fuori range,
  quickSetProp)…" e "rilettura e riscrittura, update +1 ritrasformano".

### 49. Gruppi: `__type` sbagliato rifiuta tutto il payload, `__strict` solo la chiave — **voluto, documentato**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj` ("Check type of each propierties" vs
  "Filter all props that pass the strict check").
- **Cosa**: `set('g', { x: 'a', y: 5 })` con `x: Number` rifiuta anche `y` (valido). Con `__strict` e validazione
  fallita su `x`, invece, `y` viene scritto.
- **Effetto**: due regole diverse di scarto nello stesso `set`; il risultato dipende da quale controllo fallisce.
- **Test**: `group-options.test.js` → "una chiave di tipo sbagliato è scartata, le altre scritte".
- **Da decidere**: (a) tipo per chiave come `__strict` (il test `todo` descrive questa); (b) voluto: il tipo è un
  errore di programmazione, tutto o niente; documentarlo nel readme.
- **Analisi** (2026-12-12): le due regole sono nel `setObj` originale (`a50f91623`, 2023-03, `simpleStore.js`:
  "Filter all props that pass the strict check… If all Object prop fail strict check return"), scarto per chiave di
  `__strict` voluto. In `setObj` tutti i controlli strutturali (valore non oggetto, chiave inesistente, tipo,
  profondità) rifiutano tutto il payload con warning; solo `__strict` (validazione dei dati) scarta per chiave, in
  silenzio. Stessa distinzione della prop singola (tipo → warning e rifiuto, strict → rifiuto silenzioso). Allineare il
  tipo a `__strict` lo renderebbe l'eccezione fra i controlli strutturali.
- **Esito** (2026-12-12): **voluto, documentato** (decisione dell'utente). Codice invariato. Doc: regole di scarto in
  `store/readme.md` e `docs/data/mob-core/store.json` (§Default (controlled) object). Test in
  `group-options.test.js`: il `todo` diventa "una chiave di tipo sbagliato rifiuta tutto il payload, anche le chiavi
  valide"; nuovo "errori strutturali rifiutano tutto il payload con warning, __strict scarta solo la chiave in
  silenzio". Trovata durante l'analisi la voce 54.

### 50. Prop avanzata con `__value` oggetto senza `'any'`: `__skipEqual`, `__validate`, `__strict` ignorati — **corretto** (warning in dichiarazione)

- **Dove**: `src/js/mob/mob-core/store/store-utils.js`, `getPropRecursive`; `store-set.js`, `setObj`.
- **Cosa**: `{ data: { __value: { a: 1 }, __validate, __strict } }` finisce in `setObj` (il valore è un oggetto e il
  tipo non è `'any'`), ma le opzioni sono salvate per prop (`fnValidate.data`, `strict.data`, `skipEqual.data`), non
  per chiave. `setObj` legge `fnValidate.data.a`, `skipEqual.data.a`: tutti `undefined`.
- **Effetto**: un `set` con valore identico fa scattare il watch; `__validate`/`__strict` non hanno effetto; a ogni
  scrittura (e alla dichiarazione) il warning "validation function return undefined or have you used Object instead
  'ANY'"; alla dichiarazione anche "fail validation during definition". Stesso caso di `__type: Object` (test in
  `declaration.test.js`, che fissa solo il warning). Il readme dice che `Object` è omesso di proposito.
- **Test**: `group-options.test.js` → due test "prop avanzata con __value oggetto senza 'any'".
- **Da decidere**: (a) trattarla come gruppo applicando le opzioni della prop a ogni chiave; (b) rifiutarla in
  dichiarazione con un warning chiaro (suggerire `'any'` o il gruppo); (c) voluto, il warning basta; in quel caso
  riscrivere i test per fissare l'attuale.
- **Analisi** (2026-12-12): nessun uso in `src/js` né in `docs/snippets` (tutte le prop avanzate con un oggetto,
  letterale o da variabile, dichiarano `'any'`; `__type: Object` mai usato). Il caso era previsto: il warning di
  `setObj` dice "have you used Object instead 'ANY'?", e il readme (§__type) dice che `Object` è omesso di proposito.
  Difetti: warning a ogni scrittura invece che in dichiarazione, "fail validation during definition" fuorviante,
  messaggio condiviso con la validate che restituisce `undefined` (voce 52). Scartate: (a) semantica nuova senza caso
  d'uso; promozione automatica ad `'any'` (implicita, contraddice la doc, il `set` passerebbe da merge a sostituzione).
- **Esito** (2026-12-12): **corretto** con un warning dedicato in dichiarazione (decisione dell'utente), il resto resta
  com'è (uso non supportato). `store-utils.js`, `getDataRecursive`: al primo livello, prop avanzata con `__value`
  oggetto semplice e tipo diverso da `'any'` (qualunque maiuscola) → `storeObjectValueNotAnyWarning`
  (`store-warining.js`). Dentro un gruppo non serve: è già un errore di profondità. Test in `group-options.test.js`: i
  due `todo` diventano "si comporta come un gruppo, … ignorati" (fissa l'attuale); nuovi "un warning dedicato alla
  dichiarazione" (rosso sul codice precedente) e "nessun warning dedicato per 'any' …, gruppi, Map, Set, array". Doc:
  §__type in `store/readme.md` e `docs/data/mob-core/store.json`. I warning a ogni scrittura e "fail validation during
  definition" tolti con la voce 52.

### 51. `quickSetProp` di un valore semplice su un gruppo: il `set` successivo lancia `TypeError` — **corretto**, poi **superata** (voce 57)

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `storeQuickSetEntrypoint` e `setProp` (riga
  `fnTransformation[prop]?.(val, oldVal)`).
- **Cosa**: `quickSetProp` non fa controlli (come da doc): `quickSetProp('g', 5)` su un gruppo scrive `5`. Il `set`
  successivo passa da `setProp` (il valore corrente non è più un oggetto) e chiama `fnTransformation.g`, che è
  l'oggetto delle trasformazioni per chiave → `TypeError: fnTransformation[prop] is not a function`.
- **Effetto**: crash invece di un warning. Anche `quickSetProp('g', { x: 1 })` su `{ x, y }` sostituisce senza merge
  e perde `y` per sempre (`set('g', { y })` → warning chiave inesistente): fissato come comportamento attuale in un
  test verde.
- **Test**: `group-options.test.js` → "quickSetProp di un valore semplice su un gruppo, poi set".
- **Da decidere**: (a) `setProp` usa le opzioni solo se sono funzioni (`typeof … === 'function'`); (b) `quickSetProp`
  su un gruppo fa merge o avvisa; (c) voluto (uso improprio), documentare nel readme di `quickSetProp`.
- **Analisi** (2026-12-12): i crash sono due, simmetrici. Gruppo ← `5` poi `set('g', 7)` → `TypeError` in `setProp`;
  prop semplice ← `{ a: 1 }` poi `set('count', { a: 2 })` → `TypeError` in `setObj`
  (`validationStatusObject[prop]` è un booleano). Negli altri casi lo stato resta bloccato con warning; un gruppo ←
  `{ x: 1 }` perde `y` per sempre. Causa: `storeSetEntryPoint` sceglie `setObj`/`setProp` dal valore corrente, i
  metadati della prop hanno la forma dichiarata; solo `quickSetProp` può cambiare forma. Uso: solo `eventStore`
  (`currentFrame` a ogni frame, `instantFps`, numeri) e `store-test/map-store.js`; MobJs non lo espone. Scartate:
  difese in `setProp`/`setObj` (stato incoerente), percorso dalla forma dichiarata (rompe il caso della voce 50).
- **Esito** (2026-12-12): **corretto** (decisione dell'utente: guardia di forma + merge sui gruppi; `quickSetProp` resta
  un'opzione mirata, con il minor costo possibile). `store-set.js`: `getQuickSetValue`, chiamata solo se uno dei due
  valori è di tipo `object`. Gruppo: solo oggetti, merge con le chiavi esistenti, chiave non dichiarata → tutto
  rifiutato (come `set`, voce 49); prop non `'any'`: oggetti rifiutati; `'any'`: qualunque valore. Warning
  `storeQuickSetShapeWarning`, `storeQuickSetKeysWarning`. Nessun controllo su transform, tipo, validate, strict,
  skipEqual. **Misure** (Node, 2M chiamate con un watcher, mediana di 7, alternando `HEAD` e nuovo codice): numero
  ~125–127 → ~127–128 ns/chiamata (nel rumore); gruppo ~146–153 → ~204–207 ns/chiamata (merge + controllo chiavi). Una
  prima versione con la guardia inline costava ~+5 ns anche sui numeri (funzione più grande, peggio ottimizzata):
  spostata in una funzione separata. Test in `group-options.test.js`: 7 test (merge, nessun controllo di tipo,
  chiave non dichiarata, i due cambi di forma senza `TypeError`, `'any'`, primitivi/array/Map/funzioni); 4 rossi sul
  codice precedente; il `todo` diventa "quickSetProp di un valore non oggetto su un gruppo: warning, valore invariato,
  set successivi senza TypeError"; il test verde "sostituisce senza merge" rimosso. Doc: readme §quickSetProp e sezione nuova in
  `docs/data/mob-core/store.json` (prima assente dal sito), snippet `quick-set-prop.js`. Tipo
  (`type.d.ts`): il valore di `quickSetProp` è `Partial<T[K]>`, come `set` (merge sui gruppi).
- **Estensione** (2026-12-12, review del lavoro; decisione dell'utente): la guardia non controllava la profondità.
  `quickSetProp('g', { x: { a: 1 } })` scriveva un terzo livello; da lì ogni `update`/proxi con spread del gruppo
  (che ripassa `x`) era rifiutato dal controllo di profondità di `setObj`, e la validation di `x` diventava `false`.
  Ora un oggetto semplice come valore di una chiave non `'any'` rifiuta tutto con warning
  (`storeQuickSetDepthWarning`), validation invariata come gli altri rifiuti della guardia; array e chiavi `'any'`
  ammessi (come `set`). Costo solo sul percorso dei gruppi: un `isPlainObject` per chiave. Il `__type` delle chiavi
  resta non controllato (scopo di `quickSetProp`): una chiave di tipo sbagliato blocca allo stesso modo gli spread
  finché un `set` non la riporta valida; documentato nel readme. Test in `group-options.test.js`: "… chiave troppo
  profonda …", "… rifiutato per profondità: update e proxi con spread restano utilizzabili" (2 rossi sul codice
  precedente), "… oggetti ammessi nelle chiavi 'any', array nelle altre" (verde, non regressione).
- **Superata** (2026-12-12): `quickSetProp` rimosso dallo store, voce 57.

### 52. `__validate` che restituisce `undefined`: warning solo nei gruppi — **corretto** (validate deve restituire un booleano)

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj` (`storeObjectIsNotAnyWarning`) vs `setProp`.
- **Cosa**: nel gruppo una validate che restituisce `undefined` (es. `return` dimenticato) dà "validation function
  return undefined or have you used Object instead 'ANY'". Sulla prop singola nessun warning: `getValidation().n` è
  `undefined`, il watch riceve `undefined`.
- **Effetto**: lo stesso errore dell'utente è segnalato o no a seconda di dove è dichiarata la prop.
- **Test**: `group-options.test.js` → "__validate che restituisce undefined su prop singola".
- **Da decidere**: (a) stesso warning anche in `setProp`; (b) togliere il warning dai gruppi (resta il caso
  della voce 50 da coprire altrimenti); (c) voluto.
- **Analisi** (2026-12-12): il problema riguarda ogni risultato non booleano. `undefined` con `__strict`: nel gruppo
  nessun warning (chiave scartata prima del ciclo che avvisa). `1`/`'ok'` con `__strict`: la prop singola passa
  (truthy), il gruppo scarta (`=== true`). `getValidation()` e il watch ricevevano il valore grezzo, la doc dice
  "boolean result". Nel gruppo con `__strict` la validate era chiamata due volte per chiave (filtro strict + ciclo di
  validation). Dopo la voce 50 la parte "have you used Object instead 'ANY'" era superflua e causava i warning a ogni
  scrittura (e "fail validation during definition") sulle prop della voce 50. Le 13 `__validate` dell'app restituiscono
  tutte booleani.
- **Esito** (2026-12-12): **corretto** (decisione dell'utente: non booleano = non valido, nessuna conversione
  truthy/falsy; è compito dell'utente restituire un booleano). `store-set.js`: `runValidate` usata da `setProp` e
  `setObj`: nessuna funzione → `true` (caso voce 50, nessun warning), `true`/`false` invariati, altro → warning
  `storeValidateNotBooleanWarning` (`'prop'` o `'prop.key'`) e `false`. `setObj` valida ogni chiave una volta e
  riusa il risultato per il filtro strict e per `validationStatusObject` (le chiavi scartate da strict mantengono lo
  stato precedente, invariato). Tolto `storeObjectIsNotAnyWarning`. Comportamento cambiato: sulla prop singola una
  validate truthy non booleana ora non è valida (nessun caso nell'app). Test in `group-options.test.js`: il `todo` è
  sostituito dalla matrice "__validate → …, __strict …: stesso esito per prop singola e gruppo" (7 risultati × strict
  sì/no: valore, validation nel watch e in `getValidation`, un warning per ciascuna); "chiamata una sola volta per
  chiave a ogni set" con strict; prop della voce 50 "nessun warning a ogni scrittura". 12 rossi sul codice precedente.
  Il warning descrive oggetti e funzioni con il tipo (`received a object`): `String()` lanciava `TypeError` su un
  oggetto senza prototipo, già alla dichiarazione (test "oggetto senza prototipo o una funzione: warning senza
  errori, non valido", rosso sulla prima versione del warning). `declaration.test.js` ("__type Object non equivale ad 'any'"): ora verifica il
  warning di dichiarazione e nessun warning al `set`. Doc: §__validate in `store/readme.md` e
  `docs/data/mob-core/store.json`.

### 53. Validation di un gruppo: watch e `getValidation` ricevono il riferimento allo stato interno — **corretto** (watch) / **voluto, documentato** (`getValidation`)

- **Dove**: `src/js/mob/mob-core/store/store-set.js` (`validationValue: validationStatusObject[prop]` in `setObj`),
  `store-emit.js`, `store-debug.js` (`storeGetValidationEntryPoint` restituisce `validationStatusObject`).
- **Cosa**: per un gruppo il terzo argomento del watch è l'oggetto `validationStatusObject[prop]`, mutato in place dai
  `set` successivi. `getValidation()` restituisce l'intero `validationStatusObject` interno.
- **Effetto**: un watcher che conserva la validation la vede cambiare dopo (`[{ x: false }]` diventa `[{ x: true }]`);
  `getValidation().g.x = …` modifica lo stato dello store. Per le prop singole il watch riceve un booleano (copia),
  ma `getValidation().n = …` muta comunque lo stato.
- **Test**: `group-options.test.js` → "il watch riceve una copia, getValidation non espone lo stato interno".
- **Da decidere**: (a) copia superficiale per il watch dei gruppi e per `getValidation` (costo: un oggetto per set di
  un gruppo); (b) solo `getValidation` congelato/copia; (c) voluto (performance), documentarlo.
- **Analisi** (2026-12-12): il valore di un gruppo segue già la copia alla scrittura (`store[prop] = { ...vecchio,
...nuovo }`): nello stesso watch il valore ricevuto resta stabile, la validation no (stesso oggetto mutato in place;
  vale anche per `emit`). `getValidation()` invece si comporta come `get()` e `getProp()`, che restituiscono lo stato
  interno (verificato: `getProp('g').x = 99`, `get().n = 42` mutano lo store senza watch); la lettura protetta è il
  proxi (copie congelate, voce 1). Uso: solo l'overlay di debug (`JSON.stringify`); MobJs non usa la validation.
- **Esito** (2026-12-12): watch/emit **corretti** con la copia alla scrittura della validation dei gruppi (`setObj`:
  `validationStatusObject[prop] = { ...validationStatusObject[prop] }` prima di scrivere); `getValidation()` **voluto,
  documentato** come `get`/`getProp` (sola lettura per convenzione). Decisione dell'utente. Test in
  `group-options.test.js`: il `todo` è sostituito da "validation di un gruppo nel watch: oggetto stabile, …",
  "validation di un gruppo ricevuta da emit: non modificata dai set successivi" e "getValidation restituisce lo stato
  interno (sola lettura per convenzione, come get e getProp)", con nuovo oggetto a ogni `set` di gruppo che aggiorna la validation (3 rossi sul
  codice precedente). L'helper `record` del file non copia più la validation: tutti i test che lo usano verificano
  anche la stabilità. Doc: §Get, §Get props,
  §__validate in `store/readme.md` e `docs/data/mob-core/store.json`. **Misure** (`set` di un gruppo con una chiave
  validata e un watcher, 500k chiamate, mediana di 7): la copia costa ~+12–16 ns (~2%). Nello stesso passaggio
  ottimizzata `runValidate` della voce 52 (argomenti posizionali, etichetta del warning costruita solo quando serve,
  validazione dentro il `map` del filtro strict senza oggetto intermedio): rispetto a `HEAD` il `set` di un gruppo
  passa da ~+40–55 ns a nessuna differenza misurabile (655–668 ns contro 652–675 ns), copia inclusa.

### 54. Gruppi: il controllo di profondità rifiuta il `set` ma la validation delle altre chiavi è già aggiornata — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj`: il ciclo di validazione (scrive
  `validationStatusObject[prop][subProp]`) gira prima del controllo di profondità.
- **Cosa**: `set('g', { x: { a: 1 }, y: -5 })` con `y: { __validate: v => v > 0 }`: il `set` è rifiutato (valori
  invariati `{ x: 1, y: 1 }`), ma `getValidation().g` diventa `{ x: false, y: false }`. `y` riceve lo stato di un
  valore (`-5`) mai scritto. Il `false` su `x` è voluto (voce 3).
- **Effetto**: validation incoerente con il valore nello store. Gli altri rifiuti strutturali (tipo, chiave
  inesistente, valore non oggetto) arrivano prima della validazione e non hanno il problema.
- **Test**: `group-options.test.js` → "controllo di profondità fallito: la validation delle altre chiavi non è
  aggiornata".
- **Da decidere**: (a) spostare il controllo di profondità prima della validazione (mantenendo il `false` sulla chiave
  troppo profonda); (b) voluto, documentarlo.
- **Analisi** (2026-12-12): la profondità era l'unico errore strutturale (voce 49) controllato dopo la validazione:
  oltre alla validation incoerente, le `__validate` venivano chiamate su un payload rifiutato (con risultato non
  booleano anche il warning della voce 52 per valori mai scritti). Alla dichiarazione il percorso è diverso e va
  mantenuto (voce 3): dati già nello store, chiavi valide validate, `false` sulla chiave profonda. Alternativa (b)
  ripristinare la validation precedente (possibile con la copia alla scrittura della voce 53): scartata, le validate
  sarebbero state comunque chiamate.
- **Esito** (2026-12-12): **corretto** (decisione dell'utente: opzione (a)). `setObj`: profondità controllata subito
  dopo il tipo, prima della validazione. `set`: copia alla scrittura della validation, `false` sulle chiavi profonde,
  resto invariato, uscita senza chiamare le validate. Dichiarazione: validazione di tutte le chiavi, poi `false` sulle
  chiavi profonde (invariato). Test in `group-options.test.js`: il `todo` diventa "profondità rifiutata: la validation
  delle altre chiavi resta invariata, false solo sulla chiave profonda"; nuovi "nessuna __validate chiamata …", "la validation ricevuta prima da un watcher non cambia", "profondità alla dichiarazione … (voce 3)"; 2
  rossi sul codice precedente. Restano verdi i test della voce 3 (`write.test.js`, `declaration.test.js`). Doc: regole
  di scarto in `store/readme.md` e `docs/data/mob-core/store.json` (errori strutturali prima della validazione).
  Misura: `set` valido di un gruppo invariato rispetto a `HEAD` (nel rumore).
- **Rivista** (2026-12-12, voce 58): tolto anche il `false` sulla chiave profonda nel `set`.

### 55. Tipo sbagliato alla dichiarazione: validation mancante (prop singola e tutte le chiavi del gruppo) — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setProp` e `setObj` (controllo del tipo con `initalizeStep`).
- **Cosa**: `mobStore({ n: { __value: 'a', __type: Number }, g: { x: { __value: 'a', __type: Number }, y: 0 } })`:
  valori nello store e warning di tipo, ma `getValidation()` è `{ g: {} }`. `n` è `undefined`; nel gruppo mancano sia
  `x` sia `y` (valida), perché il tipo sbagliato faceva uscire prima della validazione.
- **Effetto**: validation non booleana, contro la voce 52; il primo watch del gruppo riceve un oggetto senza la chiave
  sbagliata (`{ y: true }`). Incoerente con la profondità alla dichiarazione (voce 3: `false` sulla chiave, le altre
  validate).
- **Esito** (2026-12-12): **corretto** (decisione dell'utente). Il tipo alla dichiarazione segue la regola della
  profondità: dato già nello store e mantenuto, warning, validation `false` sulla chiave sbagliata senza chiamarne la
  validate, chiavi valide validate normalmente. Prop singola: `false`, validate non chiamata. Le chiavi troppo
  profonde alla dichiarazione seguono lo stesso percorso: la loro validate non è più chiamata (prima lo era, con il
  risultato poi sovrascritto da `false`). Nel `set` nulla cambia: tipo sbagliato → tutto il payload rifiutato (voce
  49). Test in `declaration.test.js` ("tipo sbagliato alla dichiarazione …", 5 test, rossi sul codice precedente);
  restano verdi i test della voce 3 e 54. Doc: regole di scarto e §__type in `store/readme.md` e
  `docs/data/mob-core/store.json`.

### 56. `quickSetProp`: validation `true` nel watch ma non nello stato, booleano anche sui gruppi — **corretto**, poi **superata** (voce 57)

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `storeQuickSetEntrypoint` (`validationValue: true` costante).
- **Cosa**: il watch riceveva sempre `true` mentre `getValidation()` restava invariato: dopo `set('n', -1)` (validation
  `false`) un `quickSetProp('n', 5)` passava `true` al watch e lasciava `false` nello stato. Su un gruppo il watch
  riceveva il booleano `true` invece dell'oggetto per chiave di ogni altro percorso (`validation.x` → `undefined`).
- **Esito** (2026-12-12): **corretto** (decisione dell'utente: scrivere `true` nello stato, la doc "validation `true`"
  resta valida). Prop singola e `any`: `true` (scritto solo se diverso). Gruppo: nuovo oggetto (copia alla scrittura,
  voce 53) con `true` solo sulle chiavi passate, le altre mantengono il loro stato. Watch e `getValidation()` ricevono
  lo stesso valore; aggiornata anche con `emit: false`; invariata se la forma è rifiutata (voce 51). Test in
  `group-options.test.js` ("quickSetProp su prop singola: validation true scritta nello stato …", "… su un gruppo:
  true solo sulle chiavi passate …", "… con emit false …", "… rifiutato per la forma …", "… su 'any' …"; 5 rossi sul
  codice precedente, compreso il test esistente del merge sui gruppi aggiornato all'oggetto per chiave). Doc:
  §quickSetProp in `store/readme.md` e `docs/data/mob-core/store.json`. **Misure** (2M chiamate, mediana di 7, copie
  di HEAD e del lavoro nello scratchpad): primitivi ~+6 ns (127 → 133 ns; costo dell'accesso per chiave a
  `validationStatusObject`, invariato con un helper separato o con il valore del watch costante), gruppi ~+22 ns
  (180 → 203 ns, la copia). Interno: `quickSetProp` è usato solo dall'eventStore (`currentFrame`, `instantFps`),
  una chiamata per frame. Costo accettato dall'utente (2026-12-12).
- **Superata** (2026-12-12): `quickSetProp` rimosso dallo store, voce 57.

### 57. `quickSetProp`: opzione dello store cresciuta oltre il suo scopo, usata solo per il contatore dei frame — **rimosso**

- **Dove**: `src/js/mob/mob-core/store/` (`storeQuickSetEntrypoint`, `getQuickSetValue` in `store-set.js`, metodo in
  `index.js`, tipi, warning); `events/raf-utils/handle-frame.js` e `load-fps.js` (unici usi).
- **Cosa**: nato come scrittura senza controlli per le animazioni, con le voci 51, 56 e la review successiva ha
  accumulato guardia di forma, merge sui gruppi, controllo di profondità, scrittura della validation: un secondo
  percorso di scrittura da tenere coerente con `set`, con casi limite propri (chiave di tipo sbagliato in un gruppo
  che blocca gli spread successivi).
- **Analisi** (2026-12-12, review del lavoro sullo store): usi reali solo due. `handle-frame.js` scrive
  `currentFrame` a ogni frame (3 punti), `load-fps.js` scrive `instantFps` una volta a fine misura. Nessun `watch` né
  computed su nessuna delle due prop: a ogni frame si pagavano `checkIfPropIsComputed` (copia del Set dei computed),
  la copia dello stato in `updateMainMap` e `runCallbackQueqe` su una lista vuota. Lettori di `currentFrame`:
  `handleFrameIndex.add`, `handleCache` (3 punti); di `instantFps`: `handle-frame`, `load-fps`,
  `MobCore.getInstantFps()`, `stagger-utils` (via `MobCore.store.get()`).
- **Esito** (2026-12-12): **rimosso** (decisione dell'utente). `currentFrame` esce da `eventStore`: variabile di modulo
  in `events/raf-utils/frame-state.js` (`getCurrentFrame`/`setCurrentFrame`, nessun osservatore: nessuno lo osserva;
  modulo separato per evitare l'import circolare con handle-frame). `instantFps` resta in `eventStore`, scritto con
  `set` (una scrittura per misura, API pubblica invariata). `quickSetProp` eliminato da store, tipi
  (`MobStorequickSetProp`, `MobStoreQuickSetEntryPoint`, `EventStore.currentFrame`), warning, readme, `store.json`,
  snippet, JSDoc di `createStore`, pagina di prova `store-test/map-store.js`. Test: eliminati quelli di
  `quickSetProp` (`write.test.js`, `group-options.test.js`, una riga in `computed.test.js` e `lifecycle.test.js`);
  `frame-limit.test.js` usa `setCurrentFrame`, i test dello stagger `MobCore.store.set('instantFps', …)`. Voci 51 e
  56 superate. **Rottura di API**: `store.quickSetProp` (documentato nel sito) e `MobCore.store` senza
  `currentFrame` (`get().currentFrame`, `watch('currentFrame')`; mai documentato nel sito).

### 58. Gruppi: `set` rifiutato per profondità scrive `false` nella validation senza notificarlo — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj` (controllo di profondità, ramo del `set`).
- **Cosa**: `set('g', { x: { a: 1 } })` su `{ x: 1, y: 0 }`: valore invariato, nessun watch, ma
  `getValidation().g.x` diventa `false`. Il `false` resta nello stato e arriva nei watch successivi: dopo
  `set('g', { y: 5 })` il watch riceve valore `{ x: 1, y: 5 }` con validation `{ x: false, y: true }`, finché `x`
  non è riscritta.
- **Effetto**: validation che non descrive il valore salvato (x vale 1, valido), lo stesso difetto corretto dalla
  voce 54 per le altre chiavi. Unico errore strutturale del `set` che tocca la validation: valore non oggetto, chiave
  non dichiarata e tipo sbagliato la lasciano invariata (voce 49).
- **Analisi** (2026-12-12, review del lavoro): il `false` veniva dalla voce 3 (2026-12-09), mantenuto nella voce 54.
  Dopo la voce 57 nel percorso `set` non può entrare un valore troppo profondo: il `false` del `set` non descrive mai
  il valore salvato. Alla dichiarazione sì (il dato è nello store), e lì resta. Nessun consumatore interno: MobJs non
  legge la validation, solo il debug overlay e la pagina di prova. Opzioni: (A) togliere il `false` nel `set`;
  (B) tenerlo e notificare il watch (valore invariato, validation nuova): la validation descriverebbe il tentativo e
  non il valore salvato, contro `__strict` come filtro (le chiavi scartate tengono la validation dell'ultimo valore
  accettato), da estendere al tipo per coerenza, watch e binding rieseguiti a ogni `set` rifiutato; (C) documentarlo.
- **Esito** (2026-12-12): **corretto** (decisione dell'utente: opzione A). Il `set` troppo profondo esce come quello
  di tipo sbagliato: warning, nessuna scrittura di valore né di validation. Regola unica: la validation descrive il
  valore salvato; un errore strutturale è segnalato dal warning. Dichiarazione invariata (`false` sulla chiave, voci 3
  e 55). Test: `write.test.js` ("… oggetto di un livello → warning, nessuna modifica, validation invariata"),
  `group-options.test.js` ("profondità rifiutata: validation invariata, anche sulla chiave profonda, nessuna
  scrittura", "… il watch del set successivo riceve la validation dei valori salvati", "… più chiavi profonde: un solo
  warning per set"); 4 rossi sul codice precedente. Doc: readme §Default (controlled) object e regole di scarto,
  `docs/data/mob-core/store.json`.

### 59. Gruppo dichiarato con una chiave non valida: ogni `update`/proxi con spread è rifiutato — **voluto, documentato**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj` (controllo del tipo e della profondità, ramo del `set`).
- **Cosa**: `mobStore({ g: { x: { __value: 'a', __type: Number }, y: 0 } })` (oppure `g: { x: { a: 1 }, y: 0 }`,
  troppo profonda): il dato resta nello store con validation `{ x: false, y: true }` (voci 3 e 55). Da lì
  `update('g', (g) => ({ ...g, y: 5 }))` e `proxi.g = { ...proxi.g, y: 5 }` ripassano `x`: tipo o profondità
  sbagliati, tutto il payload è rifiutato con warning (voce 49), `y` non cambia. Funziona solo `set('g', { y: 5 })`
  senza `x`, oppure correggere prima `x` con un `set` esplicito.
- **Effetto**: un errore di dichiarazione (già segnalato dal warning) blocca in silenzio tutte le scritture con spread
  del gruppo, con un warning a ogni tentativo che indica `x` e non la scrittura in corso. Coerente con le regole di
  scarto, ma non documentato nel readme. Era lo stesso caso annotato per `quickSetProp` nella voce 51 (estensione);
  dopo la voce 57 l'unica strada che porta a questo stato è la dichiarazione.
- **Analisi** (2026-12-12, check globale dopo la voce 58): il transform ha già lo stesso problema risolto per lo spread
  (voce 48): salta le chiavi il cui valore è uguale a quello salvato. Lo store non distingue una chiave invariata dello
  spread da un valore passato esplicitamente, ma qui la differenza è innocua: una chiave uguale al valore salvato non
  cambia lo store. Opzioni: (A) voluto, documentarlo nel readme (regole di scarto) e fissarlo con un test; (B) i
  controlli strutturali (tipo, profondità) saltano le chiavi uguali al valore salvato, che tengono la loro validation
  senza chiamarne la validate; le altre chiavi seguono le regole attuali.
- **Test** (`todo`, descrivono l'opzione B): `group-options.test.js` → "gruppo dichiarato con una chiave di tipo
  sbagliato: update e proxi con spread aggiornano le altre chiavi", "gruppo dichiarato con una chiave troppo
  profonda: …". Rossi sul codice attuale (`y` resta 0). Con l'opzione A si riscrivono per fissare il rifiuto.
- **Esito** (2026-12-12): **voluto, documentato** (decisione dell'utente: opzione A). Un errore di dichiarazione è un
  errore di programmazione già segnalato dal warning: lo store non diventa tollerante ai dati non validi, la regola
  "un errore strutturale rifiuta tutto il payload" resta senza eccezioni. Codice invariato. Test riscritti in
  `group-options.test.js` ("gruppo dichiarato con una chiave di tipo sbagliato / troppo profonda: update e proxi con
  spread rifiutati, set della chiave la corregge"): spread rifiutati con warning, valore e validation invariati, nessun
  watch; `set` senza la chiave funziona; un `set` esplicito della chiave la corregge e lo spread torna a funzionare.
  Doc: regole di scarto in `store/readme.md` e `docs/data/mob-core/store.json`.

### 60. Valore uguale saltato da `skipEqual`: la validation è riscritta senza notificare il watch — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setProp` (`validationStatusObject[prop] = isValidated` prima
  del controllo `isEqual`) e `setObj` (validation per chiave scritta prima di `isPrevValueEqualNew`). Lo stato persiste
  anche senza `updateMainMap`: `validationStatusObject` è lo stesso oggetto condiviso dalla copia superficiale dello
  stato.
- **Cosa**: con una `__validate` che dipende dal valore precedente o da stato esterno, `set('n', 2)` su `n: 1` dà
  validation `true` e notifica il watch; un secondo `set('n', 2)` è saltato da `skipEqual` (nessun watch), ma
  `validate(2, 2)` → `false` è scritto nello stato. Stesso comportamento nei gruppi per chiave. Con validate che
  dipendono solo dal valore il risultato non cambia mai: il caso esiste solo con validate impure o basate su `oldValue`.
- **Effetto**: validation che cambia senza che nessun watch lo sappia; il watch successivo la riceve con un valore che
  non l'ha prodotta. Stesso tipo di difetto della voce 58. Con `__strict` non succede: la scrittura esce prima.
- **Stato attuale fissato da un test**: `group-options.test.js` → "valore uguale con __validate non-strict che
  fallisce: validation aggiornata a false, nessun watch (singola e gruppo)" (aggiunto in `c81b96732` come test di
  caratterizzazione; il comportamento non è nel readme).
- **Opzioni**: (A) un `set` saltato da `skipEqual` non tocca la validation, come un `set` rifiutato (voce 58: la
  validation descrive il valore salvato, che non è cambiato); costo nullo, la validate resta chiamata. (B) voluto:
  la validation descrive l'ultimo tentativo, documentarlo nel readme (§`__skipEqual` / §`__validate`). (C) notificare
  il watch quando la validation cambia anche a valore uguale.
- **Test** (`todo`, descrive l'opzione A): `group-options.test.js` → "valore uguale saltato da skipEqual: validation
  invariata, nessun watch (singola e gruppo)". Rosso sul codice attuale (singola: `false` invece di `true`; gruppo
  verificato a parte, `{ x: false, y: true }`). In contraddizione con il test di caratterizzazione sopra: alla
  decisione si elimina uno dei due (A → togliere `todo` ed eliminare quello di caratterizzazione; B → eliminare il
  `todo`, documentare).
- **Esito** (2026-12-12): **corretto** (decisione dell'utente: opzione A). `setProp`: il controllo `isEqual` precede la
  scrittura della validation. `setObj`: `isPrevValueEqualNew` è calcolato prima della copia (voce 53) e della scrittura
  della validation per chiave. La validate resta chiamata (serve a `__strict`, che filtra prima del confronto); la
  dichiarazione non cambia (`initalizeStep` non esce su valore uguale). Test in `group-options.test.js`: `todo` tolto
  ("valore uguale saltato da skipEqual: validation invariata, nessun watch (singola e gruppo)"); il test di
  caratterizzazione riscritto con l'esito nuovo ("… saltato da skipEqual, validation invariata, nessun watch …",
  validate con stato esterno); entrambi rossi sul codice precedente. Nuovo, verde anche prima (non regressione):
  "valore uguale con __skipEqual false: validation riscritta e watch chiamato". Doc: §`__skipEqual` in
  `store/readme.md` e `docs/data/mob-core/store.json`, JSDoc di `createStore` (`modules.js`) e `type.d.ts`.

### 61. Gruppi: `skipEqual` vale per l'intero `set`, una chiave invariata ripassata riceve una nuova validation — **voluto, documentato**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `setObj` (validate di ogni chiave passata, `isPrevValueEqualNew`
  calcolato sull'intero gruppo).
- **Cosa**: `g: { x: { __value: 1, __validate: (v, old) => v !== old }, y: 0 }`, dopo `set('g', { x: 2 })` la validation
  è `{ x: true, y: true }`. `update('g', (g) => ({ ...g, y: 5 }))` ripassa `x` uguale: il `set` non è saltato (`y`
  cambia), `validate(2, 2)` → `false`, validation `{ x: false, y: true }` con `x` ancora 2. Stesso esito con una
  validate a stato esterno. `set('g', { y: 5 })` senza `x` non la tocca.
- **Effetto**: è il caso della voce 60 a livello di chiave. Una prop singola nello stesso caso è saltata; il
  `__transform` dei gruppi salta già le chiavi uguali (voce 48). Qui però il watch è notificato e riceve la nuova
  validation: non c'è uno stato che cambia in silenzio. Con validate che dipendono solo dal valore il risultato non
  cambia mai.
- **Analisi** (2026-12-12, check finale dello store dopo le voci 59 e 60): il readme diceva già "called once for each
  key passed to `set`" e il commento in `setObj` che la validazione è sempre eseguita. Opzioni: (A) voluto,
  documentarlo in §`__skipEqual`; (B) le chiavi uguali al valore salvato, con `skipEqual` attivo, tengono la loro
  validation quando il `set` passa per altre chiavi.
- **Esito** (2026-12-12): **voluto, documentato** (decisione dell'utente: opzione A). Codice invariato, commento in
  `setObj`. Test in `group-options.test.js`: "gruppo, chiave invariata passata insieme a una che cambia: validation
  riscritta e notificata; set senza la chiave non la tocca" (verde, fissa il comportamento). Doc: §`__skipEqual` in
  `store/readme.md` e `docs/data/mob-core/store.json`, JSDoc di `createStore` (`modules.js`) e `type.d.ts`.

### 84. Watcher `wait`: resta con un valore vecchio se un altro watcher riscrive la prop — **corretto**

- **Dove**: `src/js/mob/mob-core/store/fire-queque.js`, `runCallbackQueqe`.
- **Cosa**: un watcher `wait` deve ricevere l'ultimo valore. Non succedeva in due casi, con `set('a', 5)` e un watcher
  che riporta a 3 i valori maggiori:
    - correzione fatta in un callback `wait`: gli altri `wait` ricevevano solo `(5, 0)`. La voce usciva da `waitMap` dopo
      i callback: il `set` interno la aggiornava senza prenotare un nuovo loop, poi veniva cancellata;
    - correzione fatta in un watcher sincrono registrato prima: il `wait` riceveva `(5, 5)`. Il `set` annidato prenotava
      3, poi il giro esterno riprendeva e lo sovrascriveva con 5. Con i watcher in ordine inverso era corretto.
- **Altri effetti**: `emit` della stessa prop in un callback `wait` ignorato; dopo un errore in un callback `wait` i
  `wait` di quella prop non scattavano più; destroy in un watcher sincrono, il `wait` registrato dopo scattava comunque.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O1).
- **Esito** (2026-12-19): **corretto** (decisione dell'utente). La voce esce da `waitMap` prima dei callback; i `wait` si
  prenotano prima di chiamare i sincroni. Conseguenza voluta: un `wait` che riscrive ogni volta un valore diverso gira a
  ogni loop, prima si fermava dopo un giro. Test in `watch.test.js` (voce 84): quattro rossi sul codice precedente, uno
  di non regressione (sincrono registrato dopo). Doc: `store/readme.md` §Watch, ARCHITETTURA §5.1, §5.2, I6.
- **Effetto collaterale** (2026-12-20, rilettura a freddo): un watcher `wait` registrato da un watcher sincrono durante
  il giro non riceve più il valore di quel giro (prima lo riceveva al loop dopo), parte dal cambio successivo; un
  sincrono aggiunto durante il giro è ancora chiamato subito. **Voluto, documentato** (decisione dell'utente):
  registrare watcher dentro altri watcher è un pattern da evitare, non si aggiunge codice per sostenerlo. Test in
  `watch.test.js` ("watcher aggiunti da un watcher sincrono"), ARCHITETTURA §5.1 e O9, readme §Watch.

### 85. `computed` con target congelato: l'aggiornamento va perso — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `fireComputed`; `frozen-prop.js`, `setFrozenPropEntryPoint`.
- **Cosa**: con `double = count * 2`, `freezeProp('double')`, `set('count', 5)`, `unFreezeProp('double')`, `double`
  restava 2. `fireComputed` svuotava la coda delle dipendenze, poi `storeSetEntryPoint` saltava la scrittura in
  silenzio: il target restava vecchio finché una dipendenza non cambiava di nuovo.
- **Effetto**: in MobJs `repeat` e `invalidate` congelano la prop osservata mentre si aggiornano. Lista filtrata da un
  computed, filtro cambiato in quel momento: stato e DOM restavano sul filtro precedente. Riprodotto con `invalidate`
  (anche senza `beforeUpdate`) e con `repeat` con `beforeUpdate` asincrono o righe con un componente asincrono.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O2).
- **Test**: `test/node/mob-core/store/frozen-prop.test.js` (8 test, 6 rossi sul codice precedente);
  `test/browser/mob-js/computed-frozen-target.test.js` (10 test, 4 rossi sul codice precedente).
- **Esito** (2026-12-19): **corretto** (decisione dell'utente). I target saltati sono segnati in
  `computedSkippedByFreeze`; `unFreezeProp` prenota il ricalcolo al loop successivo, con i valori attuali. Un `set`
  diretto su una prop congelata resta scartato. Conseguenza voluta: il modulo fa un secondo aggiornamento se il
  risultato è cambiato. Doc: `store/readme.md` §freezeProp, ARCHITETTURA dello store §6.4, I8, ARCHITETTURA di MobJs
  §7.3, `docs/data/mob-js/freeze-prop.json`.

### 86. `checkEquality`: `TypeError` con valori non del tipo dichiarato, `Map` diverse considerate uguali — **corretto**

- **Dove**: `src/js/mob/mob-core/store/check-equality.js`, `checkEquality`, `areMapsEqual`.
- **Cosa**: con `Array`, `Map` e `Set` il confronto presumeva due valori del tipo dichiarato. Non è vero in due casi:
    - `{ __value: null, __type: Array }`: il valore iniziale resta nello store con un warning, poi il primo `set`
      corretto lanciava `Cannot read properties of null (reading 'length')`. La prop non si poteva più correggere;
    - gruppo, `set('g', { arr: null })`: il confronto che precede `__transform` usa il valore grezzo, non ancora
      controllato. Lanciava invece di dare il warning di tipo.
- **Nello stesso file**: con `__type: Map`, due `Map` della stessa dimensione con chiavi diverse e valori `undefined` risultavano uguali
  (`get` di una chiave assente dà `undefined`): il `set` era saltato in silenzio.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O3); il caso delle `Map` analizzando la correzione.
- **Test**: `test/node/mob-core/store/write.test.js` (voce 86), 10 test, rossi sul codice precedente.
- **Esito** (2026-12-19): **corretto** (decisione dell'utente). Valori non entrambi del tipo dichiarato sono diversi: il
  `set` prosegue e decide il controllo del tipo. `areMapsEqual` verifica anche che la chiave esista. Conseguenza: nei
  gruppi il `__transform` della chiave riceve anche il valore sbagliato, come già per la prop singola. Doc: ARCHITETTURA
  §4.3.

### 87. Watcher `wait`: `oldValue` sbagliato se il valore precedente è `null` o `undefined` — **corretto**

- **Dove**: `src/js/mob/mob-core/store/fire-queque.js`, `runCallbackQueqe`.
- **Cosa**: con più `set` nello stesso loop un watcher `wait` riceve l'ultimo valore e quello che c'era prima del primo
  `set`. Con `p` iniziale `null` e `set` a 1, 2 e 3 riceveva `(3, 1)` invece di `(3, null)`:
  `existing?.oldValue ?? oldValue` scambiava un `null` salvato per un valore mancante. Stesso caso con `undefined`; con
  `0`, `''` e `false` era corretto.
- **Effetto**: chi usa `oldValue === null` per riconoscere il primo caricamento di un dato non vedeva il passaggio.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O4).
- **Test**: `test/node/mob-core/store/watch.test.js` (voce 87), 5 test: rossi sul codice precedente. Con valore iniziale
  `0`, `''` e `false` il rosso viene dal secondo giro, che riparte da `null`.
- **Esito** (2026-12-19): **corretto** (decisione dell'utente). Si controlla se la voce esiste, non il suo valore. Numero
  di chiamate e valore nuovo invariati. Doc: ARCHITETTURA §5.2.

### 88. `computed` rifiutato: scrive il target e chiama i watcher — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `storeComputedEntryPoint`, `storeComputedAction`; `index.js`,
  `computed`.
- **Cosa**: un computed con dipendenze circolari, o su un target che ne ha già uno, dà un warning e non viene registrato,
  ma:
    - il controllo del ciclo arrivava dopo la scrittura del valore iniziale. Con `a = 1` e `b = a * 10`, il computed
      rifiutato `a = b + 1` portava `a` a 11 e `b` a 110; `c = c + 1` portava `c` da 0 a 1;
    - `index.js` prenotava l'`emit` del target in ogni caso: i suoi watcher scattavano senza un cambio.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O5).
- **Test**: `test/node/mob-core/store/computed.test.js` (voce 88), 4 test, rossi sul codice precedente.
- **Esito** (2026-12-19): **corretto** (decisione dell'utente). Il ciclo si controlla prima di calcolare;
  `storeComputedEntryPoint` restituisce se il computed è registrato e solo allora parte l'`emit`. Computed validi e
  warning invariati. Senza dipendenze esplicite la funzione gira comunque una volta, per rilevarle. Doc: ARCHITETTURA
  §6.1.

### 89. Istanze di classe ed elementi DOM: confrontati e copiati come oggetti semplici — **corretto**

- **Dove**: `src/js/mob/mob-core/store/`: `check-equality.js` (`areObjectsEqual`), `store-proxi.js` (`shouldFreeze`),
  `store-utils.js` (`cloneValueOrGet`).
- **Cosa**:
    - `skipEqual` confrontava due oggetti per proprietà enumerabili. Due elementi DOM diversi, due `Promise` o due istanze
      con campi privati non ne hanno: risultavano uguali e il `set` era saltato in silenzio. Succedeva in una prop
      `any`, in un `Array` e dentro un oggetto `any`;
    - proxi e `update` con `clone: true` davano una copia semplice delle istanze, senza metodi, anche se il readme indica
      `any` proprio per le classi.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O6); il confronto analizzando la correzione,
  riprodotto in Chrome.
- **Test**: `test/node/mob-core/store/write.test.js` e `proxi.test.js` (voce 89), `test/browser/mob-core/store-dom-types.test.js`.
- **Esito** (2026-12-19): **corretto** (decisione dell'utente). Si copiano e si confrontano per contenuto solo gli oggetti
  semplici (`isPlainObject`, `store-type.js`: prototipo `null` o `Object.prototype`, anche di un iframe); array, `Map`,
  `Set`, `Date` e `RegExp` come prima. Conseguenze volute: il proxi restituisce l'istanza vera, non congelata; con
  `clone` un'istanza passa per riferimento (una copia perderebbe i campi privati), quindi mutarla richiede `emit`; un
  `set` con un'istanza nuova ma equivalente fa scattare i watcher. Doc: `store/readme.md` §Proxi, §Update,
  §__skipEqual, `docs/data/mob-core/store.json`, ARCHITETTURA §4.2, §4.3, §7.

### 90. `checkType(Function)` rifiuta le funzioni `async` e i generatori — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-type.js`, `isFunction`; usata anche da MobMotion e MobJs con
  `MobCore.checkType`.
- **Cosa**: il controllo accettava solo `[object Function]`, ma una funzione async è `[object AsyncFunction]`. In una prop
  `__type: Function` il `set` era rifiutato con un warning di tipo, e un valore iniziale async aveva validation `false`.
- **Effetto in MobMotion**: `add` e `addAsync` della timeline, `add` del sequencer e i callback dello scroller scartavano
  una funzione async con un warning ("is not a function") e non la eseguivano.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O7).
- **Test**: `test/node/mob-core/store/declaration.test.js` (3) e `test/node/mob-motion/clock/async-timeline.shared.js` (1, a
  60 e 120Hz), voce 90, rossi sul codice precedente.
- **Esito** (2026-12-19): **corretto** (decisione dell'utente). `typeof value === 'function'`. In MobMotion una funzione
  async è eseguita ma non attesa; in `addAsync` deve comunque chiamare `resolve()`, altrimenti la timeline resta ferma,
  come con una funzione normale. Dove serve un numero (es. `duration`) resta non valida: restituisce una Promise.

### 91. `bindStore`: controlli di nomi e cicli incompleti — **corretto**

- **Dove**: `src/js/mob/mob-core/store/bind-store.js`, `bindStoreEntryPoint`.
- **Cosa**:
    - `bindStore(a)` e poi `bindStore(b)` con una prop in comune: accettato senza warning. `get()` dava il valore di `b`,
      `getProp` e proxi quello di `a`. Nello stesso array il conflitto era invece rilevato;
    - il confronto usava `get()`, che include gli store collegati al child: due child che collegano lo stesso store, o un
      nome presente solo in un nipote, facevano rifiutare il legame anche se il parent non vede quelle prop;
    - i cicli si riconoscevano solo tra due store. Con `a → b → c → a` e un computed per store che dipende dal successivo
      i ricalcoli non finivano mai.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O8).
- **Test**: `test/node/mob-core/store/bind-store.test.js` (voce 91), 6 test; aggiornato "bind circolare diretto", che si
  aspettava il warning di conflitto.
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). Si confrontano le prop proprie di self, degli store già
  collegati e dei nuovi; i cicli si cercano lungo tutta la catena. Ordine: cicli, doppioni, nomi: per un ciclo diretto o
  uno store collegato a sé stesso il warning ora parla di dipendenza circolare. Doc: `store/readme.md` §BindStore,
  ARCHITETTURA §8.

### 92. Store: quattro dettagli incoerenti (warning doppio, commento, computed senza target, `emitAsync`) — **corretto**

- **Dove**: `src/js/mob/mob-core/store/`: `store-proxi.js`, `index.js`, `store-set.js` (`storeComputedEntryPoint`),
  `store-emit.js` (`storeEmitAsyncEntryPoint`).
- **Cosa**:
    - scrivere via proxi sul target di un computed stampava due volte lo stesso warning (`checkIfPropIsComputed` avvisa
      già);
    - il commento di `getProxi` chiedeva di chiamare prima `bindStore`, ma il proxi rilegge lo store a ogni accesso e
      vede anche i legami successivi;
    - un computed con un target inesistente avvisava ma era registrato: la funzione girava a ogni cambio, con un warning
      ogni volta. Con il target di uno store collegato il valore non cambiava, ma i watcher di quello store scattavano;
    - `emitAsync` su uno store distrutto restituiva `''` invece di `{ success: false }`, come da tipo.
- **Trovato** (2026-12-19) scrivendo `store/doc/ARCHITETTURA.md` (§14 O12).
- **Test**: voce 92 in `computed.test.js` (2) e `proxi.test.js` (2, uno di non regressione); aggiornato `lifecycle.test.js`,
  che fissava `''`.
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). Un computed su una prop non propria è rifiutato con un
  warning, prima di eseguire la funzione. Doc: `store/readme.md` §Emit async, ARCHITETTURA §6.1.

### 93. Un errore in un callback del loop successivo blocca per sempre altri store — **corretto**

- **Dove**: `src/js/mob/mob-core/utils/next-tick.js`, `useNextLoop`; `store/store-set.js`, `fireComputed`.
- **Cosa**: la coda di `useNextLoop` è una per tutta l'app. Se una funzione lanciava, quelle dopo di lei nello stesso
  giro erano scartate. Ma ognuna era l'unica a poter sbloccare lo stato che l'aveva prenotata:
    - `fireComputed` scartato: `computedRunning` restava `true`, nessun ricalcolo veniva più prenotato. Tutti i computed
      di quello store erano fermi per sempre;
    - giro dei `wait` scartato: la voce restava in `waitMap`, i `wait` di quella prop non scattavano più;
    - la funzione di un computed che lancia: stesso blocco per il suo store, perché `computedRunning` si abbassava dopo
      il calcolo.
- **Esempio**: il `wait` dello store A lancia; nello stesso loop lo store B ha un computed in coda e C un `wait`. B
  restava a `double = 2` anche dopo `set('n', 7)` e `set('n', 9)` in loop successivi, il watcher di C non veniva più
  chiamato. In console un solo errore, quello di A.
- **Storia**: era l'osservazione O14 di `store/doc/ARCHITETTURA.md`, confermata come voluta il 2026-12-20 con la
  descrizione "un errore ferma le altre funzioni dello stesso loop". Il blocco permanente non era nell'analisi: trovato
  lo stesso giorno rileggendo a freddo documento e fix. Presente da prima delle voci 84–92. Il readme dice che un errore
  deve fermare lo script, ma dentro un `setTimeout` lo script continua.
- **Test**: `test/node/mob-core/utils/next-loop.test.js` (4, tre rossi sul codice precedente e uno di non regressione);
  `test/node/mob-core/store/lifecycle.test.js` (2, rossi sul codice precedente).
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). `useNextLoop` esegue il giro in un `try/finally`:
  l'errore non è intercettato, le funzioni rimaste tornano in coda davanti a quelle prenotate nel frattempo e girano al
  loop successivo. `fireComputed` svuota la coda e abbassa `computedRunning` prima di chiamare le funzioni. Conseguenze:
  dopo un errore le funzioni rimaste arrivano un loop più tardi; si perde solo il lavoro della funzione che ha lanciato;
  un `set` dentro la funzione di un computed (uso vietato) non perde più il ricalcolo dei computed dipendenti. Vale per
  tutto ciò che usa `useNextLoop`, anche MobJs. Non toccato: `useMicrotask` ha la stessa forma, ma lo store non lo usa.
  Doc: `store/readme.md` §useNextLoop e "architectural note", ARCHITETTURA §1, §2.4, §6.2, I14, O13, O14.

### 94. Destroy di uno store: un suo watcher `wait` su una prop di uno store collegato scatta ancora — **corretto**

- **Dove**: `src/js/mob/mob-core/store/`: `destroy.js`, `store-watch.js` (`watchMobStore`), `fire-queque.js`.
- **Cosa**: `parent.bindStore(child)`, `parent.watch('c', cb, { wait: true })` su una prop del child, `child.set('c', 1)`
  e `parent.destroy()` nello stesso loop: al loop successivo `cb` veniva chiamato. Il watcher vive nel child, quindi la
  voce in `waitMap` è sotto l'id del child: `removeIdFromWaitMap` del parent non la raggiunge, e l'unsubscribe chiamato
  dal destroy, per regola, non ferma un callback già in coda. Per le prop proprie il destroy lo fermava.
- **Effetto**: in MobJs il `watch` del componente passa `wait` allo store e i componenti collegano store globali: il
  callback di un componente distrutto poteva girare una volta.
- **Trovato** (2026-12-20) rileggendo a freddo `store/doc/ARCHITETTURA.md` (§5.2 "Il `destroy` sì", I12). Presente da
  prima delle voci 84–92.
- **Test**: `test/node/mob-core/store/bind-store.test.js` (voce 94), 4 test: due rossi sul codice precedente, due di non
  regressione (unsubscribe normale; destroy dentro un callback dello stesso giro).
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). L'unsubscribe interno accetta `{ removeQueued: true }` e
  toglie il callback dalla voce in coda (`removeCallbackFromWaitMap`); lo usa solo `destroy.js`. La voce resta, gli
  altri callback girano. Limiti accettati: la stessa funzione registrata con `wait` sulla stessa prop da due store è
  tolta dalla coda per entrambi, per quel giro (già oggi gira una volta sola, i callback in coda sono deduplicati); un
  destroy dentro un callback `wait` dello stesso giro non ferma i callback successivi, come per le prop proprie.
  L'opzione è raggiungibile anche dall'unsubscribe restituito da `watch`, ma non è API pubblica. Doc: `store/readme.md`
  §Watch, `docs/data/mob-core/store.json`, ARCHITETTURA §5.2, §10, I12, O15.

### 95. Scrittura via proxi dopo il destroy dello store: `TypeError` — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-proxi.js`, trap `set` di `createDynamicProxy`.
- **Cosa**: dopo `store.destroy()`, `proxi.a = 1` lanciava `TypeError` ("'set' on proxy: trap returned falsish"), senza
  warning, con `getProxi`, `getSelfProxi` e `getBoundedProxi`. Senza record la trap restituiva `false`. `set`,
  `update`, `emit` e la lettura dal proxi escono invece in silenzio.
- **Effetto**: in MobJs il componente riceve il proxi dello store. Una scrittura in un callback asincrono (fetch,
  timeline, timeout) arrivata dopo il destroy del componente lanciava; la stessa scrittura con `setState` no.
- **Trovato** (2026-12-20) rileggendo a freddo `store/doc/ARCHITETTURA.md` (§1 "ogni metodo esce subito", §9 senza la
  riga). Presente da prima delle voci 84–92.
- **Test**: `test/node/mob-core/store/lifecycle.test.js` (voce 95), 2 test: uno rosso sul codice precedente, uno di non
  regressione (i `TypeError` per errori di programmazione restano).
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). La trap restituisce `true` quando lo store non esiste più:
  scrittura ignorata, nessun errore e nessun warning. Invariati i `TypeError` con warning per prop non propria, target
  di un computed e sola lettura. Doc: `store/readme.md` §Destroy, `docs/data/mob-core/store.json`, ARCHITETTURA §1, §7,
  §9, O16.

### 96. `watch` con `immediate` su una prop inesistente: due warning — **corretto**

- **Dove**: `src/js/mob/mob-core/store/index.js`, `watch`; `store-watch.js`, `watchEntryPoint`, `watchMobStore`.
- **Cosa**: `store.watch('missing', cb, { immediate: true })` dava il warning di `watch` e, al loop successivo, quello
  di `emit`: l'`emit` di `immediate` era prenotato anche senza watcher registrato. Nessun callback chiamato, solo un
  warning in più. È lo schema della voce 88 (computed rifiutato), non allineato su `watch`.
- **Trovato** (2026-12-20) rileggendo a freddo `store/doc/ARCHITETTURA.md` (§12, percorsi paralleli). Presente da prima
  delle voci 84–92.
- **Test**: `test/node/mob-core/store/watch.test.js` (voce 96), 2 test: uno rosso sul codice precedente, uno di non
  regressione (`immediate` su una prop di uno store collegato).
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). `watchEntryPoint` restituisce `{ unwatch, success }`,
  come `storeComputedEntryPoint`; `index.js` prenota l'`emit` solo con `success`. Il valore restituito da `watch`
  all'utente non cambia: sempre una funzione. Doc: ARCHITETTURA §5.3, §12, O17.

### 97. `bindStore` di uno store già distrutto: accettato in silenzio — **corretto**

- **Dove**: `src/js/mob/mob-core/store/bind-store.js`, `bindStoreEntryPoint`.
- **Cosa**: `parent.bindStore(child)` con `child` già distrutto non dava warning e lasciava l'id in
  `parent.bindInstance`. Le letture saltano gli id senza record, quindi nessun valore sbagliato, ma: `getProp` di una
  prop del child dava il warning generico di prop inesistente; un secondo `bindStore(child)` rispondeva "store is binded
  more than once"; in un array con uno store vivo e uno distrutto erano legati entrambi. `bindStore` avvisa per ogni
  altro legame impossibile (ciclo, doppione, conflitto di nomi).
- **Trovato** (2026-12-20) rileggendo a freddo `store/doc/ARCHITETTURA.md` (§8, I11). Presente da prima delle voci 84–92.
- **Test**: `test/node/mob-core/store/bind-store.test.js` (voce 97), 2 test, rossi sul codice precedente.
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). Se uno degli store non ha più il record il bind è
  rifiutato con il warning "store is destroyed", prima degli altri controlli. Come gli altri rifiuti vale per tutta la
  chiamata: nell'array non viene legato nemmeno lo store vivo. Doc: `store/readme.md` §BindStore,
  `docs/data/mob-core/store.json`, ARCHITETTURA §8, O18.

### 98. Istanza di classe dichiarata in forma breve: diventa un gruppo senza warning — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-utils.js`, `getDataRecursive`; `store-warining.js`.
- **Cosa**: `mobStore({ p: new Foo() })` legge l'istanza come un gruppo: nello store resta un oggetto semplice con le
  sole proprietà enumerabili, senza prototipo, metodi e campi privati. Nessun warning. Dichiarazione e scelta tra
  `setProp` e `setObj` riconoscono un oggetto dal `toString` (`storeType.isObject`), vero anche per le istanze; la voce
  89 ha introdotto `isPlainObject` solo per proxi, `clone` e confronto. Gli altri modi di arrivarci avvisavano già:
  `__value` con un'istanza senza `'any'` (voce 50), `set` di un'istanza su una prop senza `'any'`.
- **Trovato** (2026-12-20) rileggendo a freddo `store/doc/ARCHITETTURA.md` (§3 e §4.2 dicevano "oggetto semplice").
  Presente da prima delle voci 84–92.
- **Test**: `test/node/mob-core/store/declaration.test.js` (voce 98), 2 test: uno rosso sul codice precedente, uno di
  non regressione (nessun warning per gli altri valori).
- **Esito** (2026-12-20): **corretto con un warning** (decisione dell'utente). Il dato resta gestito come prima: la
  forma breve con un oggetto è sempre un gruppo. La dichiarazione ora avvisa e indica
  `{ __value: instance, __type: 'any' }`. Scartato: conservare l'istanza come prop `any`, cambierebbe il significato
  della forma breve. Doc: `store/readme.md` §any, `docs/data/mob-core/store.json`, ARCHITETTURA §3, §4.2, O19.

### 99. `computed` con target congelato: la funzione gira a vuoto a ogni ricalcolo dello store — **corretto**

- **Dove**: `src/js/mob/mob-core/store/store-set.js`, `fireComputed`.
- **Cosa**: non un errore di valore, lavoro inutile. Dalla voce 85 `fireComputed` aggiunge sempre ai computed da
  eseguire quelli segnati in `computedSkippedByFreeze` e controlla il freeze solo alla scrittura. Finché il target
  restava congelato la funzione girava a ogni ricalcolo dello store, anche per il cambio di una prop non collegata, e il
  risultato era scartato. Con `double = n * 2` congelato, un cambio di `n` e cinque di un'altra prop: 6 esecuzioni
  durante il freeze, 7 in totale. Una funzione di computed può essere costosa (filtro di una lista di `repeat`).
- **Trovato** (2026-12-20) rileggendo a freddo la correzione della voce 85.
- **Test**: `test/node/mob-core/store/frozen-prop.test.js` (voce 99), 2 test, rossi sul codice precedente: il primo
  conta le esecuzioni, il secondo fissa il cambio di tempi (watcher che scongela un target nello stesso giro).
- **Esito** (2026-12-20): **corretto** (decisione dell'utente). I computed con il target congelato sono esclusi prima del
  calcolo e restano segnati; il controllo alla scrittura resta per il target congelato dal watcher di un altro target
  nello stesso giro. Nell'esempio: 0 esecuzioni durante il freeze, 1 dopo `unFreezeProp`, stesso valore finale.
  Conseguenza: un target scongelato da un watcher durante la scrittura dello stesso giro arriva al loop successivo,
  prima era scritto subito. Doc: `store/readme.md` §freezeProp, `docs/data/mob-core/store.json`, ARCHITETTURA §6.2,
  §6.4, O20.

## MobCore — utility

### 5. `LinkedList`: i nodi rimossi restano validi

- **Dove**: `src/js/mob/mob-core/data-set/linked-list/index.js`, `removeNode`, `removeFirst`, `removeLast`, `clear`.
- **Cosa**: i nodi rimossi non vengono tolti dal `WeakSet` `#nodes`, quindi passano il controllo di appartenenza
  dei metodi che ricevono un nodo.
- **Effetto**: `removeNode(nodoGiàRimosso)` decrementa `size` di nuovo; `insertAfter/insertBefore(nodoGiàRimosso,
data)` crea un nodo non collegato alla lista e incrementa `size`. Probabilmente anche `move`/`swap` con un nodo
  rimosso corrompono i collegamenti.
- **Test**: `test/node/mob-core/utils/linked-list.test.js` (all'inizio i `todo` "removeNode su un nodo già rimosso",
  "insertAfter su un nodo già rimosso").
- **Esito** (2026-12-09): **corretto**. `removeNode`, `removeFirst`, `removeLast`, `clear` tolgono il nodo da
  `#nodes`; i metodi che ricevono un nodo rimosso lo ignorano. Test di regressione: "un nodo rimosso (…) non
  appartiene più alla lista" (fallisce sul codice precedente).

## MobMotion — calcolo puro

### 6. Stagger: `from` numerico e `random` non scalano `each` sugli fps

- **Dove**: `src/js/mob/mob-motion/animation/utils/stagger/get-default-stagger.js`, `getStaggerIndex` (ramo
  `checkType(Number, from)`: `(index - half) * each`) e `getRandomChoice` (`i * each`).
- **Cosa**: `start`, `end`, `center`, `edges` e la griglia radial usano `getEachByFps(each)` (`each * instantFps / 60`);
  `from` numerico e `from: 'random'` usano `each` così com'è.
- **Effetto**: a 120Hz (Mac ProMotion) uno stagger con `from: 2` o `'random'` dura la metà in tempo reale rispetto a
  60Hz, mentre gli altri `from` restano invariati. La doc (`stagger.json`: "This count varies based on the frame rate
  identified at the start") non prevede eccezioni.
- **Test**: `test/node/mob-motion/pure/stagger.test.js` → all'inizio i `todo`
  "from numerico a 120fps: …", "from "random" a 120fps: …".
- **Nota**: `from: 0` non arriva mai al ramo numerico (`validateStaggerFrom(0)` → falsy → `'start'`): stesso risultato,
  nessun problema.
- **Analisi** (2026-12-09): `each` è usato come numero di frame solo in `get-default-stagger.js` (i due punti sopra) e
  in `set-stagger.js` (radial, già scalato). Tutti i chiamanti di `setStagger` (time tween, spring, lerp, sync timeline
  → sequencer) attendono `MobCore.useFps()` prima del calcolo, quindi `instantFps` è quello misurato. Il codice
  originale (`a50f91623`, 2023) era già così: dimenticanza, non scelta. `createStaggers` usa i frame solo per
  raggrupparli e ordinarli: un fattore uniforme non cambia il risultato, nessun impatto su `start`/`end`. Nell'app:
  `from: 'random'` in `animated-pattern/n0` (tween: su Mac a 120Hz lo stagger durava metà, ora uguale a 60Hz) e in
  `scroller/n0` (`createStaggers`: invariato). Nessun `from` numerico nell'app.
- **Esito** (2026-12-09): **corretto**. Ramo numerico con `eachByFps`; `getRandomChoice` riceve `eachByFps` ed è
  calcolato solo con `from: 'random'` (prima girava per ogni item con qualunque `from`, O(n²) inutile). Test in
  `stagger.test.js`: "ogni from (…) scala each sugli fps allo stesso modo" (60/120/30fps per tutti i `from`, griglia,
  radial), "from numerico a 120fps", "from "random" a 120fps" (3 rossi sul codice precedente). Doc invariata: descriveva
  già il comportamento corretto.
- **Verifica live** (2026-12-09, utente): `#animatedPatternN0` (variante random) su Mac 120Hz: ok, ritardo uguale a 60Hz.
- **Non verificato**: `mob-scroller.js` (~1923) chiama `inzializeStagger` dello scroller tween senza attendere
  `useFps()`: se la misura non è ancora finita lo stagger usa `instantFps` 60 (vale per tutti i `from`, non solo per
  questa voce).
- **Scroller tween, analisi** (2026-12-09). **Aperto**: da rianalizzare a lavoro finito, per ora resta così (decisione
  dell'utente).
    - **Portata**: lo stagger è calcolato una volta sola in `init()`. `loadFps` parte da solo al primo avvio del loop
      e dura ~0,6s (10 frame di warm-up + almeno 400ms). Il problema riguarda solo uno scroller con stagger
      inizializzato in quella finestra, quindi la pagina caricata direttamente, su schermi > 60Hz: lo stagger resta
      stretto (a 120Hz la metà) per tutta la vita dell'istanza. Con la navigazione nell'app la misura è già finita.
      Non è un errore visibile.
    - **Scartato: bloccare gli eventi fino alla fine della misura.** Le istanze con stagger sono riconoscibili
      (`stagger.each > 0`), ma lo scroller segue la posizione, non il tempo. Bloccare lascerebbe gli elementi in uno
      stato che non corrisponde allo scroll, con un salto allo sblocco, più visibile del difetto. In più si dovrebbe
      coordinare smooth/horizontal scroller, i figli e il parallax: un nuovo stato e un'attesa nel punto più delicato
      della libreria.
    - **Alternativa 1**: lasciare com'è e documentarlo in `stagger.json` (con lo scroller lo stagger usa gli fps
      disponibili all'`init()`).
    - **Alternativa 2 (proposta)**: ricalcolo dopo la misura, senza bloccare.
        - In `init()` lo stagger si calcola subito, come oggi. Se la misura non è finita, alla risoluzione di
          `MobCore.useFps()` si ricalcola, solo se `instantFps` è cambiato e l'istanza non è stata distrutta (o il
          `MobScrollerTween` sostituito).
        - Lo scroll resta attivo per tutto il tempo: dopo il ricalcolo cambia solo l'ampiezza dei ritardi, non lo stato
          degli elementi. I frame già messi in coda con `useFrameIndex` restano quelli vecchi (al più un passaggio).
        - **Attenzione**: `MobScrollerTween.inzializeStagger` sostituisce `#callback`/`#callbackCache`/
          `#callbackOnStop` con gli array restituiti da `setStagger`. Con la griglia l'ordine cambia
          (`getItemsByRow`, `getRadialArray`), e `setStagger` modifica gli elementi sul posto (`index`, `frame`).
          Ricalcolare sugli array già riordinati darebbe un risultato sbagliato. Bisogna conservare gli array originali
          (ordine di `subscribe`) e ripartire da quelli, oppure rendere `setStagger` puro (copie degli elementi).
          Verificare anche `subscribe`/`unsubscribe` fatti dopo l'`init()`.
        - Serve sapere se la misura è finita: `loadFps` ha `isFpsReady` privato. Oppure confrontare `instantFps` prima
          e dopo `await useFps()` (nessuna nuova API).
        - Stesso schema per il sequencer, se chiamato da uno scroller (`MobMasterSequencer.inzializeStagger`). La sync
          timeline invece attende già `useFps()`.
        - **Test** (clock finto): scroller tween con stagger, `init()` prima della fine della misura a 120Hz.
          Distanze tra gli elementi a 60fps prima e scalate dopo; griglia `row`/`col` e radial con lo stesso ordine
          prima e dopo il ricalcolo; istanza distrutta prima della fine della misura (nessun ricalcolo); `init()` a
          misura finita (un solo calcolo).

### 7. `setDefault` riparte dai default di fabbrica a ogni chiamata

- **Dove**: `src/js/mob/mob-motion/setup.js`, `handleSetUp.set`: `setupValidation(mergeDeep(getData(), obj))`.
- **Cosa**: `getData()` ricostruisce i default di fabbrica (tranne `deferredNextTick`, `throttle`, `usePassive`, letti
  dallo store di MobCore). Ogni `setDefault` scarta le modifiche delle chiamate precedenti.
- **Effetto nell'app**: `src/js/main.js` chiama `setDefault({ deferredNextTick, throttle: 100, defaultMq: { type:
'min', value: 'tablet' } })`; subito dopo `usePageScroll()` → `MobPageScroller` (solo da tablet in su) chiama
  `setDefault({ usePassive: false })`, che riporta `defaultMq` a `desktop`/`min`. `defaultMq` è il breakpoint di
  default di scrollTrigger/parallax senza `breakpoint` esplicito (`tween-validation.js` ~975).
- **Test**: `test/node/mob-motion/pure/defaults.test.js` → all'inizio il `todo` "una seconda chiamata a setDefault conserva le modifiche
  della prima".
- **Doc**: `defaults.json` dice "This object must be modified before initializing any modules", non che più chiamate si
  annullano.

- **Analisi** (2026-12-09):
    - Così dal commit `bd0e51d74` (2023-09, "sync default with mobCore"): `getData()` serve a rileggere
      `deferredNextTick`/`throttle`/`usePassive` dallo store di MobCore; il reset degli altri gruppi è un effetto
      collaterale. Nessun commento o doc lo descrive come voluto.
    - Chiamanti: solo `src/js/main.js` (in `useLoad`) e `MobPageScroller` (`setDefault({ usePassive: false })`).
    - Ordine in `main.js`: `setDefault({ …, defaultMq: tablet })` → `initApp()` (async, non attesa) → `usePageScroll()`
      sincrono. Da tablet in su `InitMobPageScroll` parte subito, **prima che qualunque componente sia montato**: con
      caricamento ≥ 768px `defaultMq: tablet` non è mai stato applicato a nessuna istanza. Sotto 768px resta `tablet`
      finché un resize ≥ 768px + cambio rotta non inizializza il page-scroll (comportamento che dipende dalla storia
      della sessione). `throttle: 100` e `deferredNextTick` sopravvivono (letti dallo store).
    - `defaultMq` è il breakpoint di scrollTrigger, parallax, smoothScroller, horizontalScroller senza `breakpoint`.
      I figli di smooth/horizontal scroller ereditano quello del padre (`setBreakPoint`). Istanze dell'app che usano
      davvero il default: solo `pages/scroller/n0` e `pages/scroller/n1` (scrollTrigger). Le altre hanno
      `breakpoint` esplicito o sono figli (`mobbu2025` parallax, titoli di `horizontal-scroller`, `about/tablet`).
    - **Effetto della correzione nell'app**: `scroller/n0` e `scroller/n1` diventano attivi tra 768 e 991px (oggi
      attivi solo da 992px, salvo caricamento da mobile). Nessun altro cambiamento.
    - Valori non validi: oggi tornano al default di fabbrica (`checkSetUpType`, `checkSetUpMq`); con la correzione
      andrebbe deciso se tornare al valore corrente.
- **Esito** (2026-12-09, decisioni dell'utente): **corretto**. `handleSetUp.set` parte dai valori correnti (le tre prop
  di MobCore rilette dallo store, che si può modificare anche direttamente); `setupValidation(obj, fallback)`: un valore
  non valido lascia il valore corrente (`fallback`), poi il default della libreria (`checkSetUpType`, `checkSetUpMq`,
  `checkSetUpEase` con default opzionale). Accettato l'effetto sull'app: `scroller/n0` e `scroller/n1` attivi da
  768px. Test in `defaults.test.js` (somma delle chiamate, caso `main.js` + `MobPageScroller`, valori non validi, mq,
  preset spring che restano, store di MobCore modificato direttamente): 5 rossi sul codice precedente. Doc:
  `defaults.json` (le chiamate si sommano, i valori non validi sono ignorati).
- **Verifica live** (2026-12-09, utente): ok. Tra 768 e 991px `#scrollerN0` e `#scrollerN1` animano, da 992px nessun
  cambiamento, console senza warning nuovi.

## MobCore / MobMotion — clock

### 8. Primo avvio del loop: lag fittizio, a 120Hz il tempo corre al doppio — **corretto**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-frame.js`, stato iniziale (`lastTime = 0`, `isStopped = false`,
  `fps = 60`) e compensazione del lag in `render` (`timeLost > 100`).
- **Cosa**: `rawTime` parte da `performance.now()` all'import, `lastTime` da 0. Al primo frame del loop
  `time - lastTime` vale tutto il tempo dal caricamento della pagina al primo `useFrame` (> 100ms): scatta la
  compensazione, che a ogni frame porta `time` a `lastTime + round(1000 / fps)`. Con `fps` ancora a 60 (aggiornato
  solo dopo 1s di loop, o a un riavvio dopo uno stop) il passo è 17ms. A 60Hz è un offset fisso (invisibile); a 120Hz i
  frame durano 8,3ms ma `time` avanza di 17ms: il tempo del loop corre al **doppio** finché non raggiunge quello reale
  (la distanza si chiude di ~8,7ms a frame).
- **Effetto**: su schermi a 120Hz (Mac ProMotion) le animazioni a tempo dei primi istanti dopo il caricamento (loader,
  prime animazioni di pagina) durano la metà, per un tempo circa pari a quello trascorso dall'import di MobCore al primo
  `useFrame`. Nel clock finto: 1000ms dall'import → tween da 1000ms completato in 517ms; tempo del loop 985ms in 492ms
  reali. I riavvii successivi del loop (`isStopped = true`) non hanno il problema.
- **Test**: `test/node/mob-core/raf/first-run-120hz.test.js` (`todo`); `first-run-60hz.test.js` è il controllo
  (verde). I test delle animazioni chiamano `setupClock` (`test/node/mob-motion/clock/helpers.js`), che fa girare il
  loop oltre la finestra prima di misurare.
- **Storia**: compensazione introdotta in `b545f7dd9` (2023-11, "add more precise check to intercept time
  difference"). Il commento in `render` dice "L'offset rimane fisso fino al reset del loop": vero solo se il passo
  coincide con la durata reale del frame.

- **Analisi estesa (2026-12-09)**: il primo avvio è solo il caso più visibile. La compensazione non tiene un offset
  fisso, come dice il suo commento: `time` è ricalcolato a ogni frame da `rawTime - startTime` e, finché lo scarto
  accumulato supera 100ms, viene forzato a `lastTime + round(1000 / fps)`. Il tempo del loop quindi avanza di
  `round(1000/fps)` per frame invece che del tempo reale, per tutta la sessione del loop. Misure nel clock finto
  (`lag-scenarios`, 20s dopo l'evento):
    - primo avvio a 120Hz: x2 per ~0,5s, poi x0,96 permanente; a 60Hz x1,02 permanente;
    - un frame da 300ms a loop avviato: x0,96 (120Hz) / x1,02 (60Hz) permanente; a 60Hz lo scarto si chiude di 0,33ms
      a frame e, quando scende sotto 100ms, il tempo salta in avanti in un frame (fino a ~100ms);
    - tab nascosta: se `visibilitychange` (visible) arriva prima del primo rAF, stesso effetto del lag; se arriva dopo,
      passa da `isStopped` (tempo corretto), ma a 60Hz con un salto di 117ms sul frame di ripresa.
      Nel browser: `rawTime` parte all'import di MobCore e `loadFps` usa una catena rAF propria, quindi basta che tra
      import e prima `useFrame` passino >~117ms di boot perché la prima sessione del loop sia compensata. Su schermi
      ProMotion che scendono di frequenza, `fps` (misurato su un tempo già falsato) non corrisponde ai frame reali.
- **Comportamento voluto (proposta)**: tempo del loop = somma dei delta reali; un delta oltre 100ms conta come un solo
  frame nominale (offset assorbito una volta, poi tempo reale); `isStopped` (ripartenza o tab tornata visibile) conta
  0; primo frame trattato come una ripartenza (`isStopped = true` iniziale). Prototipo misurato: x1,00 in tutti gli
  scenari a 60 e 120Hz, blocco = al più 2 frame nominali, nessun salto o deriva successivi; `first-run-120hz` verde;
  da allargare di un frame due tolleranze che il 2% di accelerazione a 60Hz nascondeva (pause/resume del time tween,
  `repeat 3` della sync timeline).

- **Esito (2026-12-09)**: **corretto**, scelta dell'utente: **nessun recupero** del tempo perso. Contesto dall'utente:
  la compensazione serviva soprattutto per il cambio di workspace del Mac (nessun `visibilitychange`, fuori dal
  controllo del browser) e voleva recuperare il tempo in modo "soft"; misurato che il recupero non avveniva (30s di
  pausa: a 60Hz ~25 minuti a x1,02 e poi un salto, a 120Hz mai, x0,96). `handle-frame.js`: `loopTime` somma i delta
  reali; delta > `lagThreshold` (100ms) → un frame nominale; `isStopped` → 0; `isStopped = true` iniziale (primo frame
  come una ripartenza); rimossi `startTime`, `lastTime`, `timeLost`. Test: `first-run-120hz` da `todo` a regressione;
  nuovo `test/node/mob-core/raf/lag.shared.js` (+ `lag-{60,120}hz.test.js`: frame bloccato 300ms, workspace 30s, tab
  nascosta con i due ordini di eventi, tween attraverso un lag), 10 rossi sul codice precedente. Allargate di un frame
  le tolleranze di pause/resume del time tween e di `repeat 3` della sync timeline (il 2% di accelerazione a 60Hz le
  nascondeva).
- **Verifica live** (2026-12-09, utente): ok su Mac 120Hz. Animazioni subito dopo il caricamento, cambio di workspace e
  di tab durante un'animazione lunga.

### 100. Un errore in una funzione del loop ferma tutte le animazioni della pagina — **corretto**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-frame.js` (`render`, `nextTickFn`), `handle-next-tick.js`,
  `handle-frame-index.js`, `handle-cache.js` (`fire`).
- **Cosa**: se una funzione di `useFrame`, `useFrameIndex`, `useCache`, `useNextTick` o `useNextFrame` lanciava, il resto
  del giro non girava e `isFrameRuning` restava `true`: `initFrame` usciva subito a ogni chiamata successiva. Nessun
  frame veniva più chiesto fino al ricaricamento della pagina, con entrambi i valori di `deferredNextTick`.
- **Esempio**: un `throw` nel `subscribe` di un tween; una spring avviata insieme resta a 0, in console un solo errore.
  Verificato anche in Chrome.
- **Trovato** (2026-12-22) scrivendo `raf-utils/doc/ARCHITETTURA.md` (§14 O1). Stesso schema della voce 93.
- **Scartata**: ripresa al rAF successivo. Una funzione che lancia a ogni frame dimezza la frequenza di tutte le
  animazioni (spring a metà corsa in 633ms invece di 333 con un tween che lancia, 1333 con cinque; clock finto).
- **Test**: `test/node/mob-core/raf/callback-error.test.js` (8, rossi sul codice precedente).
- **Esito** (2026-12-22): **corretto** (decisione dell'utente). `try/finally` come nella voce 93: l'errore non è
  intercettato, la coda toglie chi ha lanciato e conserva le funzioni rimaste, il giro riprende con `useNextLoop` dal
  punto in cui si era fermato (`runFrame`, `currentStep`), con gli stessi `currentFrame`, `time` e `fps`. Limiti
  accettati: le funzioni rimaste girano fuori dal rAF; con molti errori per frame il loop rallenta (Chrome: nessun
  effetto con 5 tween che lanciano, spring a metà corsa in 1190ms invece di 298 con 20). Doc: ARCHITETTURA di raf-utils
  §4.4, I11, O1.

### 101. `useCache`: un subscriber che si ferma dal proprio callback rende negativo il contatore — **corretto**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-cache.js`, `fire`.
- **Cosa**: `fire` toglieva la entry dopo aver chiamato la funzione. Con `clean`, `remove` o `unsubscribe` sullo stesso id
  dentro la funzione la entry era scalata due volte: `cacheCoutner` a -1 fino al ricaricamento, un altro -1 a ogni
  ripetizione. Con il contatore negativo `nextTickFn` ferma il loop prima delle ultime consegne.
- **Esempio**: `tween.stop()` nel proprio `subscribeCache`, tre volte; poi una sync timeline non collegata con un
  sequencer con stagger: l'ultimo elemento si ferma a 93,4 invece di 100, finché qualcos'altro non riaccende il loop.
- **Trovato** (2026-12-22) scrivendo `raf-utils/doc/ARCHITETTURA.md` (§14 O2).
- **Test**: `raf-utils.test.js` ("clean/remove/unsubscribe dal proprio callback…", 3) e `loop-stop.shared.js` ("stop()
  dentro il proprio subscribeCache…", a 60 e 120Hz), rossi sul codice precedente.
- **Esito** (2026-12-22): **corretto** (decisione dell'utente) insieme alla voce 100, che richiede la stessa modifica:
  la entry esce **prima** della chiamata. Doc: ARCHITETTURA di raf-utils §6, I8, O2.

### 102. Spring e lerp alla velocità sbagliata quando gli fps non sono quelli reali — **corretto**

- **Dove**: `mob-motion/animation/spring/get-values-on-draw.js`, `lerp/get-values-on-draw.js` (passo `1 / fps`);
  `mob-core/events/raf-utils/handle-frame.js` (`fps`).
- **Cosa**: `fps` è la media dell'ultimo secondo e a ogni ripartenza del loop torna a `instantFps` (60 finché non è
  misurato). Quando non corrisponde ai frame reali, spring e lerp corrono o rallentano in proporzione.
- **Esempio** (spring di default, tempo per arrivare a metà corsa; a regime 333ms a 60Hz, 308 a 120):
    - avvio subito dopo l'import a 120Hz: 167ms;
    - fps misurati a 120Hz, schermo a 60: 617ms; rAF a 30 al secondo: 667ms;
    - per un secondo dopo un calo a 30fps, tornati a 60: 183ms. In Chrome 184–200ms invece di 315.
- **Trovato** (2026-12-22) scrivendo `raf-utils/doc/ARCHITETTURA.md` (§14 O6); il caso dopo un calo durante l'analisi.
- **Test**: `raf/frame-delta.test.js` (3), `pure/spring-lerp-step.test.js` (8), `clock/spring-lerp-before-fps.test.js` (1),
  `clock/spring-lerp-frame-duration.test.js` (5). Rossi sul codice precedente quelli sugli scenari.
- **Esito** (2026-12-22): **corretto** (decisione dell'utente). La misura degli fps richiede tempo e non si può
  accelerare, ma a spring e lerp serve la durata del frame, che il loop conosce già: è passata a tutte le funzioni
  come `delta`. La spring divide i frame lunghi in passi da circa 16ms; il lerp usa la formula esponenziale, identica a
  prima a 60Hz.
- **Cambia**: con frame persi spring e lerp restano a tempo invece di rallentare, come il time tween; a 120Hz il lerp è
  poco più veloce, allineato ai 60Hz (default: fine a 2492ms invece di 2533). Lo stagger resta su `instantFps`. Doc:
  ARCHITETTURA di raf-utils §7.1, O6.

### 103. Segnali di calo alzati senza un calo — **corretto**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-frame.js` (`updateRealFps`, `maxFps`); effetti di
  `MobCore.shouldMakeSomething()` e `mustMakeSomething()` su scroller (valori arrotondati, `will-change`), smooth
  scroller (`will-change`) e `about.js` (movimento fermo).
- **Cosa**: i segnali si alzavano, ogni volta per 4 secondi, anche con la pagina fluida:
    - dopo un'interruzione: cambio di workspace, ritorno alla tab con `visibilitychange` prima del frame, blocco. La
      durata entrava nella media come 100ms;
    - per un solo frame lungo (70ms a 60Hz, 50 a 120);
    - per sempre dopo un passaggio da 120 a 60Hz: `maxFps` sale soltanto (poi lasciato così, vedi la revisione).
- **Trovato** (2026-12-22) scrivendo `raf-utils/doc/ARCHITETTURA.md` (§14 O3, O4, O5).
- **Contesto dall'utente**: il recupero del tempo (voce 8) non riguarda solo la tab ma ogni disallineamento, per esempio
  il cambio di workspace del sistema operativo. Per questo la correzione usa la soglia `lagThreshold` e non l'evento di
  visibilità.
- **Test**: `slowdown-signals.shared.js` (11, a 60 e 120Hz); rossi sul codice precedente quelli dei falsi allarmi, verdi
  prima e dopo quelli dei cali veri. `display-change.test.js` (1) fissa il limite voluto della revisione.
- **Esito** (2026-12-22): **corretto** (decisione dell'utente). Un frame oltre 100ms non entra nella misura; il più lungo
  dei 10 frame conta quanto il secondo. Un calo vero si vede al massimo due frame più tardi. Limite accettato: nessun
  segnale sotto i 10fps fissi. Doc: ARCHITETTURA di raf-utils §8.3, O3, O4.
- **Revisione** (2026-12-22, decisione dell'utente: il calo ha la precedenza sul cambio di monitor). La prima versione
  faceva anche scendere `maxFps` dopo un secondo di frame regolari. **Tolta**: a 120Hz un carico che fa perdere un frame
  su due dà 60fps regolari, uguali a uno schermo a 60Hz, e i segnali si spegnevano dopo 4 secondi con il calo ancora in
  corso. Test: "calo regolare lungo, un frame perso su due", rosso a 120Hz con la prima versione. Limiti voluti: dopo un
  passaggio da 120 a 60Hz i segnali restano alzati fino al ricaricamento (O5); `instantFps` si misura solo al
  caricamento, quindi lo stagger tiene i ritardi della frequenza iniziale (O13).

### 104. `useCache`: dopo una pausa un valore può finire su un frame già passato, loop acceso per sempre — **corretto**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-cache.js`, `unFreeze` e `update`.
- **Cosa**: valore mai consegnato, `cacheCoutner` mai a 0, un rAF dopo l'altro senza fine:
    - `resume()` di un tween (o di una sync timeline con un sequencer in stagger) chiamato dal `subscribeCache` di un
      altro tween, se quello in pausa è registrato prima: `fire` lo ha già superato per il frame corrente e
      `unFreeze` non confrontava il segnalibro `firedFrame`, `update` sì. L'animazione arriva comunque alla fine, a
      occhio non si vede nulla;
    - `useCache.update` su un subscriber in pausa, con il loop fermato e ripartito durante la pausa. Con il loop rimasto
      acceso il valore arrivava in ritardo di tutti i frame già passati in pausa. MobMotion non lo fa.
- **Trovato** (2026-12-22) scrivendo `raf-utils/doc/ARCHITETTURA.md` (§14 O7).
- **Test**: `future-frame-key.test.js` (4) e `stagger-resume-from-cache.test.js` (7: time tween, spring, lerp, sync
  timeline).
- **Esito** (2026-12-22): **corretto** (decisione dell'utente). Se il frame corrente è già eseguito `unFreeze` sposta
  tutte le voci di un frame in più, così le distanze dello stagger restano uguali; `update` in pausa conta dal frame del
  `freeze`. Completa la voce 22. Doc: ARCHITETTURA di raf-utils §6.1, O7.

### 105. `useFrameIndex` e `useCache.update` con una distanza decimale o `NaN`: mai eseguiti, loop acceso — **corretto**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-frame-index.js` (`add`), `handle-cache.js` (`update`).
- **Cosa**: le code cercano la chiave esatta. Con `1.5`, `NaN` o `Infinity` la funzione non girava mai, senza warning, e
  il loop restava acceso per sempre. Nessun caso nella libreria (lo stagger arrotonda): riguarda chi passa un valore
  calcolato, per esempio da una durata.
- **Trovato** (2026-12-22) scrivendo `raf-utils/doc/ARCHITETTURA.md` (§14 O8).
- **Test**: `future-frame-key.test.js` (7).
- **Esito** (2026-12-22): **corretto** (decisione dell'utente). `sanitizeFrame` (`frame-state.js`), usata dalle due code:
  decimali arrotondati; `NaN` e `Infinity` valgono 0 con un `console.warn`, così la funzione gira comunque. Doc:
  ARCHITETTURA di raf-utils §5.1, O8.

### 106. `useCache.update` su un frame già occupato tiene il primo valore: `subscribeCache` fermo sul valore sbagliato — **corretto**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-cache.js`, `update`.
- **Cosa**: con due `draw` nello stesso frame su un sequencer o uno scroller tween con stagger, `draw({ partial: 3 })` e
  `draw({ partial: 10 })`, `subscribe` esegue entrambe le chiamate e finisce a 100; `subscribeCache` scartava la seconda
  e restava a 30. Il primo valore era tenuto per non falsare `cacheCoutner`. Time tween, spring, lerp e sync timeline
  arrivavano comunque al valore giusto.
- **Trovato** (2026-12-22) scrivendo `raf-utils/doc/ARCHITETTURA.md` (§14 O12); suggerimento dell'utente di usare il
  valore nuovo.
- **Test**: `stagger-double-draw.test.js` (4); `raf-utils.test.js` → "update consegna il valore al frame indicato"
  fissava la regola precedente, aggiornato.
- **Esito** (2026-12-22): **corretto** (decisione dell'utente). Vince l'ultimo valore; l'entry resta una sola, quindi il
  contatore non aumenta e il loop si ferma come prima. Doc: ARCHITETTURA di raf-utils §6, O12.

### 9. Time tween e sync timeline: due chiamate nello stesso tick, la seconda Promise non si risolve mai — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/tween/mob-time-tween.js`, `#startRaf` (`if (this.#fpsInLoading)
return;`) e `#firstRun`.
- **Cosa**: `#startRaf` attende `#inzializeStagger()` quando `#firstRun` è vero, con `#fpsInLoading = true`. Senza
  stagger `#firstRun` non torna mai `false` (lo fa solo `#inzializeStagger` quando inizializza uno stagger): la finestra
  si riapre a **ogni** `goTo`. Una seconda chiamata (`goTo`, `goFrom`, `goFromTo`, `set`) nello stesso tick fa `stop()`
  (rifiuta la prima Promise), crea una nuova Promise e chiama `#startRaf`, che esce subito senza salvare
  `resolve`/`reject`.
- **Effetto**: l'animazione va alla seconda destinazione (i valori sono già uniti), ma la sua Promise resta pendente:
  `await tween.goTo(...)` o una catena `.then` non proseguono mai. Caso tipico: `tween.set({...}); tween.goTo({...})`
  nello stesso handler. Spring e lerp non hanno il problema (non fanno `stop()` in `goTo`).
- **Test**: `test/node/mob-motion/clock/time-tween.shared.js` → "due goTo nello stesso tick: la seconda Promise si
  risolve" (`todo`, 60 e 120Hz).
- **Stesso schema nella sync timeline**: `src/js/mob/mob-motion/animation/sync-timeline/mob-sync-timeline.js`, `play`
  (e `playFrom`, `playReverse`, …): `if (this.#fpsIsInLoading) return;` dentro la nuova Promise, prima di salvare
  `resolve`/`reject`. `#fpsIsInLoading` resta vero finché `MobCore.useFps()` non ha misurato e il primo frame non è
  partito. Due `play()` in quella finestra: `stop()` rifiuta la prima, la seconda resta pendente, la timeline gira e
  arriva alla fine. Test: `test/node/mob-motion/clock/sync-timeline.shared.js` → "due play nello stesso tick"
  (`todo`).

- **Esito (2026-12-09)**: **corretto**, con una regola sulle Promise uguale per time tween, spring e lerp:
  **una Promise per corsa**. Decisione dell'utente, che sostituisce quella iniziale ("restart pulito, vince l'ultima
  Promise").
    - **Regola**: la prima chiamata (`goTo`, `goFrom`, `goFromTo`, `set`) apre la corsa e ne restituisce la Promise.
      Le chiamate fatte mentre la corsa è in atto non creano Promise nuove: restituiscono la stessa, che si risolve quando
      il tween si ferma da sé. La rifiutano solo `stop()` esplicito, `destroy()` e `setImmediate()`. Con
      `immediate: true` in corsa si arriva subito alla destinazione e la Promise si risolve.
    - **Motivo (utente)**: in un uso dinamico, per esempio un trail che segue il mouse, i valori cambiano a ogni frame e
      l'utente aspetta la chiamata che ha avviato il movimento, non le successive.
    - **Time tween, comportamento visivo**: invariato. Una chiamata in corsa riparte dal valore corrente verso la nuova
      destinazione, con la durata piena e le opzioni della nuova chiamata.
    - **Time tween, codice**: lo stop interno di `goTo`/`goFrom`/`goFromTo`/`set` è separato dalla Promise
      (`#interrupt`). Un `#runId` ferma la catena di frame e l'`onComplete` della corsa superata, così non ci sono
      due catene di `draw`. `#doAction` ora è sincrona.
    - **Spring/lerp, codice**: la chiamata in corsa restituiva una Promise già risolta (reject ingoiato). Ora restituisce
      `#currentPromise`.
    - **Async timeline**: il timore iniziale non si è verificato. L'async timeline chiama `goTo` per ogni passo solo
      dopo che il passo precedente si è risolto, oppure dopo `stop`/`clearCurretPromise`, che chiudono la corsa. I suoi
      22 test passano senza modifiche.
    - **Sync timeline**: resta "vince l'ultima chiamata". Un secondo `play*` rifiuta la Promise precedente e riparte.
      Corretto il limite rimasto: un `#startId` annulla l'avvio superato che sta ancora aspettando gli fps. Ora con
      `play()` e `playFrom(500)` nello stesso tick parte davvero l'animazione dell'ultima chiamata. `stop()` nello
      stesso tick di `play()` impedisce l'avvio.
    - **Test**:
        - time tween: interruzione (stessa Promise, durata piena dal riavvio), due `goTo` nello stesso tick, 30 `goTo`
          in corsa, `goFrom` + `set` in corsa, `immediate` in corsa;
        - spring/lerp: chiamate in corsa risolte all'arrivo, `stop` che rifiuta anche le chiamate in corsa,
          `immediate` in corsa;
        - sync timeline: `play` + `playFrom` e `play` + `stop` nello stesso tick (rossi sul codice precedente).
    - **Pausa**: spring e lerp rifiutano la **nuova** chiamata fatta in pausa (la Promise della corsa resta viva). Il
      time tween invece toglie la pausa e riparte, con la stessa Promise. Differenza già presente, lasciata com'è.
    - **Verifica finale (stesso giorno)**: trovati e corretti due casi nello stesso tick, già presenti prima. Con
      `goTo()` + `stop()` la Promise era rifiutata ma il time tween partiva comunque; con `goTo()` +
      `goTo(…, { immediate: true })` il time tween partiva e finiva su un valore sbagliato (140 invece di 70). Causa:
      l'avvio in attesa degli fps proseguiva anche a corsa chiusa. Ora `#startRaf` (tween, spring, lerp) non parte se
      nel frattempo la Promise è stata chiusa. Test di regressione aggiunti.
    - **Revisione contro `dev` (stesso giorno)**: spring e lerp, `goTo()` + `stop()` + `goTo()` nello stesso tick al
      primo avvio: la seconda Promise restava pendente (animazione regolare). Causa: in `#startRaf` il controllo
      `#fpsInLoading` veniva prima del salvataggio di `resolve`/`reject` (nel time tween era già invertito). Corretto
      in `mob-spring.js` e `mob-lerp.js`; test in `spring-lerp.shared.js` (rosso sul codice precedente).
    - **Impatto nell'app**: unico `await` su un time tween che può essere interrotto è `route-loader.js`
      (`afterRouteChange` attende il fade-out, `beforeRouteChange` della navigazione successiva chiama `set`). Prima e
      dopo la regola il loader veniva disabilitato a navigazione in corso; corretto con un contatore di navigazione.
    - **`setImmediate()`**: non è un'incoerenza. È pensato per non restituire Promise (a differenza di
      `{ immediate: true }`): serve alla timeline per riportare i valori dei tween a un certo step. In corsa chiude la
      corsa e ne rifiuta la Promise, come uno stop. `goTo(…, { immediate: true })` invece la risolve.
    - **Async timeline, tween controllato dall'esterno** (anche con `freeMode`): verificato prima e dopo.
    - `goTo` esterno su un time tween durante un passo: prima rifiutava la Promise del passo, la timeline passava
      subito al passo successivo e il `goTo` esterno veniva sovrascritto. Ora entra nel passo: il tween va alla
      destinazione esterna con durata piena, poi la timeline prosegue. La Promise esterna si risolve a fine passo.
    - `play()` mentre il tween corre per conto suo: invariato, la Promise esterna è rifiutata
      (`clearCurretPromise` a ogni passo).
    - Spring: tempi invariati. `freeMode` non cambia nessuno dei due casi (agisce solo sul reset dei valori).
    - **Doc**: paragrafo Promise in `docs/data/mob-motion/tween-spring-lerp.json`.

### 10. Stagger con meno `onComplete` che subscriber: TypeError, Promise pendente — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/utils/stagger/get-default-stagger.js` (ultimo ciclo,
  `staggerArrayOnComplete[i].index = …`) e `set-stagger.js` (`getRadial`, stesso schema). Vale per time tween e spring
  (lerp usa lo stesso codice).
- **Cosa**: con lo stagger le callback di `onComplete` sono trattate come una per elemento, allineate per indice ai
  subscriber (`subscribe`/`subscribeCache`): l'i-esima riceve il `frame` dell'i-esimo subscriber e scatta un frame dopo
  il suo ultimo valore. Il ciclo scorre i subscriber e assegna `index`/`frame` a `staggerArrayOnComplete[i]` senza
  controllare che esista: con un solo `onComplete` e più subscriber (uso naturale: "avvisami alla fine") il secondo
  accesso è `undefined` → `TypeError` dentro `#inzializeStagger` (asincrono).
- **Effetto**: rejection non gestita, l'animazione non parte, la Promise di `goTo` resta pendente. Nei test lo stato di
  MobCore resta anche sporco per le animazioni successive dello stesso processo (distanze dello stagger raddoppiate):
  i test `todo` sono in fondo al file. Con più `onComplete` che subscriber quelli in eccesso non ricevono un `frame`.
  Nessun uso nell'app (nessun componente combina stagger e `onComplete`); la doc non descrive il comportamento per
  elemento.
- **Test**: `test/node/mob-motion/clock/stagger-clock.shared.js` → "un solo onComplete con più subscriber" (`todo`,
  tween e spring, 60 e 120Hz). Il comportamento corretto con un `onComplete` per elemento è coperto ("un onComplete
  per elemento").
- **Da decidere**: con meno `onComplete` che subscriber, farli scattare alla fine dell'animazione (come senza
  stagger: dopo l'elemento più lento o secondo `waitComplete`) oppure ignorare quelli senza elemento. Documentare in
  ogni caso il comportamento per elemento.
- **Esito** (2026-12-09, scelta dell'utente: fine dell'animazione): **corretto** in `setStagger` (`set-stagger.js`),
  condiviso da time tween, spring, lerp, sequencer e scroller tween. Abbinamento per elemento solo se il numero di
  `onComplete`/`onStop` è uguale a quello dei subscriber. Altrimenti (meno **o più**) nessun abbinamento: tutte le callback
  prendono il frame in cui l'animazione è considerata completa (quello in cui si risolve la Promise: primo elemento, con
  `waitComplete` l'ultimo) e scattano un frame dopo, come senza stagger. Nel sequencer e nello scroller tween (nessuna
  Promise) scattano insieme all'arresto, come senza stagger. Test: in `stagger-clock.shared.js` i `todo` sono diventati
  la matrice "N onComplete con 4 subscriber" (1 e 6 callback × `waitComplete` × tween/spring × 60/120Hz), 16 rossi sul
  codice precedente. Doc: paragrafo sullo stagger in `tween-spring-lerp.json` (onComplete) e `sequencer.json` (onStop).
  Nessun uso nell'app. Non coperto dai test: un `onComplete` aggiunto dopo il primo `goTo` con stagger (stagger già
  inizializzato, la callback non ha `frame`). Prova a parte (time tween, 1 e 4 callback tardive): ognuna scatta una
  volta con il valore finale, Promise risolta; l'istante non è abbinato a nessun elemento.

### 11. Sync timeline con `repeat: 1` (default): la fine può anticipare di mezzo frame, valore finale non esatto — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/sync-timeline/mob-sync-timeline.js`, `#updateTime`, calcolo di
  `frameThreshold`.
- **Cosa**: tra un giro e l'altro il ciclo si chiude con mezzo frame di anticipo (`frameThreshold = 1000 / fps / 2`):
  è **voluto** (doc: "adjusts the last frame timing by 1/2 of the current fps"), così l'ultimo frame di un giro non
  coincide con il primo del successivo e il loop è più fluido. Sull'ultimo giro la soglia deve essere 0, e la condizione
  lo prevede: `!this.#repeat || (this.#repeat >= 2 && this.#loopCounter === this.#repeat - 1)`. Ma `repeatIsValid`
  restituisce 1 di default, quindi `!this.#repeat` non è mai vero, e `repeat: 1` non rientra in `>= 2`: con un solo
  giro (il caso comune) il mezzo frame scatta **anche alla fine**, non solo tra i giri. L'ultimo `draw` (`isLastDraw`)
  usa `#currentTime`, cioè il tempo del frame che ha chiuso il ciclo, non `duration`/0. Con `repeat >= 2` l'ultimo
  giro è già corretto; con `repeat: -1` non c'è un giro finale.
- **Effetto**: se l'ultimo frame cade entro mezzo frame dalla fine, i valori finali dei sequencer restano poco prima
  della destinazione (esempi nel clock finto: `playFrom('half')` a 60Hz → 99.3 invece di 100;
  `playFromReverse('half')` → 0.7 invece di 0; `reverse()` → 0.1). Con `play()` da 0 il frame cade allineato e il
  valore è esatto. Visibile come elemento che non arriva del tutto in posizione.
- **Test**: `test/node/mob-motion/clock/sync-timeline.shared.js` → "valore finale esatto anche quando l'ultimo frame
  non cade su duration" (`todo`, 60 e 120Hz). Il test `reverse()` accetta ≤ 1 con riferimento a questa voce.
- **Esito (2026-12-09)**: **corretto**. Condizione `!this.#repeat || this.#loopCounter === this.#repeat - 1` (tolto
  `>= 2`): soglia 0 sull'ultimo giro anche con `repeat: 1`, mezzo frame invariato tra i giri. Il ciclo si chiude al
  primo frame oltre `duration` (o sotto 0): la Promise si risolve al più un frame più tardi. Test di regressione
  ("valore finale esatto…", `reverse()` ora con `0` esatto) rossi sul codice precedente, verdi ora. Anche pause/resume
  arriva sempre a 100 (prima 99.9 in alcune fasi del clock). Osservazione a margine, non corretta: dopo una pausa
  l'istante di fine oscilla di alcuni frame secondo la fase del clock (da -4 a +5 frame a 60Hz), già prima del fix.
  Codice presente dal primo commit della libreria (`a50f91623`).

### 12. Async timeline: `play()` lascia una rejection interna non gestita; un secondo `play()` nella fase iniziale lascia la prima Promise pendente — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/async-timeline/async-timeline.js`, `play()` (ramo senza `freeMode`).
- **Cosa**: `play()` riporta i tween all'inizio con `this.playReverse({ forceYoYo: false, callback })` e non gestisce la
  Promise che `playReverse` restituisce. Nella `callback` chiama `this.stop()`, che con `#rejectPromise` rifiuta proprio
  quella Promise (il `#currentReject` salvato da `playReverse`): **ogni** `play()` produce una rejection
  `animationStop` non gestita. Il `resolve`/`reject` della Promise di `play()` viene salvato solo dentro la `callback`:
  fino a quel momento `#currentReject` è quello interno.
- **Effetto**:
    - nel browser la rejection **non** compare in console: `catchAnimationReject` (registrato da `handle-frame.js`
      all'import) chiama `preventDefault` sulle rejection `animationStop` non gestite. In Node (test) invece fa fallire il
      test in corso. Rumore interno, non un difetto visibile (correzione 2026-12-09 di una prima stesura errata);
    - un secondo `play()` (o `stop()`) durante la fase iniziale (le `set` di ritorno all'inizio, alcuni frame) rifiuta la
      Promise interna, non quella del primo `play()`, che resta pendente per sempre;
        - due `play()` nello stesso tick: il secondo è rifiutato da `#waitFps` (`fpsIsInLoading`), il primo prosegue (ok).
- **Test**: `test/node/mob-motion/clock/async-timeline.shared.js` → "play(): nessuna rejection interna non gestita" e
  "play() durante la fase iniziale: la Promise precedente viene rifiutata" (`todo`, 60 e 120Hz). Gli altri test
  gestiscono la rejection sovrascrivendo `playReverse` sull'istanza (`createTimeline`).
- **Correzione candidata**: gestire la Promise del `playReverse` interno (`.catch(() => {})`) e salvare `resolve`/`reject`
  di `play()` subito, rifiutando quelli precedenti in `stop()`.
- **Esito** (2026-12-09): **corretto** (`async-timeline.js`), in due punti.
    - `play()` passa `resolve`/`reject` al `playReverse` interno, come già faceva `playFrom`: la Promise propria di
      `playReverse` non è più usata (nessuna rejection interna). Nella `callback` la Promise di `play()` è staccata solo
      per lo `stop()` interno e riattaccata **prima** dei `set` iniziali: uno `stop()` o un nuovo `play()` durante i `set`
      la rifiutano, e dopo i `set` la timeline non parte se la corsa è stata chiusa.
    - Trovata durante i test una seconda finestra, già presente e più ampia della voce: `playReverse` (quindi anche
      `play`, `playFrom`, `playFromReverse`) e `play` in `freeMode` installano `resolve`/`reject` e avviano `#run` un
      frame dopo (`useFrameIndex(…, 1)`). Uno `stop()` o un nuovo `play()` in quel frame non trovava la Promise da
      rifiutare: restava pendente per sempre (con `stop()` la timeline non partiva, con un nuovo `play()` la Promise
      vecchia veniva sovrascritta). Ora il callback controlla la sessione (`#isSessionActive`: non fermata, stesso
      `sessionId`) e altrimenti rifiuta la propria Promise.
    - Test (`async-timeline.shared.js`, 60 e 120Hz): tolto il workaround che sovrascriveva `playReverse` in
      `createTimeline`; "nessuna rejection interna non gestita" (con `unhandledRejection`), "play() dopo N frame" e
      "stop() dopo N frame" con N = 1, 2, 3, 4, 6. Sul codice precedente la rejection interna fa fallire 46 test del
      file. Non coperti dai test: `playFrom`/`playFromReverse` e `freeMode` interrotti nel primo frame (stesso controllo).
    - Doc invariata: non descriveva la fase iniziale.

### 29. Async timeline: passo che parte con la timeline in pausa, spring e lerp fanno un passo prima di fermarsi — **corretto con la INCOERENZA 114**

- **Dove**: `src/js/mob/mob-motion/animation/utils/init-raf.js` (ordine `defaultRafInit` → `result.callback()`), usato
  da `#startRaf` di spring e lerp; la validation è installata da `resolveTweenPromise`
  (`async-timeline/loop-callback.js`: `validation: isInPause`, `callback: tween.pause`).
- **Cosa**: un passo può partire con la timeline già in pausa (`#run` non controlla la pausa; es. un `addAsync` che si
  risolve durante la pausa). Il tween non è tra quelli attivi quando `pause()` chiama `#pauseAllTween`, e il `goTo`
  azzera la sua pausa (`#interrupt`): lo ferma solo la validation al primo frame. Ma `initRaf` esegue prima il frame di
  default e poi la `callback`. Il time tween a tempo 0 non si muove; spring e lerp integrano già un passo e lo
  consegnano ai subscriber.
- **Effetto**: un solo valore in pausa (0 → 100: spring 0.56 a 60Hz e 0.14 a 120Hz, lerp 6 a 60Hz e 3 a 120Hz), poi il
  tween resta fermo e al `resume` riparte da lì. Visivamente un salto di un frame mentre la timeline è in pausa.
- **Test**: `test/node/mob-motion/clock/async-timeline.shared.js` → "passo che parte con la timeline in pausa resta
  fermo, resume lo fa ripartire" (time tween, spring, lerp; fissa il comportamento attuale: al più un valore, poi
  fermo). Nessun `todo`.
- **Correzione candidata**: in `initRaf` valutare la validation ed eseguire la `callback` prima di `defaultRafInit`,
  oppure fare in modo che il primo frame di spring/lerp con pausa attiva non consegni valori (come `#draw` del time
  tween con `#pauseStatus`). Da verificare l'effetto sugli altri utilizzatori di `validateInitialization`.
- **Esito** (2026-12-10): **accettato** (decisione dell'utente). Movimento già noto, caso limite: la correzione
  renderebbe il meccanismo più complesso senza una reale necessità. Tolti i `todo`; resta il test che fissa il
  comportamento attuale (al più un valore in pausa, poi fermo). Possibile miglioramento futuro, non segnalato nei test.
- **Aggiornamento** (2026-12-26): superata dalla INCOERENZA 114, in pausa il passo non parte più. Il test ora chiede
  nessun valore in pausa.

### 30. Spring e lerp, `relative`: anche le chiavi non passate ricevono il valore corrente — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/utils/tween-action/set-values.js`, `setRelative` (usato da `#doAction` di
  `mob-spring.js` e `mob-lerp.js`).
- **Cosa**: `setRelative` somma `currentValue` a `toValue` per **tutte** le voci di `#values`, non solo per quelle
  della chiamata. Per una chiave non passata `toValue` è già il valore assoluto (corrente): la somma lo raddoppia.
  `setReverseValues` invece filtra correttamente per le chiavi passate; `setRelativeTween` (time tween) lavora solo
  sulle voci con `shouldUpdate`.
- **Effetto**: `data: { x: 10, y: 0 }`, `goTo({ y: 5 }, { relative: true })` → `x` va a 20 (atteso 10). Con più
  proprietà e `relative` (da costruttore o per chiamata) ogni chiamata parziale sposta le proprietà non toccate.
  Con una sola proprietà il bug non si vede (per questo il test esistente su `relative` passa).
- **Test**: `test/node/mob-motion/clock/tween-getters.test.js` → "spring/lerp: relative agisce solo sulle chiavi
  passate, getTo è la destinazione assoluta" (`todo`).
- **Correzione candidata**: `setRelative(arr, relative, keys)` con le chiavi della chiamata (come `setReverseValues`),
  oppure sommare solo sulle voci appena aggiornate da `mergeArrayTween`.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). `setRelative(obj, arr, relative)` riceve l'oggetto
  della chiamata e somma `currentValue` solo alle sue chiavi; aggiornati i due punti di chiamata di spring e lerp
  (`#doAction` e `setImmediate`) e il tipo `SetRelative`. Il valore delle chiavi passate non cambia (stessi risultati
  di prima per una sola proprietà). Test senza `todo` più "relative da costruttore, goTo e setImmediate parziali non
  spostano le altre chiavi": rossi sul codice precedente (`x` 20 invece di 10), verdi ora. `setRelative` è stato poi
  sostituito da `applyRelative` (voci 31 e 33), che mantiene lo stesso vincolo.

### 31. Time tween, `relative`: `getTo()` / `getToNativeType()` restituiscono lo spostamento, non la destinazione — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/tween/mob-time-tween.js` (`getTo`, `getToNativeType` leggono `toValue`);
  `setRelativeTween` mette la destinazione effettiva solo in `toValProcessed`.
- **Cosa**: in modalità `relative` `toValue` conserva il valore passato (lo spostamento). Spring e lerp invece
  scrivono in `toValue` la destinazione assoluta.
- **Effetto**: `data: { x: 10 }`, `goTo({ x: 5 }, { relative: true })` → `getTo()` è `{ x: 5 }`, il tween arriva a 15.
  Da verificare l'effetto sull'async timeline, che usa `getToNativeType()` per il valore precedente di un passo
  (`settle-prev-value-to.js`, reverse) e in `reduce-tween-until-index.js` (`playFrom`).
- **Test**: `tween-getters.test.js` → "time tween: relative agisce solo sulle chiavi passate, getTo è la destinazione
  assoluta" (`todo`).
- **Correzione candidata**: esporre in `getTo` la destinazione assoluta (`fromValue + toValProcessed`, o salvarla in
  `toValue` come spring/lerp), oppure dichiarare e documentare che con `relative` `getTo` è lo spostamento.
- **Esito** (2026-12-11): **corretto** insieme alla 33 (decisione dell'utente: "tutto relativo al corrente"). Vedi
  l'esito della 33. `getFrom`/`getTo` sono sempre assoluti. Async timeline: a riposo `toValue` era già assoluto
  (fine corsa), quindi il valore precedente letto prima di un passo non cambia; controllato con l'animazione di
  `canvas/n1` (time tween `relative`, stagger, async timeline `repeat: -1`, pausa/resume): valori identici prima e
  dopo.

### 32. Spring e lerp: `isActive()` è `false` in pausa, time tween e timeline restituiscono `true` — **corretto**

- **Dove**: `mob-spring.js` / `mob-lerp.js`, `pause()` mette `#isRunning = false`; `mob-time-tween.js` non lo tocca.
- **Cosa**: in pausa la corsa è viva (Promise pendente, `resume` riprende). Time tween, sync timeline e async timeline
  (`!#isStopped`) restituiscono `true`; spring e lerp `false`, anche nello stesso tick del `resume`.
- **Effetto**: chi usa `isActive()` per sapere se un tween ha una corsa in sospeso ottiene risposte diverse per tipo.
- **Test**: `tween-getters.test.js` → "spring/lerp: isActive resta true in pausa" (`todo`; il caso time tween passa).
- **Correzione candidata**: in spring e lerp non azzerare `#isRunning` in `pause()` (verificare gli usi interni di
  `#isRunning`, es. il riavvio del raf in `resume`), oppure un flag separato per `isActive()`.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). In spring e lerp `isActive()` restituisce
  `#isRunning || (#pauseStatus && corsa pendente)`; `#isRunning` resta invariato (lo usa `resume()` per ripartire).
  Utilizzatori controllati: l'async timeline non chiama `isActive()` dei tween; `page-scroller.js` usa
  `lerp.isActive()` ma non mette mai la lerp in pausa. Test senza `todo`, esteso a pausa senza corsa e `stop` in
  pausa (`false`): rosso sul codice precedente, verde ora.

### 33. `relative` con `set` / `setImmediate`: il valore non si somma a quello corrente — **corretto**

- **Dove**: `set` (`#doAction`) e `setImmediate` di time tween, spring e lerp. `parseSetObject` mette il valore
  passato anche in `currentValue` prima che `setRelative` / `setRelativeTween` sommino `currentValue` a `toValue`.
- **Cosa**: con `data: { x: 10 }` e `relative`, `goTo({ x: 5 })` arriva a 15 (corretto), mentre:
    - `set({ x: 5 })` → 10 in tutti e tre (5 + 5: il valore sommato a sé stesso);
    - `setImmediate({ x: 5 })` → 10 in spring e lerp (stessa causa), 5 nel time tween (`relative` ignorato).
- **Da definire insieme**: `goFrom` e `goFromTo` con `relative` hanno semantica poco chiara: `goFrom({ x: 5 })` da 10
  finisce a 15 (non torna al valore corrente), `goFromTo({ x: 5 }, { x: 20 })` finisce a 25 (destinazione relativa
  alla partenza). Nessun test: da decidere cosa ci si aspetta.
- **Test**: `tween-getters.test.js` → "relative con set e setImmediate somma al valore corrente" (`todo`, tre tipi).
- **Correzione candidata**: leggere il valore corrente prima del merge (o non scrivere `currentValue` in
  `parseSetObject` quando `relative` è attivo), poi allineare `currentValue` / `fromValue` alla destinazione assoluta.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente: ogni valore della chiamata è uno spostamento dal valore
  corrente al momento della chiamata, per tutti i metodi e i tre tween). `applyRelative(parsed, values, relative)`
  (`set-values.js`) sposta `fromValue`/`toValue`/`currentValue` delle sole chiavi della chiamata **prima** del merge;
  in `#doAction` e `setImmediate` dei tre tween `#mergeProps` (che aggiorna `#relative`) è chiamato prima del merge.
  Tolti `setRelative` e `setRelativeTween` (ora `setToValProcessed`, solo la distanza da percorrere). Da 10:
  `goTo`/`set`/`setImmediate({ x: 5 })` → 15; `goFrom({ x: 5 })` → da 15 a 10 (prima finiva a 15);
  `goFromTo({ x: 5 }, { x: 20 })` → da 15 a 30 (prima 25). Doc aggiornata (`tween-spring-lerp.json`, `relative`).
  Test in `tween-getters.test.js` (goTo, set/setImmediate, goFrom, goFromTo, reverse, funzioni, relative da
  costruttore): 19 rossi sul codice precedente, verdi ora.

### 34. Sequencer: `getLabels()` restituisce l'array interno — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/sequencer/mob-sequencer.js`, `getLabels()` → `return this.#labels`.
- **Cosa**: i getter dei tween restituiscono copie; `getLabels()` l'array interno con gli oggetti originali.
- **Effetto**: `getLabels().push(…)` o `getLabels()[0].time = 99` cambiano le label usate da `playFrom(label)` della
  sync timeline. Anche il master sequencer, che raccoglie le label dei figli, le riceve per riferimento.
- **Test**: `test/node/mob-motion/clock/sequencer.test.js` → "getLabels restituisce una copia: modificarla non cambia le
  label" (`todo`).
- **Correzione candidata**: `return this.#labels.map((label) => ({ ...label }))`.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). `getLabels()` restituisce copie delle label; il master
  sequencer, che le raccoglie con `flatMap`, riceve quindi copie anche lui. Test senza `todo`: rosso sul codice
  precedente, verde ora.

### 35. Sequencer: `setStretchFactor` scala valori già scalati — **corretto**

- **Dove**: `mob-sequencer.js`, `setStretchFactor(duration)`: fattore `duration / #duration` applicato a
  `#timeline`, `#labels`, `#callbackAdd` correnti (già scalati se la funzione è stata chiamata prima).
- **Cosa**: la scala non è idempotente. La chiama `syncTimeline.add()` (e il master sequencer la inoltra).
- **Effetto**: lo stesso sequencer aggiunto a due sync timeline da 1000 → label a 50000 invece di 500, segmenti e
  `add` scalati due volte (il valore a metà timeline diventa ~0). Collegato: `goTo`/`label`/`add` chiamati **dopo**
  `add()` alla timeline restano in unità del sequencer (es. label a 5 invece di 500).
- **Test**: `sequencer.test.js` → "setStretchFactor ripetuto (stesso sequencer in due timeline) scala dai valori
  originali" (`todo`).
- **Correzione candidata**: conservare i valori originali (unità del sequencer) e calcolare quelli scalati da quelli
  a ogni `setStretchFactor`; da decidere se gli inserimenti successivi vadano scalati con l'ultimo fattore. Un
  sequencer condiviso tra due timeline con durate diverse resta comunque un caso non gestibile (un solo fattore).
- **Esito** (2026-12-11): **corretto** (decisione dell'utente: "originali + ricalcolo"). Il sequencer conserva
  `#timeline`, `#labels`, `#callbackAdd` in unità sue; `setStretchFactor` salva solo il fattore
  (`#stretchFactor`) e `#updateScaled()` ricalcola dagli originali `#timelineScaled`, `#labelsScaled`,
  `#callbackAddScaled` (stessa formula di prima, `getRoundedValue(valore * fattore)`; con fattore 1 gli array
  scalati sono gli originali). `#updateScaled` è chiamato anche da `goTo`, `goFrom`, `goFromTo`, `label`, `add` e
  `destroy`: ciò che si aggiunge dopo `syncTimeline.add()` è scalato come il resto. `draw`, le callback `add` e
  `getLabels` leggono i valori scalati. Master sequencer: ricorda l'ultima durata di `setStretchFactor` e la applica
  ai figli aggiunti dopo. Stesso sequencer in due timeline: vale l'ultima (documentato). `destroy` ora svuota anche le
  label. Con una sola scala i valori consegnati sono identici a prima (confronto byte per byte di 55 draw avanti e
  indietro con segmenti, ease, `goFromTo`, label, `add` e master sequencer). Doc: `sequencer.json` (getters),
  `sync-timeline.json` (`add`). Test: "setStretchFactor ripetuto…", "due timeline di durata diversa: vale l'ultima",
  "goTo, label e add dopo syncTimeline.add sono scalati…", "master sequencer: figlio aggiunto dopo…": 4 rossi sul
  codice precedente, verdi ora; tutte le suite verdi.

### 36. Sequencer: `duration` 0 o negativa e `setDuration` non numerica accettate senza warning — **corretto**

- **Dove**: `tween-validation.js`, `durationIsValid` (controlla solo il tipo); `mob-sequencer.js`, `setDuration(val)`
  senza validazione.
- **Cosa**: `duration: 0` e `duration: -5` sono accettate; `setDuration('abc')` imposta `'abc'`. Una stringa nel
  costruttore invece dà warning e default 10.
- **Effetto**: con `duration: 0` `setStretchFactor` divide per 0 (`start`/`end`/label a `NaN` o `Infinity`); valori
  negativi invertono la scala.
- **Test**: `sequencer.test.js` → "duration 0 o negativa, setDuration non numerica: warning, valore non accettato"
  (`todo`).
- **Correzione candidata**: in `durationIsValid` richiedere un numero > 0; validare anche `setDuration` (warning e
  valore invariato).
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). Nuova `isPositiveDuration` (`tween-validation.js`):
  numero > 0. `durationIsValid` la usa e segnala anche 0 (prima un valore falsy non dava warning); `setDuration` del
  sequencer dà warning e lascia la durata invariata. Messaggio di `durationWarining`: "must be a number greater than
  0". `durationIsValid` è condivisa: la regola vale anche per sync timeline, `createStagger` e scroller tween (in
  tutti la durata è un divisore; nessun uso con 0 o negativi in app e test; il `duration: 0` di `MobBodyScroll` passa
  dal time tween, validazione diversa). Doc: `sequencer.json` (`duration`), `sync-timeline.json` (`duration`). Test
  senza `todo`: rosso sul codice precedente, verde ora; tutte le suite verdi.
- **Nota**: il default di `durationIsValid` era `handleSetUp.get('sequencer').duration` (10) per tutti i
  consumatori: una sync timeline senza durata valida durava 10ms.
  **Corretto** (2026-12-11, decisione dell'utente). La `duration` del sequencer è un'unità astratta (10), applicata alla
  durata del modulo che lo usa: la sync timeline ha un default suo, `syncTimelineDurationDefault` = 1000ms
  (configurabile con `setDefault({ syncTimeline: { duration } })`, test in `defaults.test.js`). `durationIsValid(duration, defaultValue)` riceve il default del
  modulo (se omesso quello del sequencer: sequencer e `createStagger`). Stesso difetto nello scroller tween, che
  ignorava `parallaxTween.duration` di `setDefault` (entrambi 10 di fabbrica, differenza visibile solo cambiando il
  default): ora lo usa. Nessuna sync timeline dell'app è creata senza `duration`. Doc: `sync-timeline.json`
  (`duration`, default 1000), `sequencer.json` (`duration` come unità astratta). Test: "senza duration" e "duration
  non valida (0)" in `sync-timeline.shared.js` (60 e 120Hz: la timeline dura 1000ms), "scroller tween: senza duration
  usa parallaxTween.duration" in `defaults.test.js`: 5 rossi con il ripiego precedente, verdi ora.

### 37. Sequencer: `label()` senza validazione — **corretto**

- **Dove**: `mob-sequencer.js`, `label(name, time)` → `#labels.push({ name, time })`.
- **Cosa**: `add(fn, time)` valida funzione e tempo (warning, chiamata ignorata); `label` accetta qualsiasi nome e
  tempo.
- **Effetto**: `label('a', 'x')` produce una label con tempo `'x'`: `playFrom('a')` della sync timeline riceve una
  stringa come tempo. `setStretchFactor` la trasforma in `NaN`.
- **Test**: `sequencer.test.js` → "label con nome non stringa o tempo non numerico: warning, label scartata (come add)"
  (`todo`).
- **Correzione candidata**: validare `name` (stringa non vuota) e `time` (numero) con warning, come `add`.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). `label()` valida nome (stringa non vuota) e tempo
  (numero); se uno dei due non è valido scrive un warning (`sequencerLabelNameWarning`, `sequencerLabelTimeWarning`
  in `warning.js`) e non aggiunge la label. Doc: `sequencer.json` (`label`). Test senza `todo`: rosso sul codice
  precedente, verde ora.

### 38. Sync timeline: `playFrom(label)` con label inesistente, nessun warning — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/sync-timeline/mob-sync-timeline.js`, `#getTimeFromLabel`: il `reduce`
  parte da `{ name: '', time: 0 }`, quindi `labelObj` non è mai vuoto e `syncTimelineLabelWarning` non scatta mai.
- **Cosa**: una label sbagliata fa partire la timeline da 0 senza segnalazione (il warning esiste ma è irraggiungibile).
- **Test**: `test/node/mob-motion/clock/sync-timeline.shared.js` → "playFrom con label inesistente: warning, parte da 0"
  (`todo`, 60 e 120Hz).
- **Correzione candidata**: valore iniziale `undefined` nel `reduce` (o `find` su tutte le label), warning se non
  trovata e tempo 0.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). `#getTimeFromLabel`: `reduce` con valore iniziale
  `undefined`; se la label non c'è, warning e tempo 0 (stesso punto di partenza di prima). Vale per `playFrom` e
  `playFromReverse`. Doc: `sync-timeline.json` (`playFrom`). Test senza `todo` (60 e 120Hz): rossi sul codice
  precedente, verdi ora.

### 39. Time tween: con `duration: 0` si risolve senza raggiungere la destinazione — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/tween/get-values-on-draw.js`, `tweenGetValueOnDraw`: chiama
  `ease(timeElapsed, fromValue, change, duration)`; con `duration` 0 le funzioni di ease calcolano `0 / 0` = `NaN`.
- **Cosa**: `createTimeTween({ data: { x: 10 }, duration: 0 }).goTo({ x: 100 })` si risolve al primo frame, ma i
  subscriber ricevono `x: 0` e `get()` dà `{ x: 0 }`: né il valore di partenza né la destinazione. Vale anche per
  `duration: 0` passato a `goTo` o come default (`setDefault({ tween: { duration: 0 } })`). Emerso restringendo
  `tween.duration` a >= 0 (0 accettato, come prima).
- **Test**: `test/node/mob-motion/clock/time-tween.shared.js` → "duration 0: nessun warning, valore finale in pochi
  frame" (`todo`, 60 e 120Hz).
- **Correzione candidata**: in `tweenGetValueOnDraw` (o in `#draw`), se `timeElapsed >= duration` usare `toValue`
  senza chiamare l'ease (copre anche `duration` 0). In alternativa accettare solo `duration > 0` (0 → warning e
  default), perdendo il tween istantaneo (per quello c'è già `set`).
- **Dove altro**: solo il time tween. Il sequencer ha già una guardia sul `NaN` (segmento con `start` = `end`), lo
  scroller tween accetta solo `duration` > 0, spring e lerp non hanno durata. Lo eredita l'async timeline (passo
  `goTo(tween, …, { duration: 0 })`: il tween passava per 0 un paio di frame, `10 → 0 → 100`, prima che la timeline
  lo portasse alla destinazione). `MobBodyScroll.to(…, { duration: 0 })` (anchor) non era colpito: passa al tween
  `Math.max(1, duration)`.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente, opzione 1). `tweenGetValueOnDraw`: con `duration` <= 0
  il valore è subito `toValue`, senza chiamare l'ease. Con `duration` > 0 nessun cambiamento. Tolto anche il
  `Math.max(1, …)` di `body-scroll.js` (decisione dell'utente): il body scroll passa `duration` così com'è. Doc: `tween-spring-lerp.json` (`duration`: 0 = tween istantaneo). Test:
  "duration 0: nessun warning, valore finale in pochi frame" in `time-tween.shared.js` (senza `todo`) e "passo con
  duration 0: salta alla destinazione senza valori intermedi" in `async-timeline.shared.js`, 60 e 120Hz: rossi sul
  codice precedente, verdi ora.

### 40. Durate cambiate dopo `syncTimeline.add()`: scala non aggiornata, `syncTimeline.setDuration` senza validazione — **corretto**

- **Dove**: `mob-sync-timeline.js`, `setDuration(duration)` (assegnava `#duration` e basta); `mob-sequencer.js`,
  `setDuration(val)` (il fattore di `setStretchFactor` restava quello calcolato con la durata precedente).
- **Cosa**: emerso nella revisione delle voci 35 e 36. `syncTimeline.setDuration(2000)` dopo `add()` allungava la
  timeline ma i sequencer restavano scalati sulla durata vecchia (animazione finita a metà corsa); accettava anche 0,
  negativi e valori non numerici, rifiutati invece da costruttore e `sequencer.setDuration`. `sequencer.setDuration`
  dopo `add()` non ricalcolava il fattore.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). `syncTimeline.setDuration`: `isPositiveDuration`,
  altrimenti warning e durata invariata; con un valore valido chiama `setStretchFactor` su tutti i sequencer già
  aggiunti. Il sequencer conserva l'ultima durata ricevuta da `setStretchFactor` (`#stretchDuration`) e `setDuration`
  ricalcola fattore e valori scalati. Test: `sequencer.test.js` ("setDuration dopo syncTimeline.add…",
  "syncTimeline.setDuration: i sequencer già aggiunti…", "syncTimeline.setDuration non valida…"),
  `sync-timeline.shared.js` ("setDuration dopo add…", 60 e 120Hz): rossi sul codice precedente, verdi ora.

### 41. `MobBodyScroll.to` con `duration` negativa: usa la durata di default globale del tween — **corretto**

- **Dove**: `src/js/mob/mob-motion/plugin/body-scroll/body-scroll.js`, `to()`.
- **Cosa**: conseguenza della voce 39 (tolto `Math.max(1, duration)`): un valore negativo passa
  `valueIsNumberAndReturnDefault`, il time tween lo rifiuta e ripiega su `tween.duration` di `setDefault` (1000ms), non
  sui 500ms del modulo. Prima durava 1ms.
- **Esito** (2026-12-11): **corretto** (decisione dell'utente). `duration` < 0: warning e default del modulo (500ms);
  0 resta valido (scroll immediato, usato dagli anchor). Test: `body-scroll.test.js` → "duration negativa: warning,
  durata di default del modulo (500ms)".

### 42. Async timeline: tween con `relative` nel costruttore, i valori scritti dalla timeline diventano spostamenti — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/async-timeline/async-timeline.js` (`set` dei dati iniziali in `play()`,
  `set` di `#setTweenToEndAndRepeat` e di `playFrom`, blocchi `autoSet` di `#addSetBlocks`);
  `reduce-tween-until-index.js` (`setImmediate(initialData)`).
- **Cosa**: emerso nella revisione delle modifiche in stage (voce 33). La timeline scrive nei tween valori **assoluti**
  (dati iniziali, valori calcolati per `playFrom`). Con `relative: true` nel costruttore del tween, dopo la voce 33
  `set` / `setImmediate` li sommano al valore corrente: il ritorno ai dati iniziali non azzera più.
- **Effetto** (probe sul clock finto, `goTo(tween, { x: 100 })`, dati iniziali 0): `play()` → 200, `repeat: 3` → 600,
  `playFrom` (passi 100 poi 50) → 750, uguale per i tre tween. Sul codice precedente il time tween dava 200 / 200 / 100,
  spring e lerp valori diversi tra loro (400, 107…): la combinazione non era coerente nemmeno prima.
- **Scartato**: forzare `relative: false` su **tutte** le chiamate della timeline (anche i passi). Rompe l'uso di
  `canvas/n1` (segnalato dall'utente): time tween `relative`, timeline `repeat: -1`, `autoSet: false`, un solo
  `goTo({ rotate: 360 })`. Lì ogni giro deve sommare 360 al valore corrente (rotazione continua); con il passo
  assoluto dal secondo giro il tween va da 360 a 360 e resta fermo.
- **Esito** (2026-12-11): **corretto**. I passi dell'utente seguono il tween (con `relative` nel costruttore sono
  spostamenti, come fuori dalla timeline). Solo i valori che la timeline scrive per conto suo sono assoluti:
  `{ relative: false }` nei tre `tween.set(data)` interni, nei blocchi `autoSet` (`tweenProps: { relative: false }`,
  rispettato anche da `reduceTweenUntilIndex`) e nel `setImmediate(initialData)`. Fuori dalla timeline il tween resta
  `relative`. Da 10: `play()` → 110 a ogni chiamata, `repeat: 3` con `autoSet` → 110, `playFrom` → 160; `autoSet: false`
  e `repeat: 3` → 310 (i giri si sommano). `canvas/n1`: stessi valori del codice precedente (probe con e senza
  stagger). Invariato il `relative` passato nel singolo passo (warning, vale solo per il primo giro).
  Test in `async-timeline.shared.js` (in fondo al file; tre tween, 60 e 120Hz): 42 rossi sul codice in stage, verdi
  ora. Doc: `async-timeline.json`.
- **Nota sui test**: i test nuovi sono in fondo al file perché, messi prima, "passo che parte con la timeline in pausa"
  (time tween, 60Hz) falliva (`addAsync` risolto a 1333ms): quel test dipende dallo stato lasciato dai test che lo
  precedono. Non indagato.
- **Superato** (2026-12-12) dalla voce 44: `relative` non è più ammesso nella timeline. L'approccio "passi relativi,
  scritture interne assolute" copriva solo i casi in avanti; `canvas/n1` è stato migrato a `goFromTo`.

### 43. Punti minori della revisione delle modifiche in stage — **corretto**

- **`MobMasterSequencer.destroy()`** (`mob-master-sequencer.js`): non azzerava `#stretchDuration` (voce 35), mentre
  il sequencer lo fa. Un figlio aggiunto dopo `destroy()` riceveva ancora la scala dell'ultima timeline. Ora
  `destroy()` lo azzera. Test: `sequencer.test.js` → "master sequencer: dopo destroy un figlio nuovo non riceve la scala
  precedente".
- **`sequencer.setDuration`** (`mob-sequencer.js`): `#defaultProp.end` restava alla durata del costruttore (già così
  prima delle modifiche): dopo `setDuration(20)` un `goTo` senza `end` si fermava a 10. Ora `end` di default segue la
  nuova durata; i segmenti già aggiunti conservano il loro intervallo. Test: `sequencer.test.js` → "setDuration: un
  goTo senza end arriva alla nuova durata, i segmenti già aggiunti restano".
- **`getToNativeType()` / `getFromNativeType()` con `relative`**: per un valore funzione restituiscono la funzione,
  che dà lo spostamento e non il valore assoluto. Comportamento lasciato com'è, precisato in
  `tween-spring-lerp.json` (getters).
- **Esito** (2026-12-11): **corretto** (richiesta dell'utente). I due test sono rossi sul codice precedente, verdi ora.

### 44. Async timeline e `relative`: la voce 42 copre solo i casi in avanti — **corretto** (`relative` vietato)

- **Dove**: `src/js/mob/mob-motion/animation/async-timeline/async-timeline.js` (`#run`, `#revertTween`, `set` / `goTo`
  / `goFrom` / `goFromTo` con `inheritProps` e `forceFromTo`); `reduce-tween-until-index.js`; `settle-prev-value-to.js`.
- **Cosa**: i getter dei tween restituiscono valori assoluti (voci 31 e 33), ma questo risolve solo la lettura. Quando
  la timeline rimanda quei valori al tween (`goTo`, `set`, `goFromTo`), un tween `relative` li tratta come spostamenti:
  il tween non può sapere se `{ x: 100 }` è un passo dell'utente o un valore calcolato dalla timeline. La voce 42
  marcava come assolute solo alcune scritture interne. Restavano:
    - `inheritProps` (default): il passo diventa `{ ...ereditatiAssoluti, ...spostamentiUtente }`, un oggetto con chiavi
      di due nature e un solo flag;
    - `forceFromTo`: `valuesFrom` sono i valori ereditati assoluti;
    - reverse (`yoyo`, `playReverse`, `reverseNext`, `playFromReverse`): `#revertTween` scambia `valuesTo` con
      `prevValueTo`, letto con `getToNativeType()` (assoluto);
    - valori funzione: con `relative` `getToNativeType()` restituisce la funzione che dà lo spostamento (voce 43), e
      `reduceTweenUntilIndex` la passa ai blocchi `autoSet` e a `playFrom` come valore assoluto.
- **`relative` nel singolo passo**: warning e `tweenProps.relative = false` dopo la prima esecuzione. Senza `freeMode`
  `play()` / `playReverse()` / `playFrom()` fanno prima un giro immediato invisibile (`isImmediate`): l'unica esecuzione
  relativa si consumava lì, il passo non era mai relativo in modo visibile (la nota "vale solo per il primo giro" della
  voce 42 era vera solo con `freeMode`).
- **Effetto** (probe sul clock finto, 60Hz, uguale per i tre tween): `{ x: 0, y: 0 }`, `goTo({ x: 100 })` poi
  `goTo({ y: 50 })` → x 200; `forceFromTo` 100 poi 50 → salto a 200, fine a 150; `yoyo` da 10 → 10 → 110 → 120 poi
  scatto a 10 (con `autoSet: false` finisce a 120); `playReverse` da 10 → 110 → 120 → scatto a 10; `goTo({ x: () => 100 })`
  da 10 → 110 poi scatto a 100 (`playFrom` finisce a 50 invece di 160).
- **Scartato**: rendere `relative` coerente in tutti i casi. Interventi invasivi (conversione chiave per chiave dei
  valori ereditati al momento dell'esecuzione, flag assoluto nel reverse, funzioni assolute in `reduceTweenUntilIndex`)
  e semantica non definibile in alcuni casi (`goFromTo` relativo invertito, `yoyo` con `autoSet: false`).
- **Esito** (2026-12-12): **corretto** (decisione dell'utente): `relative` non è ammesso nella timeline, come nel
  sequencer. `#run` passa sempre `relative: false` (prevale su quello del costruttore, `#mergeProps` del tween: fuori
  dalla timeline il tween resta relativo); `reduceTweenUntilIndex` usa sempre `{ relative: false }`; i blocchi
  `autoSet` tornano a `tweenProps: {}`; `relative` nel singolo passo dà il warning quando il passo viene aggiunto
  (`set`, `goTo`, `goFrom`, `goFromTo`) ed è ignorato anche con `freeMode`. `relative` nel costruttore: nuovo getter
  `getRelative()` nei tre tween (restituisce `#defaultProps.relative`, il valore del costruttore: `#relative` cambia a
  ogni chiamata con il valore passato, quindi dopo un passo della timeline varrebbe `false`); la timeline dà un
  warning una sola volta, quando il tween entra nella timeline (`#addTweenToStore`). Test: `tween-getters.test.js` →
  "getRelative restituisce relative del costruttore, non quello della singola chiamata"; `async-timeline.shared.js` →
  "un warning quando il tween entra nella timeline, nessuno per i tween non relativi" (rossi prima, verdi ora).
  `canvas/n1` migrato da tween `relative` + `goTo({ rotate: 360 })` a `goFromTo({ rotate: 0 }, { rotate: 360 })`:
  probe con stagger (19 elementi, 25s, 60 e 120Hz), angolo modulo 360 identico a ogni frame prima e dopo; la vecchia
  configurazione sul codice nuovo resta ferma dal secondo giro.
  Test in `async-timeline.shared.js` (sostituiscono quelli della voce 42; tre tween, 60 e 120Hz, spring sovrasmorzata
  per leggere il massimo senza rimbalzi): 33 per frequenza (11 per tween), tutti rossi sul codice precedente, verdi
  ora. Doc: `async-timeline.json` (goTo, override dei parametri), `tween-spring-lerp.json` (`relative`).

### 45. Lerp, `updatePrecision`: la precisione finisce in `#velocity` — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/lerp/mob-lerp.js`, `updatePrecision`.
- **Cosa**: emerso aggiungendo `getRelative()` (voce 44). `updatePrecision(precision)` assegnava il valore validato a
  `this.#velocity` invece che a `this.#precision`, e salvava in `#defaultProps` il `#precision` invariato.
- **Effetto**: la precisione non cambiava mai: `#mergeProps` la rilegge da `#defaultProps` a ogni chiamata.
  `#draw` legge `#velocity` a ogni frame, quindi chiamato durante la corsa `updatePrecision` cambiava la velocità
  fino alla chiamata successiva (`updatePrecision(0.01)` → velocità 0.01 invece di 0.06). Prima di una chiamata
  l'effetto sulla velocità spariva subito: per questo il test esistente "updateVelocity e updatePrecision" (con
  `updatePrecision(0.01)`, uguale al default) passava.
- **Esito** (2026-12-12): **corretto** (decisione dell'utente). `this.#precision = lerpPrecisionIsValid(precision)`.
  Test in `spring-lerp.shared.js` (60 e 120Hz): "updatePrecision vale come precision del costruttore" (con
  `updatePrecision(1)` l'arrivo coincide con `precision: 1` nel costruttore; prima 2500ms contro 1267ms a 60Hz) e
  "updatePrecision durante la corsa non cambia la velocità". Rossi sul codice precedente, verdi ora.

### 46. Async timeline: aggiungere un passo riporta il tween ai dati iniziali e ferma un tween in corsa — **voluto** (documentato)

- **Dove**: `src/js/mob/mob-motion/animation/async-timeline/reduce-tween-until-index.js`, chiamato da `set`, `goTo`,
  `goFrom`, `goFromTo` (sempre in `goTo` e `goFrom`, con `inheritProps` negli altri due).
- **Cosa**: emerso scrivendo i test sulle opzioni del costruttore. Per calcolare i valori ereditati,
  `reduceTweenUntilIndex` porta il tween ai valori di ogni passo precedente con `setImmediate` e alla fine lo riporta
  ai dati iniziali (`tween.setImmediate(initialData)`). Lo fa quando il passo viene **aggiunto**, non quando la timeline
  parte.
- **Effetto** (time tween, 60Hz): `setImmediate({ x: 70 })`, poi `createAsyncTimeline().goTo(tween, { x: 100 })` senza
  `play()` → il tween vale 0. Un tween in corsa (`goTo({ x: 100 })` da 300ms) su cui si definisce una timeline viene
  fermato: la sua Promise è rifiutata e il valore torna a 0. Se lo anima un'altra timeline, la sua animazione si
  tronca (da 38 salta a 100, la fine, per il blocco `autoSet`). La doc non lo dice. La doc di `freeMode` ("tweens start
  from their current value") vale solo per i valori impostati dopo la definizione della timeline (test "tween
  spostato dall'esterno prima di play()"); un valore impostato prima della definizione viene perso.
- **Scartato**: calcolare i valori ereditati senza toccare il tween (unione dei `valuesTo` dei passi precedenti), o
  salvare e ripristinare lo stato del tween (non evita lo stop di un tween in corsa). Servirebbe solo a sostenere la
  creazione di timeline a runtime mentre i tween si muovono, con effetti collaterali non considerati.
- **Esito** (2026-12-12): **voluto** (decisione dell'utente): prima si definisce, poi si anima. Comportamento
  documentato in `async-timeline.json` (nota "Define first, then animate", dopo le note sulle opzioni): definire una
  timeline, o aggiungerle passi mentre è in corsa, riporta i tween ai dati iniziali e ferma un tween in corsa; con
  `freeMode` il valore corrente è quello impostato dopo la definizione. I due test `todo` diventano test che fissano il
  comportamento: "aggiungere un passo riporta il tween ai dati iniziali, anche senza play()", "aggiungere un passo
  ferma un tween in corsa: Promise rifiutata, dati iniziali" (60 e 120Hz).

### 47. Async timeline: `goFrom` all'indietro non documentato, warning con il nome della sync timeline — **corretto**

- **Dove**: `async-timeline.js`, `#revertTween`; `warning.js`, `timelineReverseGoFromWarning`.
- **Cosa**: con un passo `goFrom`, `yoyo`, `playReverse()`, `playFromReverse()` e `reverseNext()` passano da
  `#revertTween`, che dà un warning, ferma la timeline e rifiuta la Promise. Con `forceFromTo` il `goFrom` diventa un
  `goFromTo` e si inverte (giro all'indietro: sale animando, poi il blocco `autoSet` torna ai dati iniziali, specchio
  del giro in avanti). La doc non lo diceva. Il testo del warning inizia con "SyncTimeline:" (è l'async timeline) e
  contiene un refuso ("revese").
- **Test**: `async-timeline.shared.js` → "yoyo con un goFrom: warning, la timeline si ferma dopo il primo giro, Promise
  rifiutata", "playReverse con un goFrom: warning, Promise rifiutata", "yoyo con un goFrom e forceFromTo: nessun
  warning, il giro all'indietro sale animando" (verdi: fissano il comportamento).
- **Esito** (2026-12-12): doc aggiornata (`async-timeline.json`, sezione goFrom), il codice vince. Warning corretto
  (decisione dell'utente): "asyncTimeline: in reverse ( or yoyo mode ) only goTo, goFromTo and set are allowed, goFrom
  makes no sense in this context. Enable forceFromTo to use goFrom in reverse mode". I due test del warning
  controllano prefisso e testo (`/^asyncTimeline: .*reverse.*goFrom/`): rossi sul testo precedente, verdi ora.

### 110. Spring: `config` e `configProps` di una chiamata in corsa ignorati fino alla corsa successiva — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/spring/mob-spring.js`, `#onRequestAnim` e `#draw`.
- **Cosa**: emerso confrontando time tween, spring e lerp. `#mergeProps` aggiornava `#configProps` a ogni chiamata, ma
  `tension`, `friction`, `mass` e `precision` erano letti solo in `#onRequestAnim`, all'avvio, e passati da un frame
  all'altro come parametri di `#draw`. Vale per `goTo`, `goFrom`, `goFromTo`, `updateConfig` e `updateConfigProp`. Da
  ferma le opzioni funzionavano; il lerp legge `#velocity` e `#precision` a ogni frame e non aveva il problema.
- **Effetto** (60Hz, seconda chiamata dopo il sesto frame, valore al dodicesimo): `goTo({ x: 100 })` 30.3; con
  `tension: 1000` ancora 30.3 (ora 171.3), con `config: 'wobbly'` ancora 30.3 (ora 63.7). Nell'app nessuna chiamata
  passa opzioni a una spring in corsa.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). `#draw` legge `#configProps` a ogni frame. La `velocity`
  di `configProps` resta applicata solo all'avvio: è la velocità iniziale, in corsa ogni valore conserva la propria.
  Una chiamata in corsa senza opzioni torna alla configurazione dell'istanza, come nel lerp.
- **Test**: `spring-lerp.shared.js` (60 e 120Hz): "goTo / goFrom / goFromTo in corsa applica config e configProps della
  chiamata", "updateConfig e updateConfigProp in corsa", "goTo in corsa senza opzioni torna alla configurazione del
  costruttore": rossi sul codice precedente, verdi ora. "goTo in corsa non riparte dalla velocità iniziale": guardia,
  verde anche prima. Doc: `tween-spring-lerp.json` (paragrafo Promise).

### 111. Tra la chiamata e il primo frame `pause`, `stop` e `setImmediate` non annullano l'avvio — **corretto**

- **Dove**: `mob-spring.js`, `mob-lerp.js` (`#startRaf`, `#onRequestAnim`, `resume`, `stop`, `clearCurrentPromise`,
  `#doAction`, `setImmediate`); `mob-time-tween.js` (`#onRequestAnim`).
- **Cosa**: emerso confrontando le tre classi. `goTo` programma il primo frame, ma fino a quel frame `#isRunning` è
  falso: in spring e lerp nulla annullava l'avvio già programmato. Il time tween era protetto da `#runId`, ma non
  azzerava `#timeElapsed` all'avvio.
- **Effetto** (0 → 100, 60Hz; valore dopo 100ms):
    - spring e lerp, `pause()` + `resume()` oppure `stop()` + `goTo()`: due catene di frame insieme, animazione
      accelerata. Spring 27.0 invece di 10.0, lerp 57.9 invece di 35.2;
    - spring e lerp, `stop({ updateValues: false })`: Promise rifiutata, ma il tween arriva comunque a 100;
    - `pause()`: il tween arriva a destinazione in pausa. Time tween solo dalla seconda corsa: il tempo della corsa
      precedente entrava in quella nuova;
    - spring e lerp, `immediate: true` e `setImmediate()`: callback e `onComplete` in più; `setImmediate` risolveva la
      Promise invece di rifiutarla;
    - spring e lerp con stagger, `stop()` + `goTo()` tra l'ultimo frame e l'`onComplete` della corsa vecchia: quell'
      `onComplete` chiudeva la corsa nuova (spring ferma a 202.1 invece di 200).
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). `#runId` anche in spring e lerp, come nel time tween:
  ogni avvio e ogni interruzione lo aumentano, catene di frame e `onComplete` di una corsa superata si fermano da soli.
  In pausa il primo frame non parte: lo avvia `resume()`, tranne durante l'attesa degli fps, dove parte l'avvio in
  attesa (altrimenti lo stagger non è ancora calcolato). `setImmediate` chiude la corsa anche prima del primo frame.
  Time tween: `#timeElapsed` a 0 in `#onRequestAnim`.
- **`TODO` tolto** dalle tre classi ("fat pause/resume settled is resolve in pause"): senza stagger la causa era questa.
  Resta la finestra dello stagger, in cui `onComplete` arriva alcuni frame dopo l'ultimo `draw` e una pausa non lo
  trattiene: corsa finita, pausa conclusa. Il commento ora dice questo.
- **Test**: `spring-lerp.shared.js` (5 per tween, 60 e 120Hz), `time-tween.shared.js` (1),
  `spring-lerp-resume-before-fps.test.js` (1). Rossi sul codice precedente, verdi ora. Il confronto delle traiettorie
  include il tempo: due catene del lerp danno gli stessi valori, ma due per frame.

### 112. Spring e lerp con stagger: un `goTo` tra l'ultimo frame e l'`onComplete` va perso — **corretto**

- **Dove**: `mob-spring.js`, `mob-lerp.js`, `#doAction`.
- **Cosa**: con lo stagger l'`onComplete` arriva alcuni frame dopo l'ultimo `draw` (`waitComplete: true`: quelli
  dell'elemento più lento). In quella finestra `#isRunning` è vero e la Promise è aperta, ma la catena di frame è finita:
  `#doAction` aggiornava la destinazione e non riavviava nulla. Poi `onComplete` chiudeva la corsa.
- **Effetto**: `goTo({ x: 100 })`, poi `goTo({ x: 200 })` nella finestra: il valore restava 100 e la Promise si
  risolveva. Il time tween ripartiva e arrivava a 200.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). Se la corsa è aperta e tutti i valori sono `settled`,
  `#doAction` riavvia i frame con `#startRaf` e la stessa Promise. Il nuovo `#runId` (INCOERENZA 111) scarta
  l'`onComplete` in attesa, che apparteneva alla destinazione precedente. Il movimento riparte subito. Scartata la prima
  ipotesi, riprendere i frame dentro `onComplete`: il movimento ripartiva solo quando sarebbe arrivato l'`onComplete`.
- **Test**: `spring-lerp.shared.js` → "goTo tra l'ultimo frame e l'onComplete dello stagger: riparte subito, stessa
  Promise" (spring e lerp, 60 e 120Hz). Rossi sul codice precedente, verdi ora.

### 113. Async timeline: `pause()` subito dopo `play()` va persa — **corretto**

- **Dove**: `async-timeline.js`, tutti i metodi `play*`.
- **Cosa**: dalla chiamata al primo passo la timeline aspetta gli fps, percorre i passi in modo immediato e riporta i tween
  alla partenza. In quella fase la pausa era ignorata (timeline ancora "ferma") oppure azzerata dal riavvio interno.
- **Effetto**, più ampio della prima stesura:
    - `timeline.play(); timeline.pause();` → pausa persa sempre, con tutti i metodi e anche con `freeMode`;
    - `play()` senza `freeMode`, pausa entro i primi due frame → persa;
    - negli altri casi la pausa restava, ma il primo passo partiva lo stesso: callback di `add` in pausa, un movimento di
      spring e lerp (INCOERENZA 29);
    - con `autoSet` e una spring o un lerp la timeline finiva senza animare (meccanismo della INCOERENZA 114).
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). `#startingPhase` esiste dalla chiamata al primo passo
  visibile: `pause()` e `resume()` vi annotano solo la pausa, il lavoro iniziale va avanti e il primo passo aspetta
  `resume()`. `isPaused()` ne tiene conto. `stop()` e un nuovo `play()` la chiudono. La fase vale solo per la sessione nuova:
  con `play()` chiamato da un callback della timeline, gli ultimi passi della corsa vecchia non la toccano.
- **Confronto**: vecchio e nuovo codice su sequenze casuali (play, pausa, resume, stop; time tween, spring, lerp; 60 e
  120Hz), con le pause fuori dalla fase di partenza: valori, callback e tempi identici.
- **Test**: `async-timeline.shared.js` → "pause() alla partenza…", "pause() e resume() prima del primo passo", "play() dentro
  onLoopEnd… poi pause()"; `async-timeline-before-fps.test.js`.

### 114. Async timeline: in pausa partivano i passi successivi, spring e lerp ne saltavano uno — **corretto**

- **Dove**: `async-timeline.js`, `#run`, `resume`, `#loopOnDelay`.
- **Cosa**: `#run` non controllava la pausa. Un passo può chiudersi in pausa (un `addAsync` risolto dall'utente, gli ultimi
  frame di uno stagger) e la timeline andava avanti. Se la pausa aveva già fermato la spring o il lerp del passo
  successivo, la chiamata era rifiutata e il passo contava come concluso.
- **Effetto**:
    - callback di `add`, `onLoopEnd` e `onComplete` in pausa;
    - gruppo `waitComplete: false` con la spring ancora in corsa, poi `addAsync` risolto in pausa, poi `goTo` sulla stessa
      spring: passo perso, `isPaused()` `false`, `resume()` senza effetto;
    - `reverseNext()` in pausa durante il ritardo di un passo: ritardo interrotto, un movimento di spring e lerp.
- **Esito** (2026-12-26): **corretto**, con una regola decisa dall'utente: **in pausa nessun passo parte fino a
  `resume()`**, fine della timeline compresa. `#run` si ferma e lo segna in `#isStepOnHold`, `resume()` avvia il passo una
  volta sola, `stop()` e un nuovo `play()` lo scartano. Il ritardo interrotto da `reverseNext()` aspetta `resume()`. La
  pausa registrata nella fase di partenza (INCOERENZA 113) diventa una pausa normale al primo passo.
- **`initRaf`**: la validation resta, come controllo di sicurezza e utility generale. Nella timeline un tween non parte più
  in pausa.
- **Cambia** l'uso in cui la timeline avanzava in pausa: con l'`addAsync` come ultimo passo, `onComplete` e Promise
  (INCOERENZA 115) arrivano dopo `resume()`.
- **Confronto**: regola controllata su sequenze casuali (play, pausa, resume, stop, `addAsync`; time tween, spring, lerp; 60
  e 120Hz): nessun callback né valore in pausa, nessuna Promise aperta. Sul codice precedente lo stesso controllo trova
  le violazioni.
- **Test**: `async-timeline.shared.js` → "addAsync risolto in pausa…", "passo in attesa di resume…", "stagger, pausa tra
  l'arrivo del tween e la fine del passo…", "reverseNext() in pausa durante il ritardo…", "fermato dalla pausa: il passo
  successivo…", "passo raggiunto con la timeline in pausa…".

### 115. Async timeline: Promise di `play()` sbagliata se l'ultimo passo si chiude a loop fermo — **corretto**

- **Dove**: `async-timeline.js`, `#onTimelineEnd`.
- **Cosa**: la Promise si risolveva con `useNextFrame` → `useNextTick`, che mettono in coda senza avviare il loop
  (comportamento voluto, V2 di `raf-utils/doc/ARCHITETTURA.md`). La funzione in coda leggeva poi la Promise corrente in
  quel momento, non quella della corsa finita.
- **Effetto**, con un ultimo passo `addAsync` risolto quando nessuna animazione è in corso:
    - l'`onComplete` partiva, ma la Promise restava aperta (anche con la timeline in pausa: allora un `addAsync`
      risolto in pausa la faceva proseguire, vedi INCOERENZA 114);
    - un nuovo `play()` avviava il loop: la Promise vecchia veniva rifiutata e la **nuova** si risolveva dopo 2 frame,
      con la timeline ancora in corso.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). `useFrame` → `useNextTick`, con la Promise della corsa
  finita. A loop acceso si risolve un frame dopo l'`onComplete`; prima, se l'ultimo passo era un tween senza stagger, i
  frame erano due. I subscriber hanno già ricevuto il valore finale, come prima.
- **Test**: `async-timeline.shared.js` → "ultimo passo addAsync risolto a loop fermo" (`play` e `playReverse`, con e
  senza `freeMode`, 60 e 120Hz). Rossi sul codice precedente, verdi ora.

### 116. Time tween, spring e lerp con stagger e nessun subscriber: la Promise resta aperta — **corretto**

- **Dove**: `utils/callbacks/default-callback.js`, `defaultCallbackOnComplete`.
- **Cosa**: con lo stagger la fine della corsa è comunicata dal subscriber più lento o più veloce. Senza subscriber
  nessuno la comunicava.
- **Effetto**: `goTo` arrivava a destinazione, ma la Promise non si risolveva e `isActive()` restava `true`.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). Senza subscriber la corsa si chiude come senza stagger.
  Vale anche per un `goTo` su un tween già distrutto: la Promise si risolve.
- **Test**: `stagger-clock.shared.js` → "stagger senza subscriber" (time tween e spring, 60 e 120Hz, con e senza
  `waitComplete`). Rossi sul codice precedente, verdi ora.

### 117. Stagger a griglia per righe con l'ultima riga incompleta: errore a ogni frame — **corretto**

- **Dove**: `utils/stagger/get-default-stagger.js` (`grid`, `direction: 'row'`), usato da time tween, spring, lerp,
  sequencer, scroller tween e `createStaggers`.
- **Cosa**: se gli elementi non riempiono l'ultima riga (3 elementi, `col: 2`), l'elenco riordinato conteneva posti senza
  callback. Con `row` più grande delle righe reali un posto vuoto poteva anche essere il più lento o il più veloce, e
  decidere lui la fine della corsa.
- **Effetto**: `TypeError: cb is not a function` a ogni frame, o Promise risolta nell'istante sbagliato. `createStaggers`
  scartava già i posti vuoti. La documentazione invita a provare griglie "sbagliate": è un uso previsto.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). I posti vuoti tengono allineate le colonne mentre si
  assegnano i frame, poi vengono tolti; più lento e più veloce sono calcolati sugli elementi rimasti. I frame degli
  elementi non cambiano; con una griglia completa non cambia nulla.
- **Test**: `pure/stagger.test.js` (2), `stagger-clock.shared.js` → "griglia per righe incompleta" (60 e 120Hz),
  `sequencer.test.js` (1). Rossi sul codice precedente, verdi ora.

### 118. Async timeline: `stop()` subito dopo `play()` è ignorato — **corretto**

- **Dove**: `async-timeline.js`, `#waitFps` e tutti i metodi `play*`.
- **Cosa**: dopo la chiamata la timeline aspetta gli fps: circa mezzo secondo al primo caricamento, poi pochi microtask. In
  quell'attesa la corsa nuova non esiste ancora e nulla controllava se era stata fermata. `play`, `playFrom` e
  `playFromReverse` aspettavano due volte: una propria e una dentro `playReverse`.
- **Effetto**, con tutti i metodi `play*`, con e senza `freeMode`:
    - `timeline.play(); timeline.stop();` → la timeline partiva e arrivava in fondo, come con `setTween()` al posto di
      `stop()`;
    - `play()`, `stop()` e di nuovo `play()` nella stessa istruzione: il secondo `play()` era rifiutato, girava il primo;
    - un secondo `play()` due microtask dopo il primo, tra le due attese: la Promise del primo restava aperta (con
      `playReverse` partivano due corse insieme).
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). Ogni `play*` apre la propria `#startingPhase` (INCOERENZA 113) e `stop()` la chiude: dopo l'attesa la corsa parte solo se la fase è ancora la sua, altrimenti la Promise è
  rifiutata. `isWaitingFps`, nella fase, sostituisce `#fpsIsInLoading`: dopo uno `stop()` un nuovo `play()` è accettato.
  Tolta la seconda attesa. Resta la regola: due `play()` senza `stop()` durante l'attesa, vince il primo.
- **Test**: `async-timeline.shared.js` → "stop() in un istante qualsiasi della partenza", "stop() e di nuovo … durante la
  partenza", "… due volte durante la partenza"; `async-timeline-before-fps.test.js`.

### 119. Async timeline: `destroy()` dentro un passo, TypeError non gestito — **corretto**

- **Dove**: `async-timeline.js`, `#run`.
- **Cosa**: dopo aver avviato i passi della riga, `#run` rileggeva la riga da `#tweenList` per sapere se il gruppo ha
  `waitComplete`. Se la callback di un passo aveva chiamato `destroy()`, la lista era vuota.
- **Effetto**: `destroy()` dentro `add`, `addAsync` o `suspend` → TypeError non gestito
  (`Cannot read properties of undefined (reading 'some')`).
- **Esito** (2026-12-26): **corretto** con la semplificazione del modulo (stessa data, nessun cambio di logica): `#run`
  legge la riga una volta sola, prima di avviare i passi.
- **Test**: `async-timeline.shared.js` → "destroy() dentro add / addAsync / suspend" (60 e 120Hz). Rossi sul codice
  precedente, verdi ora.

### 120. Async timeline: callback di `suspend()` chiamata anche prima della partenza — **corretto**

- **Dove**: `async-timeline.js`, `#fireAction` (prima `#run`).
- **Cosa**: i metodi `play*` percorrono prima tutti i passi in modo immediato. Lì `add` e `addAsync` non vengono
  eseguiti, la callback di `suspend` sì, e il suo risultato era ignorato. Con `playFrom` succedeva anche per i passi
  prima della label.
- **Effetto**: due chiamate per ogni `play()` invece di una. Una callback con uno stato, come `suspend(() => isFirstTime)`,
  consumava la prima chiamata nel percorso immediato e la timeline non si sospendeva mai.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). Nel percorso immediato il passo non fa nulla, come `add` e
  `addAsync`: la callback è chiamata una volta ogni volta che la timeline arriva al passo.
- **Doc**: `async-timeline.json` (`suspend`).
- **Test**: `async-timeline.shared.js` → "callback di suspend chiamata solo quando il passo è raggiunto" (tutti i metodi
  `play*`, con e senza `freeMode`), "suspend con callback vera solo la prima volta" (60 e 120Hz). Rossi sul codice
  precedente, verdi ora.

### 121. Async timeline: senza `inheritProps`, `goTo` e `goFrom` riportano il tween ai dati iniziali — **corretto**

- **Dove**: `async-timeline.js`, `goTo` e `goFrom`.
- **Cosa**: calcolavano i valori ereditati anche con `inheritProps: false` e poi li scartavano. Il calcolo muove il tween
  e lo riporta ai dati iniziali (INCOERENZA 46). `set` e `goFromTo` lo facevano solo con `inheritProps`.
- **Effetto**: con `inheritProps: false`, aggiungere un `goTo` a un tween fermo a 70 lo riportava a 0 e fermava un tween
  in corsa; un `set` o un `goFromTo` no.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). Senza `inheritProps` nessun passo tocca il tween
  (`#getInheritedValues`). Con `inheritProps`, il default, resta la regola della INCOERENZA 46.
- **Doc**: `async-timeline.json`, nota "Define first, then animate".
- **Test**: `async-timeline.shared.js` → "inheritProps false: aggiungere un … non tocca il tween, né fermo né in corsa"
  (60 e 120Hz). `goTo` e `goFrom` rossi sul codice precedente, verdi ora.

### 122. Async timeline: `playReverse()` e poi `stop()`, un `onLoopEnd` a timeline ferma — **corretto**

- **Dove**: `async-timeline.js`, `#setTweenToEndAndRepeat`.
- **Cosa**: finito il percorso immediato, `playReverse` porta i tween alla fine con un `set` e poi chiama `#onRepeat`.
  In mezzo passano 2 microtask: uno `stop()` in quel momento trovava i tween già fermi, e nessuno controllava che la
  corsa fosse ancora in atto. `play` lo controllava già.
- **Effetto**: un `onLoopEnd` dopo lo `stop()`, con direzione `none`.
- **Esito** (2026-12-26): **corretto** (decisione dell'utente). Stesso controllo di `play` (`#isSessionActive`).
- **Test**: `async-timeline.shared.js` → "stop() a ogni microtask dei primi frame, nessuna callback dopo" (tutti i metodi
  `play*`, 60 e 120Hz). `playReverse` rosso sul codice precedente, verde ora.

### 123. Async timeline: `playReverse()` o `stop()` dentro `onLoopEnd`, la corsa chiusa va avanti — **corretto**

- **Dove**: `async-timeline.js`, `#onRepeat`.
- **Cosa**: dopo le callback di `onLoopEnd`, `#onRepeat` proseguiva sempre: passava al giro successivo e con `yoyo`
  invertiva la lista dei passi. Se una callback aveva chiamato `stop()`, o `playReverse()` che ferma subito la corsa in
  atto, lo faceva su una timeline già ferma.
- **Effetto** (`repeat: 3`):
    - `playReverse()`: un `onLoopEnd` in più alla partenza e un giro visibile in meno. Con `yoyo` il primo giro andava in
      avanti invece che all'indietro.
    - `stop()` con `yoyo`: la lista restava invertita fino al `play()` successivo. Un passo aggiunto intanto finiva
      all'inizio invece che alla fine.
    - `play`, `playFrom` e `playFromReverse` non avevano il problema: fermano la corsa in atto solo dopo l'attesa degli
      fps.
- **Esito** (2026-12-27): **corretto** (decisione dell'utente). Dopo le callback `#onRepeat` esce se la corsa non è più in
  atto (`#isSessionActive`).
- **Confronto**: su 84 timeline casuali (gruppi, ritardi, time tween, spring e lerp, 60 e 120Hz) un `playReverse()`
  chiamato da un `onLoopEnd` dà la stessa sequenza di uno chiamato a timeline ferma. Sul codice precedente le 8 provate
  sono tutte diverse.
- **Test**: `async-timeline.shared.js` → "playReverse() dentro onLoopEnd…" (con e senza `freeMode`), "stop() dentro
  onLoopEnd con yoyo…" (60 e 120Hz). Rossi sul codice precedente, verdi ora.

### 124. Async timeline: `playFrom` con una label inesistente, la timeline resta attiva — **corretto**

- **Dove**: `async-timeline.js`, `#playFromLabel`.
- **Cosa**: la label era cercata alla fine del percorso immediato, quando i tween erano già ai valori finali. Se mancava
  c'era il warning e la Promise era rifiutata, ma la corsa non veniva chiusa.
- **Effetto** (`playFrom` e `playFromReverse`): `isActive()` restava `true` fino a uno `stop()` o a un nuovo `play*()`, e
  i tween restavano ai valori finali.
- **Esito** (2026-12-27): **corretto** (decisione dell'utente). La label è cercata prima del percorso immediato: stesso
  warning e stesso rifiuto, ma la timeline è ferma e i tween non si muovono. Una corsa in atto viene fermata, come con
  ogni `play*()`. `playLabelIsValid` restituisce un booleano, come gli altri controlli dello stesso file.
- **Doc**: `async-timeline.json` (`playFrom`).
- **Test**: `async-timeline.shared.js` → "… con label inesistente: warning, Promise rifiutata, timeline ferma, tween non
  mossi" (con e senza `freeMode`), "… con label inesistente durante una corsa…" (60 e 120Hz). Rossi sul codice
  precedente, verdi ora.

## MobJs — base

### 13. `freezeProp` non blocca `setState`/`updateState` con chiave proxi né la scrittura diretta sul proxi — **corretto**

- **Dove**: `src/js/mob/mob-js/component/index.js`, `setState`/`updateState`; `freezedPros` in `componentMap`.
- **Cosa**: `freezeProp`/`unFreezeProp` registrano la chiave estratta (`MobDetectBindKey.extractkeyFromProp(prop)`),
  ma `setState`/`updateState` controllano `getFreezePropStatus({ id, prop })` con `prop` **prima** dell'estrazione:
  con chiave proxi (`() => proxi.counter`) `prop` è una funzione, `freezedPros.includes(fn)` è falso. La scrittura
  diretta (`proxi.counter = 1`) passa dallo store e non vede `freezedPros` (stato del componente in `componentMap`).
- **Effetto**: la doc ("temporarily blocking all modifications attempted") vale solo per `setState`/`updateState` con
  chiave stringa. Con chiave proxi, che la doc presenta come equivalente, e con il proxi, che è la via consigliata
  per scrivere lo stato, la prop congelata cambia e i watcher scattano.
- **Uso interno**: `invalidate` usa `freezePropById`/`unFreezePropById` sulle prop osservate durante il render
  (`inizialize-invalidate-watch.js`): una scrittura via proxi in quella finestra non è bloccata.
- **Test**: `test/browser/mob-js/state.test.js` → "freezeProp blocca setState/updateState con chiave proxi", "freezeProp
  blocca la scrittura diretta sul proxi" (`todo`).
- **Correzione candidata**: in `setState`/`updateState` estrarre la chiave prima del controllo. Per il proxi serve un
  punto di aggancio nello store (es. un validatore/guard per prop impostato dal componente): da decidere.
- **Esito** (2026-12-10): **corretto** (decisione dell'utente: bloccare anche il proxi).
    - `component/index.js`: `setState`/`updateState` estraggono la chiave prima del controllo del freeze.
    - Store di MobCore: insieme `frozenProp` nello stato dell'istanza (`frozen-prop.js`), metodi `freezeProp`/
      `unFreezeProp`; `storeSetEntryPoint` salta in silenzio le prop congelate (`set`, `update` senza chiamare la
      funzione, proxi: la trap restituisce `true`, nessun `TypeError`). `emit` e `quickSetProp` non toccati.
    - MobJs: `freezePropById`/`unFreezePropById` aggiornano anche lo store del componente. Effetto collaterale voluto:
      durante il render di repeat/invalidate anche le scritture via proxi sulla prop osservata sono saltate (prima
      invalidate le applicava allo stato senza ridisegnare: stato e DOM disallineati).
    - Test: `test/node/mob-core/store/frozen-prop.test.js` (4), i due `todo` di `state.test.js` ora test normali (+
      nessun watch/warning). Rossi sul codice precedente. Doc: `freeze-prop.json`, `store/readme.md`.
    - Riassorbimento (2026-12-14, ARCHITETTURA §14 O1): lo store è l'unica fonte del freeze. Rimossi `freezedPros`
      dal record del componente e `getFreezePropStatus` (il controllo in `setState`/`updateState`/`setStateById`/
      `updateStateById` era ridondante: lo store salta già la scrittura). Nuovo `getFrozenProps()` di MobStore, usato
      dall'overlay di debug. Test: `frozen-prop.test.js` (+1).

### 14. `bindEvents`/`delegateEvents`: `event.preventDefault()` nel callback non ha effetto — **voluto, documentato**

- **Dove**: `src/js/mob/mob-js/modules/delegate-events/index.js` (handler delegato) e
  `modules/bind-events/index.js` (`applyBindEvents`).
- **Cosa**: entrambi i moduli eseguono il callback dopo `await tick()` (serializzazione "un evento per tick"). A quel
  punto il dispatch dell'evento è concluso: `preventDefault()` e `stopPropagation()` non hanno più effetto.
- **Effetto**: la doc mostra `event.preventDefault()` negli snippet di entrambi (`bind-events.js`,
  `delegate-events.js`). Nell'app: `search-overlay/header/header.js` (`keyup` con `enter`/`escape`),
  `suggestion-item.js` (`keydown`), `debug-search.js` (`keydown`) chiamano `preventDefault` in callback delegati: senza
  effetto (`header.js` passa anche da `useDebounce`, quindi sarebbe tardivo comunque). Il click su un checkbox o su un link non viene annullato.
- **Test**: `test/browser/mob-js/events.test.js` → "delegateEvents: event.preventDefault() nel callback annulla
  l'azione di default", "bindEvents: …" (`todo`, checkbox).
- **Correzione candidata**: da decidere. Opzioni: chiamare il callback in modo sincrono quando il blocco è libero
  (perde il tick prima del callback); esporre un'opzione/sintassi per `preventDefault` sincrono (es. suffisso
  `:prevent`); oppure documentare che `preventDefault` va fatto con un listener nativo.
- **Esito** (2026-12-10): **comportamento voluto** (decisione dell'utente: doc + app, libreria invariata). Il callback
  resta a fine tick (serializzazione degli eventi).
    - Doc: `bind-events.json`, `delegate-events.json` spiegano che `preventDefault`/`stopPropagation` nel callback non
      hanno effetto e rimandano a un listener nativo su un ref in `onMount`. Tolto `event.preventDefault()` dagli
      snippet `bind-events*.js`, `delegate-events*.js`.
    - App: tolti i `preventDefault` inefficaci da `suggestion-item.js`, `debug-search.js`, `header.js`: comportamento
      invariato (non avevano effetto). Se avessero funzionato, in `suggestion-item.js` (`keydown` su ogni tasto)
      avrebbero bloccato Tab e il click nativo da Invio.
    - Test (`events.test.js`): i due `todo` ora fissano il comportamento (checkbox selezionato); nuovo test
      "alternativa documentata: listener nativo su un ref, preventDefault funziona".

## MobJs — struttura, memoria, router

### 15. Slot: `getParentId`/`getChildren`/`watchParent` usano il componente che contiene lo slot, `bindProps` quello che dichiara il figlio — **voluto, documentato**

- **Dove**: `src/js/mob/mob-js/parse/steps/get-params-from-web-component.js` (`parentId` da
  `getParentIdFromWeakElementMap`, cioè dalla posizione nel DOM al momento del parse, dopo lo spostamento nello
  slot); `modules/bind-props` usa invece il `parentId` del componente che ha creato il modulo.
- **Cosa**: un figlio dichiarato da `Root` dentro `{ component: Layout, content: [{ component: Child, slotPosition }] }`
  finisce nello slot di `Layout`. Per `bindProps` (e per il `bindText` nello slot mostrato dalla doc) il padre è
  `Root`; per `getParentId`, `getChildren` di `Root` e `watchParent` il padre è `Layout`.
- **Effetto**: `watchParent` nel figlio osserva lo stato di `Layout` (di solito la prop non esiste: nessun callback,
  nessun warning); `getChildren` di `Root` non elenca i figli messi negli slot. La doc di `watchParent` dice di
  abbinarlo a `bindProps`, che punta all'altro componente. Nell'app nessun uso di `watchParent`, `getParentId`,
  `getChildren`: impatto attuale nullo. Da valutare anche `getTree` (oggi coerente con `getParentId`).
- **Test**: `test/browser/mob-js/structure.test.js` → "slot: getParentId del figlio è il componente che lo dichiara",
  "slot: getChildren del componente che dichiara include i figli messi negli slot", "slot: watchParent osserva il
  componente che dichiara" (`todo`). "slot: oggi il padre è il componente che contiene lo slot" fissa il
  comportamento attuale: va tolto o invertito con la decisione.
- **Correzione candidata**: da decidere quale padre è quello giusto. Se il dichiarante: registrare il `parentId` del
  componente che crea il nodo (come fa `bindProps`) prima dello spostamento nello slot. Se il contenitore: documentarlo
  e far puntare `bindProps`/`watchParent` allo stesso componente.
- **Esito** (2026-12-10): **comportamento voluto** (decisione dell'utente, libreria invariata). La relazione
  padre/figlio segue il DOM ed è usata dalla libreria: `removeAndDestroyById` distrugge i figli dalla mappa `child`
  (con il padre spostato sul dichiarante, distruggere il solo contenitore lascerebbe il figlio nelle mappe) e
  `compareIdOrParentIdRecursive` risale i `parentId` (la catena dichiarante → contenitore → figlio arriva comunque al
  dichiarante). `bindProps`/`staticProps` restano del dichiarante (provenienza dei dati). Nell'app nessun uso di
  `getParentId`/`getChildren`/`watchParent`; `getTree` solo nel pannello di debug. Doc: nota sugli slot in
  `get-parent-id.json`, `get-children.json`, `watch-parent.json`, `slot.json`. Test: i 3 `todo` sostituiti da test
  che fissano il comportamento (padre = contenitore, `getChildren`/`getTree`, `watchParent` sul contenitore) e da
  "slot: distruggere il solo contenitore distrugge i figli negli slot, senza residui".

### 16. `loadUrl` verso l'hash corrente lascia parametri e `skipTransition` alla navigazione successiva — **corretto**

- **Dove**: `src/js/mob/mob-js/route/router.js`, `loadUrl` e `parseUrlHash`.
- **Cosa**: `loadUrl` imposta `currentParamsFromLoadUrl` (anche `''` senza parametri) e `currentSkipTransition`, poi
  assegna `location.hash`. Se l'hash non cambia non c'è `hashchange`: `parseUrlHash` non gira e i due valori restano
  impostati. Alla navigazione successiva da link o da storia, `getParams(currentParamsFromLoadUrl ?? search)` usa la
  stringa vuota rimasta (non è nullish) invece dei parametri dell'URL, e `skipTransition` vale quello della chiamata
  precedente.
- **Effetto**: dopo un `loadUrl` verso la rotta corrente (es. il logo dell'header, `header.js`:
  `loadUrl({ url: 'home' })` stando già in home), il primo link `<a href="#rotta?x=1">` carica la rotta senza
  parametri (`getActiveParams()` → `{}`). Con `skipTransition: true` la transizione della navigazione successiva viene
  saltata.
- **Test**: `test/browser/mob-js/router.test.js` → "loadUrl verso la rotta corrente: nessuna navigazione", "… non lascia
  parametri/skipTransition al link successivo", "… non lascia parametri alla navigazione storica (indietro)".
- **Correzione candidata**: in `loadUrl`, se l'hash risultante è uguale a `location.hash` non impostare i due valori
  (o azzerarli); in alternativa azzerarli all'inizio di ogni `hashchange` non generato da `loadUrl`.
- **Esito** (2026-12-10): **corretto** (`router.js`, `loadUrl`). Dopo l'assegnazione di `location.hash`, se il valore
  letto è uguale a quello precedente (nessun `hashchange` in arrivo) `currentParamsFromLoadUrl` e
  `currentSkipTransition` vengono azzerati. Il confronto prima/dopo l'assegnazione regge anche i caratteri codificati.
  `loadUrl` verso la rotta corrente resta senza effetto. I due test nuovi erano rossi sul codice precedente.

### 27. Repeat/invalidate annidato direttamente nella root dell'item del repeat esterno: non distrutto alla rimozione dell'item — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/common-repeat-invalidate.js`, `getRepeatOrInvalidateInsideElement`, condizione
  `moduleParentElement !== currentModuleParent`; chiamato da `destroyNestedRepeat`/`destroyNestedInvalidate` in
  `repeater/update/add-with-key.js` e `add-without-key.js` con l'elemento dell'item rimosso.
- **Cosa**: il contenitore di un repeat/invalidate è l'elemento che lo contiene. Se il modulo interno è il contenuto
  diretto della root dell'item (`htmlObject({ className: 'group', content: repeat({ … }) })`), il suo contenitore
  **è** l'elemento dell'item: la condizione `!==` lo esclude e il modulo non viene distrutto quando l'item viene rimosso.
  Con un wrapper in mezzo (`group > children > repeat`, la forma di `repeat.test.js`) tutto si ripulisce.
  L'esclusione serve al caso dell'invalidate, che distrugge i moduli annidati nel proprio contenitore senza distruggere
  se stesso (`inizialize-invalidate-watch.js`).
- **Effetto**: per ogni item rimosso restano il watcher del modulo interno sullo store del componente, la voce in
  `repeatIdsMap`/`repeatInstancesMap` (o invalidate) e il conteggio dei repeat attivi. Misurato con keyed: 4 gruppi →
  1 gruppo → vuoto, ripetuto: watcher su `children` 2 → 6 → 10, `repeatIdsMap` del componente 3 → 7 → 11. Dal codice
  si libera alla distruzione del componente (`removeRepeaterId`, `destroy` dello store), ma questo non è misurato.
  Riguarda repeat con key e senza key, con repeat o invalidate interno, sia nel ramo dei nodi nativi sia in quello con
  componenti (`repeaterInnerWrap` = root dell'item).
- **Perché solo la distruzione**: l'inizializzazione dei moduli annidati parte dal contenitore del repeat esterno
  (`repeater/watch/index.js`, `inizializeNestedRepeat`/`inizializeNestedInvalidate`), che contiene gli item: il modulo
  interno viene creato e funziona. La distruzione invece parte dall'elemento dell'item rimosso.
- **Test**: `test/browser/mob-js/bind-cleanup.test.js` → "… direttamente nella root dell’item: la rimozione del gruppo
  distrugge il modulo interno", in 5 forme: repeat interno con key e senza key, invalidate interno, componente più repeat
  interno con key e senza key. Non-regressione sulle pagine dell'app: `test/browser/mob-js/matrioska.test.js`
  (`#matrioska-repeat`, `#matrioska-invalidate`: livelli che crescono e calano, `counter`, cambio rotta). Le pagine
  matrioska non hanno la forma della 27 (moduli interni in `div.level--N` dentro `MatrioskaItem`): il test passa anche
  sul codice precedente.
- **Esito** (2026-12-10): **corretto**. `getRepeatOrInvalidateInsideElement` ha l'opzione `includeParentElement`
  (default `false`): include anche il modulo il cui contenitore è `moduleParentElement`. `destroyNestedRepeat` e
  `destroyNestedInvalidate` la inoltrano. La passano a `true` solo le quattro chiamate della rimozione degli item in
  `add-with-key.js`/`add-without-key.js`: l'elemento rimosso è l'item, quindi un modulo che ha l'item come contenitore
  vive dentro l'item e va distrutto. La chiamata dell'invalidate sul proprio contenitore (`inizialize-invalidate-watch.js`)
  resta con l'esclusione, perché non deve distruggere se stesso né un modulo fratello nello stesso contenitore.
  I 5 test sono rossi sul codice precedente (`children: 2 → 6`) e verdi ora. Suite completa verde, typecheck ed eslint
  puliti.

### 28. bindEffect/bindText/bindObject: nodo raccolto dal GC prima del controllo `isConnected`, watcher mai scollegati — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/bind-effetc/index.js:295`, `bind-text/index.js:245`,
  `bind-object/index.js:202` (righe dopo la correzione). Prima:
  `if (ref?.deref() && !ref.deref()?.isConnected) { …unsubscribe… }`.
- **Cosa**: il nodo è tenuto in una `WeakRef`. La condizione scollega i watcher solo se il nodo **esiste ancora** ed è
  staccato. Se il GC lo ha già raccolto, `deref()` è `undefined`, la condizione è falsa e nessun ramo scollega più i
  watcher. Restano nello store del componente che dichiara il bind fino alla sua distruzione: scattano a ogni cambio
  delle prop osservate (comprese quelle del repeat/invalidate, per l'osservazione forzata) e passano da `repeaterTick`,
  `invalidateTick` e (bindText/bindObject) `useNextLoop` → `useFrame` senza fare nulla.
- **Finestra**: dalla rimozione del nodo al controllo. Per bindEffect sono i microtask dopo il tick di repeat/invalidate;
  per bindText/bindObject anche un task e un frame (`useNextLoop` → `useFrame`). Solo un GC **major** la chiude: con
  `gc({ type: 'minor' })` i nodi non vengono raccolti e la pulizia è corretta. Prima della rimozione il nodo è
  trattenuto dalle strutture del repeat: un GC in `afterUpdate` non lo raccoglie. Per un nodo staccato senza che
  nessuna prop osservata cambi (rimozione esterna, non supportata) la finestra non ha limite.
- **Effetto**: raro (serve un GC major in pochi ms), ma permanente: watcher persi per ogni nodo raccolto, fino alla
  distruzione del componente. In una pagina che resta montata a lungo e ridisegna spesso liste grandi possono
  accumularsi. `delegate-events` non ha il problema: filtra con `ref.deref()?.isConnected`, che scarta anche i nodi
  raccolti.
- **Riprodotto** (sonda 2026-12-10, Chrome con `--js-flags=--expose-gc`): repeat con key, 3 → 1 nodi, GC subito dopo
  `MobJs.tick()`: i watcher dei 2 nodi rimossi (`flag`, `label`, `items`) restano anche dopo cambi successivi di
  `flag`/`label`. Con il GC un task dopo restano solo quelli di bindText/bindObject. Con il GC dopo un frame, o senza
  GC, la pulizia è corretta. Sui nodi fuori dal repeat staccati a mano: il nodo trattenuto si scollega, quello raccolto
  no.
- **Test**: `test/browser/mob-js/bind-gc.test.js` → "nodi rimossi dal repeat raccolti dal GC subito dopo il tick di
  MobJs…", "… un task dopo il tick…". Precondizione nel test: i nodi rimossi devono risultare raccolti
  (`WeakRef` del test), altrimenti il test non misurerebbe nulla. Il runner avvia Chrome con `--js-flags=--expose-gc`.
- **Correzione candidata**: `if (!ref?.deref()?.isConnected)` nei tre moduli, cioè scollegare se il nodo è staccato
  **o** raccolto: un nodo raccolto non può tornare nel DOM. Prova provvisoria (poi tolta): i 2 `todo` passano, suite
  browser verde (316 + 2 `todo`), con CPU ×4 ×5 10/10 verdi con la correzione e 0/10 senza.
- **Esito** (2026-12-10): **corretto** (decisione dell'utente). Nei tre moduli la condizione è
  `if (!ref?.deref()?.isConnected)`, con il commento che spiega il caso del nodo raccolto. Test senza `todo`, con un
  controllo in più subito dopo la rimozione (i watcher si scollegano già lì, per l'osservazione forzata di `items`).
  Sul codice precedente entrambi rossi (`items: 4 → 10`, `flag: 1 → 3`, `label: 2 → 6`), ora verdi anche con CPU ×4
  ×5. Suite completa verde (Node 621, browser 318), typecheck ed eslint puliti.

### 62. Repeat nativo con key: `nativeDOMChildren` prende i valori dallo stato grezzo, con key duplicate gli item si perdono — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/action/set/set-repeat-native-dom-children.js`,
  `setRepeaterNativeDOMChildren`: `value: stateByProp[index]`, con `stateByProp = getStateById(id)[observed]`.
- **Cosa**: i figli del contenitore sono costruiti su `currentData`, che con `key` è deduplicato
  (`getUnivoqueByKey`, vince la prima occorrenza). I valori di `nativeDOMChildren` invece vengono dallo stato grezzo
  per posizione. Con key duplicate le due liste non sono allineate: con stato `[r, r2, s]` il DOM è `[R, S]`, ma
  `nativeDOMChildren` è `[{ value: r, el: R }, { value: r2 (key r), el: S }]`. Il nodo di `s` è associato alla key
  `r`.
- **Effetto**: `add-with-key` cerca in `nativeDOMChildren` per `value[key]` sia gli item da rimuovere (per distruggere
  repeat/invalidate/componenti annidati) sia i nodi persistenti da riusare. Al riordino successivo `[s, r]`, `s` non
  trova il suo nodo e sparisce: il DOM mostra solo `R:1`, con l'indice sbagliato. Se l'item rimosso contiene moduli
  annidati, questi non vengono distrutti. Il repeat con componenti sulla stessa lista è corretto (`S,R`). Senza key
  non c'è il problema: `currentData` è lo stato.
- **Trovato** (2026-12-13) dal controllo di coerenza `test/infra/mob-js-modules-check.js`
  (`nativeDOMChildren[1].value ≠ currentData`), già al passo con le duplicate, prima di qualsiasi effetto sul DOM.
- **Test**: `test/browser/mob-js/repeat.test.js` → "nodi nativi con key: dopo una lista con key duplicate il riordino
  conserva tutti gli item".
- **Correzione candidata**: `value: item.currentData[index]` (l'istanza è già letta nella funzione; `getStateById` e
  il parametro `id` non servirebbero più). Prova provvisoria (poi tolta): il `todo` passa, `afterEach` di coerenza
  compreso, e la suite browser di MobJs resta verde (221 pass).
- **Esito** (2026-12-13): **corretto** (decisione dell'utente). `setRepeaterNativeDOMChildren({ repeatId })` legge
  `value` da `currentData[index]`; tolti il parametro `id` (aggiornati i due chiamanti: `get-params-for-component.js`,
  `repeater/watch/index.js`) e l'import di `getStateById`; commento di `nativeDOMChildren` in `repeater/type.d.ts`
  (indice = posizione nel contenitore = indice di `currentData`, valore da `currentData`). Test senza `todo`, con il
  controllo di coerenza subito dopo il passo con le duplicate: sul codice precedente rosso già lì
  (`nativeDOMChildren[1].value {"id":"r","label":"R2"} ≠ currentData {"id":"s","label":"S"}`), ora verde. Suite
  completa verde (Node 1089, browser 369), typecheck ed eslint puliti.

### 63. Repeat annidati: `items` che aggiunge voci e `groups` nello stesso tick, il repeat interno registra due volte lo stesso componente — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/user-component/index.js` (`addUserPlaceholder`, `getFirstUserChildPlaceholder`),
  `src/js/mob/mob-js/web-component/user-component.js` (`connectedCallback` del placeholder),
  `src/js/mob/mob-js/parse/parse-function-while.js`.
- **Cosa**: componente con un repeat esterno con key su `groups` e, in ogni gruppo, repeat interni su `items` dello
  stesso componente. Nello stesso tick `setState('items', …)` che **aggiunge** voci e poi `setState('groups', …)` che
  cambia i gruppi (aggiunta, rimozione o riordino). Il repeat interno **senza key con componenti** di un gruppo già
  esistente ha l'id del componente nuovo due volte in `componentChildren` (es. `[…, "_jcp36vc", "_jcp36vc"]` con 4
  figli nel contenitore e 4 voci in `currentData`). Con l'ordine inverso (prima `groups`, poi `items`), con `items`
  rimescolata o con una rimozione tutto è coerente.
- **Effetto**: ai passi successivi `nativeDOMChildren` di un altro repeat trattiene nodi fuori dal contenitore, e
  `bindProps` del repeat interno riceve `value`/`index` (da `currentRepeaterState`) diversi dal proxi `current`
  (anche `{}`/`-1` di `DEFAULT_CURRENT_REPEATER_STATE`): props del figlio calcolate sulla voce sbagliata.
- **Causa** (verificata con una strumentazione temporanea su `setRepeaterComponentChildren` e `addUserPlaceholder`).
  Non è la prop che si scongela tra due tick (ipotesi iniziale): il freeze tiene, il secondo `setState('items')` è
  scartato come previsto. Il problema è un placeholder rimesso in coda:
    1. il repeat interno di `g1` aggiunge il placeholder del componente nuovo (`addWithoutKey` →
       `addMultipleDOMElement` → `connectedCallback` → `addUserPlaceholder`);
    2. il parse lo prende e lo toglie da `userPlaceholder` (`getFirstUserChildPlaceholder`), lo registra
       (`addComponentToStore` → `setRepeaterComponentChildren`), poi fa `await` della funzione del componente: fino
       a `convertToRealElement` il placeholder resta nel DOM e non è ancora attivo;
    3. intanto il repeat esterno con key (`addWithKey`) re-inserisce i nodi dei gruppi esistenti (anche quelli che
       non cambiano posizione): disconnect + connect del sotto-albero, `connectedCallback` vede ancora un placeholder
       e lo rimette in `userPlaceholder`;
    4. il parse avviato da `updateRepeater` (`emitAsync(MAIN_STORE_PARSER_ASYNC)`) lo prende di nuovo e lo registra
       una seconda volta con lo stesso id.
- **Trovato** (2026-12-13) dalla sequenza casuale `repeat-matrix-fuzz-2.test.js` (seed 20277051, passo #9), ridotto al
  caso minimo.
- **Test**: `test/browser/mob-js/repeat-matrix-nested.test.js`: items (aggiunta) poi groups in aggiunta, rimozione e
  riordino, con key duplicata, con un terzo `setState` scartato dal freeze, più un passo successivo in ogni caso; casi
  di controllo con l'ordine inverso, con rimescolata e con rimozione. Nel fuzz (`runFuzz`) il cambio dei gruppi nei
  passi "stesso tick" va in una posizione casuale tra gli `items`.
- **Esito** (2026-12-13): **corretto** (soluzione semplice richiesta dall'utente). `WeakSet` `consumedPlaceholder` in
  `user-component/index.js`: `getFirstUserChildPlaceholder` vi aggiunge il placeholder che prende, `addUserPlaceholder`
  ignora i placeholder già presi. Uno spostamento prima del parse resta normale (delete al disconnect, add al connect).
  Sul codice precedente 5 casi di `repeat-matrix-nested.test.js` rossi; con la correzione suite completa verde (Node
  1089, browser 677), typecheck ed eslint puliti, più 12 seed di fuzz extra da 60 passi (732 test) verdi.

### 64. Invalidate dentro l'item di un repeat: al re-render i componenti nuovi perdono il contesto del repeat, il repeat perde l'item — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/invalidate/action/initialize/inizialize-invalidate-watch.js` (re-render),
  `src/js/mob/mob-js/modules/repeater/update/utils.js` (`setRepeatAttribute` chiamato solo dal render del repeat),
  `src/js/mob/mob-js/modules/repeater/update/add-with-key.js` (`getElementsByKeyAndRepeatId`, `getRepeaterInnerWrap`).
- **Cosa**: repeat su `items` il cui item contiene un invalidate su un'altra prop (`mode`) con dentro un componente.
  Al primo render l'invalidate gira dentro il render del repeat e il componente riceve gli attributi del repeat (id,
  valore, indice, key). Quando cambia solo `mode` l'invalidate si ricostruisce da solo: i componenti nuovi nascono
  senza attributi, quindi senza `currentRepeaterState`, `componentRepeatId`, `repeaterInnerWrap` e `key`.
- **Effetto**: `bindProps`/`bindEvents` dei componenti nuovi ricevono `{}`/`-1` (`DEFAULT_CURRENT_REPEATER_STATE`)
  invece di value/index della voce (il proxi `current` è giusto). Se erano gli unici componenti dell'item, il repeat
  ha 0 `componentChildren` e 0 `nativeDOMChildren`: al cambio successivo della lista (riordino, rimozione) righe perse
  o spostate male, invalidate staccati dal DOM e componenti mai distrutti. Basta un solo `setState('mode')`, non
  serve lo stesso tick. Invalidate → repeat e repeat → invalidate con soli nodi nativi sono corretti.
- **Trovato** (2026-12-13) da `repeat-invalidate-fuzz-1.test.js` (seed 37488, passo #3), ridotto al caso minimo
  (repeat con key → riga nativa → invalidate su `mode` → componente con `bindProps`).
- **Test**: `test/browser/mob-js/repeat-invalidate-nested.test.js` (passi deterministici: solo `mode`, poi riordino,
  rimozione e aggiunta, `mode` e `items` nello stesso tick nei due ordini, `mode` e gruppi, svuota e ripopola) e
  `repeat-invalidate-fuzz-{1,2,3}.test.js` (80 passi per seed).
- **Correzione**: il repeat, quando renderizza un item, dà agli invalidate del render il contesto dell'item
  (`setInvalidateRepeatContext`, nuovo in `invalidate/action/set/`, chiamato accanto a `setRepeatAttribute` nei tre
  render di `repeater/update/utils.js`): `repeatContext` in `invalidateInstancesMap` = id del repeat, stato
  osservato, nome della key e proxi `current` dell'item, cioè solo ciò che non cambia per la vita dell'item. Al
  re-render l'invalidate legge valore e indice dal proxi (sempre aggiornati, la stessa fonte del render) e, prima
  dell'inserimento, applica `setRepeatAttribute` ai placeholder del nuovo render; poi passa lo stesso contesto agli
  invalidate creati dal proprio render (invalidate annidati: nascono fuori dal render del repeat). Come per
  `setRepeatAttribute` vale il primo contesto assegnato: con repeat annidati è quello del repeat più interno.
  Prima versione (sostituita lo stesso giorno, proposta dell'utente): l'invalidate cercava l'item nel DOM a ogni
  re-render (`getRepeatItemContext`: repeat più interno dello scope il cui contenitore contiene l'invalidate, indice
  = posizione della radice dell'item). Funzionava, ma ricavava la relazione con un'euristica e un giro su
  `repeatInstancesMap` a ogni re-render.
- **Esito** (2026-12-13): **corretto** (confermato dall'utente: il repeat assegna il contesto ai componenti solo quando li crea o li aggiorna, l'invalidate che si ricostruisce da solo deve riapplicarlo se è dentro un item; con repeat annidati il problema non c'è, i componenti appartengono sempre al repeat più interno). Senza la correzione 6 test su 7 di
  `repeat-invalidate-nested.test.js` rossi e il fuzz rosso dal passo #3; con la correzione suite completa verde
  (Node 1089, browser 927), typecheck ed eslint puliti. Con la versione a contesto salvato: rosso senza il
  contesto dal repeat (fuzz dal passo #3) e, senza il passaggio agli invalidate annidati, rosso solo sull'invalidate
  annidato; con entrambi suite completa verde.

### 65. Rimozione di un item di repeat con un componente proprio: i componenti dei moduli annidati non vengono distrutti — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/update/add-with-key.js`, `add-without-key.js` (rimozione degli item
  tracciati per componenti), `src/js/mob/mob-js/modules/repeater/watch/index.js` (`clean: true`).
- **Cosa**: item di repeat con un componente proprio e, nello stesso item, un repeat o un invalidate con componenti.
  Con un componente nell'item il repeat lo traccia per componenti e alla rimozione distruggeva solo quelli
  (`removeAndDestroyById` sui `componentChildren` dell'item). `destroyNestedRepeat`/`destroyNestedInvalidate` tolgono
  solo le istanze dei moduli, non i componenti; i componenti dei moduli annidati non sono figli di quelli dell'item
  (lo scope è il componente che dichiara il repeat). Il percorso nativo (item senza componenti) chiamava già
  `destroyComponentInsideNodeById` sul nodo ed era corretto. Con `clean: true` il watch distruggeva solo i
  `componentChildren` e svuotava il contenitore, senza toccare moduli e componenti annidati.
- **Effetto**: componenti in `componentMap` con l'elemento staccato dal DOM (memoria, watcher dei bind ancora attivi),
  repeat annidati e invalidate non distrutti; con `clean` anche un figlio in più nel contenitore. Con key, senza key e
  con `clean`, per repeat e invalidate annidati.
- **Trovato** (2026-12-13) da `repeat-invalidate-fuzz-3.test.js` (seed 49790, passo #12: rimozione di un gruppo) dopo
  l'aggiunta di `ChildList` dentro l'item dei gruppi, accanto all'invalidate con i repeat. Ridotto al caso minimo:
  item nativo con un repeat di componenti e un componente qualsiasi.
- **Test**: `test/browser/mob-js/repeat-nested-destroy.test.js` (con key, senza key, `clean` × repeat o invalidate
  annidato: rimozione in mezzo e in coda, sostituzione, dopo un aggiornamento dei moduli annidati, svuota e ripopola)
  e `repeat-invalidate-fuzz-*.test.js`.
- **Correzione**: dopo i componenti propri dell'item, `destroyComponentInsideNodeById({ id, container })` sul
  wrapper dell'item (`add-with-key`, `add-without-key`), come nel percorso nativo; con `clean`, prima di svuotare il
  contenitore, `destroyNestedInvalidate`, `destroyNestedRepeat` e `destroyComponentInsideNodeById` sul contenitore.
- **Esito** (2026-12-13): **corretto**. Senza la correzione `repeat-nested-destroy.test.js` e il fuzz rossi (217
  fallimenti); con la correzione suite completa verde (Node 1089, browser 933), typecheck ed eslint puliti, più 12 seed
  di fuzz extra da 80 passi (972 test) verdi.

### 66. Invalidate dentro l'item che osserva la stessa prop del repeat: con `beforeUpdate` asincrono legge i dati vecchi — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/invalidate/action/initialize/inizialize-invalidate-watch.js`.
- **Cosa**: repeat su `items` con un `beforeUpdate` asincrono e, nell'item, un invalidate su `items` che legge il
  proxi `current`. Il proxi legge `currentData` del repeat, aggiornato solo dopo il `beforeUpdate` del repeat. Se il
  `beforeUpdate` dell'invalidate finisce prima, l'invalidate si ricostruisce con valore e indice vecchi e non si
  aggiorna più. I moduli bind (`bindProps`, `bindText`, `bindObject`, `bindEffect`) non hanno il problema perché
  aspettano `repeaterTick()` prima di leggere.
- **Effetto**: contenuto dell'invalidate fermo alla lista precedente (valore o indice di un'altra voce), con key e
  senza key.
- **Trovato** (2026-12-13) da `repeat-invalidate-hooks-fuzz-*.test.js` (attese diverse a rotazione nei
  `beforeUpdate`).
- **Test**: `test/browser/mob-js/repeat-async-update.test.js` ("66: …") e `repeat-invalidate-hooks-fuzz-*.test.js`.
- **Correzione**: un invalidate con `repeatContext` (dentro un item, INCOERENZA 64) aspetta `repeaterTick()` dopo il
  proprio `beforeUpdate`, come i moduli bind. Gli altri invalidate non cambiano. La coda dei repeat non aspetta mai
  quella degli invalidate, quindi non c'è deadlock.
- **Esito** (2026-12-13): **corretto**. Senza la correzione il test deterministico e il fuzz con hook sono rossi (87
  fallimenti su 156); con la correzione sono verdi.

### 67. Repeat o invalidate creato dal render di un repeat: un cambio della prop osservata prima dell'inizializzazione va perso — **corretto**

- **Dove**: `src/js/mob/mob-js/parse/steps/get-params-for-component.js` (creazione dei moduli),
  `modules/repeater/watch/index.js`, `modules/repeater/action/initialize/inizialize-repeat-watch.js`,
  `modules/invalidate/action/initialize/inizialize-invalidate-watch.js`.
- **Cosa**: un modulo fa il primo render subito, ma attacca il watch solo a fine parse (`initializeModule`). Un
  `setState` della prop osservata in quella finestra non trova il watch e va perso. Casi:
    - riga nuova di un repeat con un invalidate su `mode`: `setState('items')`, poi `setState('mode')` dopo un microtask
      o un task, e la riga nuova resta col modo vecchio;
    - gruppo nuovo di un repeat con un repeat interno su `items`: `setState('groups')`, poi `setState('items')` dopo un
      microtask, e il repeat interno del gruppo nuovo resta con la lista vecchia.
      Nello stesso tick sincrono il caso del repeat è corretto: il render avviene dopo entrambi i `setState` (vedi la 63).
- **Effetto**: DOM fermo allo stato del primo render finché la prop non cambia di nuovo. Non dipende da
  `beforeUpdate`.
- **Trovato** (2026-12-13) da `repeat-invalidate-hooks-fuzz-*.test.js` con l'aggiornamento tardivo (seconda prop
  impostata un task dopo, mentre i moduli aspettano), poi ridotto senza alcun hook.
- **Test**: `test/browser/mob-js/repeat-async-update.test.js` ("67: …", con un microtask o un task tra i due
  `setState`) e `repeat-invalidate-hooks-fuzz-*.test.js`.
- **Correzione**: alla creazione il modulo salva lo stato osservato dal primo render (riferimento dello store:
  `getState()` non copia). In `initializeModule` lo confronta con lo stato attuale e, appena attaccato il watch,
  esegue l'aggiornamento perso:
    - repeat: `missedUpdate = { current, previous }`, con il callback del watch estratto in `onUpdate`;
    - invalidate: `missedProps`, con un solo rebuild che copre tutte le prop osservate.
- **Esito** (2026-12-13): **corretto**. Senza la correzione il test deterministico è rosso (3 casi su 4); con la
  correzione la suite completa è verde (Node 1089, browser 1096), typecheck ed eslint puliti, più 12 seed extra del
  fuzz con hook da 50 passi (612 test) verdi.

### 68. Moduli bind in una riga nuova di repeat: un cambio di stato prima dei watcher va perso — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/bind-text/index.js`, `bind-object/index.js`, `bind-props/index.js`,
  `src/js/mob/mob-js/parse/steps/get-params-for-component.js`.
- **Cosa**: stessa finestra della 67, nei moduli bind. Il render della riga calcola il valore iniziale (`bindText`,
  `bindObject`) o applica i props (`bindProps`, `applyBindProps` con `inizilizeWatcher: false`), ma i watcher
  nascono solo a fine parse (`switchBindTextMap`, `switchBindObjectMap`, `applyBindProps` con
  `inizilizeWatcher: true`). Un `setState` in mezzo va perso. Il render delle righe nuove può avvenire in modo
  sincrono dentro `setState('items')`, quindi basta `setState('items')` seguito subito da `setState('mode')`, nello
  stesso tick sincrono: è il pattern più comune.
- **Effetto**: righe nuove con il valore precedente finché la prop non cambia di nuovo, con key e senza key.
  `bindEffect` applica il valore quando crea i watcher (legge lo stato attuale) ed era già corretto.
- **Trovato** (2026-12-13) verificando l'ipotesi nata dalla 67.
- **Test**: `test/browser/mob-js/repeat-bind-missed-update.test.js` (righe con key e senza key; tra i due `setState`:
  niente, un microtask, un task, un frame; controlla `bindText`, `bindObject`, `bindProps` e `bindEffect`).
  `invalidate-bind-missed-update.test.js`: stessi moduli nel contenuto ricostruito da un invalidate, con il
  `setState` lanciato dal render dell'invalidate (sincrono, microtask, task): la correzione sta nei moduli bind, quindi
  vale per qualunque contenuto creato durante un parse. Senza la correzione 2 casi su 3 rossi (`bindProps` nel caso
  sincrono era già corretto: il cambio arriva prima dell'applicazione iniziale).
- **Correzione**: come nella 67, il callback del watcher è estratto in `onUpdate` ed eseguito una volta quando nasce
  il watcher, se lo stato è cambiato dal render:
    - `bindText`, `bindObject`: salvano l'output del primo render (`initialRender`) e lo confrontano con `render()`;
    - `bindProps`: all'applicazione iniziale salva nella voce di `bindPropsMap` i riferimenti dello stato del padre per
      le prop osservate (`initialState`, pulito con la voce) e li confronta con quelli attuali.
- **Esito** (2026-12-13): **corretto**. Senza la correzione il test è rosso (6 casi su 12: nello stesso tick e con un
  microtask; con un task o un frame il parse è già finito); con la correzione la suite completa è verde (Node 1089,
  browser 1108), typecheck ed eslint puliti.

### 69. Repeat con key: un `emit` durante il `beforeUpdate` avvia un secondo aggiornamento in parallelo, il DOM perde le righe — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/watch/index.js` (`onUpdate`, guardia `activeRepeatMap`).
- **Cosa**: la guardia controllava `getActiveRepeater` prima di `await beforeUpdate()` e registrava `addActiveRepeat`
  dopo. Il freeze blocca le scritture ma non `emit`: un `emit` sulla prop osservata mentre il primo aggiornamento
  aspetta il `beforeUpdate` passava il controllo e avviava un secondo `onUpdate`. Le due esecuzioni di
  `updateRepeater` si sovrapponevano. Il ramo "già in corso", quando scattava, scongelava la prop dell'aggiornamento
  in corso e ripristinava lo stato con `setState(previous, { emit: false })`.
- **Effetto**: con key, quando i due `beforeUpdate` finiscono nello stesso millisecondo il DOM perde le righe (stato e
  `currentData` giusti, DOM vuoto o parziale). Riprodotto con `emit` sincrono o dopo un task; in una sequenza casuale
  di `setState`/`emit` 5 passi incoerenti su 12. Senza key nessuna incoerenza.
- **Trovato** (2026-12-14) analizzando ARCHITETTURA §14 O6 con sonde nel browser.
- **Test**: `test/browser/mob-js/repeat-concurrent-update.test.js` → "69: emit durante beforeUpdate…", "69/70:
  sequenza casuale…". Rossi sul codice precedente.
- **Correzione**: controllo e `addActiveRepeat` insieme all'inizio di `onUpdate`, prima di qualunque `await`; il
  secondo avvio esce senza toccare code né freeze. `removeActiveRepeat` anche nell'uscita "repeat distrutto". Tolto il
  ripristino dello stato (con il freeze contato della 70 non può arrivare una scrittura; con `emit` il valore è lo
  stesso) e il parametro `setState` di `watchRepeat`/`inizializeRepeatWatch`.
- **Esito** (2026-12-14): **corretto**. Valutato e scartato il blocco di `emit` sulle prop congelate in MobStore: il
  freeze blocca le scritture, non le reazioni (decisione dell'utente).

### 70. Freeze come flag per prop: il primo modulo che finisce scongela la prop per tutti — **corretto**

- **Dove**: `src/js/mob/mob-js/component/action/freeze.js`, `parse/steps/get-params-for-component.js`
  (`freezeProp`/`unFreezeProp`).
- **Cosa**: `freezePropById`/`unFreezePropById` chiamavano `freezeProp`/`unFreezeProp` dello store, un `Set` di prop.
  Con più moduli sulla stessa prop (repeat + invalidate, due repeat) il primo che finiva scongelava la prop anche per
  gli altri. Lo stesso valeva per il `freezeProp` dell'utente: la fine di un aggiornamento lo cancellava, e un
  `unFreezeProp` durante un aggiornamento toglieva il freeze del modulo.
- **Effetto**: con un invalidate veloce e un repeat lento sulla stessa prop, dopo pochi millisecondi la prop era libera
  mentre il repeat era ancora nel `beforeUpdate`: un `setState` passava, contro la regola documentata "nello stesso
  tick vince il primo cambio", e avviava un secondo aggiornamento in parallelo (vedi 69).
- **Trovato** (2026-12-14) insieme alla 69.
- **Test**: `repeat-concurrent-update.test.js` → "70: invalidate veloce sulla stessa prop…", "70: freezeProp
  dell'utente resta attivo…", "70: unFreezeProp dell'utente durante un aggiornamento…", "a code ferme…". Rossi sul
  codice precedente.
- **Correzione**: MobJs tiene per ogni store (WeakMap) un contatore per prop dei moduli in aggiornamento e, a parte,
  il blocco dell'utente (`setUserFreezeById`, flag: una `unFreezeProp` basta anche dopo più `freezeProp`). Lo store
  viene congelato finché il contatore è maggiore di zero o l'utente tiene la prop. MobStore invariato.
- **Esito** (2026-12-14): **corretto**. Doc: `freeze-prop.json`, `unfreeze-prop.json`, ARCHITETTURA §7.3.

### 71. Code `repeaterTick`/`invalidateTick` limitate a 1000: falso "infinite watch loop" con liste lunghe — **corretto**

- **Dove**: `src/js/mob/mob-js/queque/tick-repeater.js`, `tick-invalidate.js` (`maxQueuqueSize`).
- **Cosa**: le tre code erano copie della stessa implementazione con limiti diversi. `tick` è passato da 1000 a 100.000
  (`d5779b341`, `322fbff5c` "global tick need higher maxQuequeSize"); `repeaterTick` e `invalidateTick` erano rimaste
  a 1000. Una lista con più di 1000 righe e un repeat o un invalidate per riga sulla stessa prop mette in coda un
  aggiornamento per riga con un solo `setState`.
- **Effetto**: warning "maximum queue size reached (1000). Likely an infinite watch loop" senza nessun loop, e coda
  svuotata: `repeaterTick()`/`invalidateTick()` si risolvono prima che gli aggiornamenti finiscano (i moduli bind che
  li attendono possono leggere un DOM non ancora aggiornato). Riprodotto con 1001 righe; il DOM finale resta corretto.
- **Trovato** (2026-12-14) analizzando ARCHITETTURA §14 O7 (tre code identiche).
- **Test**: `test/browser/mob-js/tick-queue-limit.test.js` → "1001 invalidate…", "1001 repeat…". Rossi sul codice
  precedente.
- **Correzione**: implementazione unica `createTickQueue({ name, maxSize })` (`queque/create-tick-queue.js`), limite
  100.000 per tutte e tre (decisione dell'utente). I tre file esportano gli stessi nomi di prima.
- **Esito** (2026-12-14): **corretto**. Doc: `queque/readme.md`, ARCHITETTURA §7.1.

### 72. Componente che restituisce `''` o solo testo: il parse si interrompe, fratelli senza onMount o mai creati — **corretto**

- **Dove**: `src/js/mob/mob-js/parse/parse-function-while.js` (`if (!newElement) return;`).
- **Cosa**: `convertToRealElement` non trova un elemento (`template.content.firstElementChild` è `null`) e restituisce
  `undefined`; il parse faceva `return`, saltando la fase finale per tutti i componenti già creati e lasciando i
  segnaposto successivi.
- **Effetto**: con `[A][X][B]` A resta senza onMount e il suo invalidate non è mai inizializzato (non reagisce più), B
  resta un segnaposto nel DOM per sempre, il record di X resta in `componentMap`, `onMountCallbackMap` cresce a ogni
  occorrenza. Nessun warning.
- **Trovato** (2026-12-14) analizzando ARCHITETTURA §14 O8.
- **Test**: `test/browser/mob-js/parse-skip-component.test.js` → "72: componente che restituisce ''…", "72: …solo
  testo…". Rossi sul codice precedente.
- **Correzione**: si salta solo il componente: warning `component <tag> must return an element`, `removeAndDestroyById`
  del suo record, poi il segnaposto successivo (`getNextPlaceholder`). Un componente deve restituire un elemento
  (decisione dell'utente: `''` è un errore, non un render vuoto).
- **Esito** (2026-12-14): **corretto**. Doc: `component.json`, ARCHITETTURA §3.2.

### 73. Componente distrutto o rimosso durante l'await della funzione-componente: parse interrotto, mappe di passaggio sporche — **corretto**

- **Dove**: `parse/parse-function-while.js` (uscita anticipata, fase finale),
  `component/action/remove-and-destroy/remove-and-destroy-by-id.js`, `modules/*/action/remove/remove-*-id.js`,
  `component/action/remove-and-destroy/remove-orphan-temp-ids.js`.
- **Cosa**: il segnaposto esce dal DOM mentre la funzione-componente async aspetta (componente distrutto da un modulo
  esterno, perché `removeAndDestroyById` rimuove il segnaposto che è ancora il suo `element`, o rimosso dal codice
  utente). Stessa uscita della 72. Il destroy non toglieva la callback `onMount` mai chiamata
  (`removeOnMountCallbackReference` esisteva senza chiamanti) né l'host dei moduli mai inizializzati.
- **Effetto**: se il segnaposto è rimosso dall'utente, come nella 72 (fratelli senza onMount o mai creati). Se il
  contenitore è ricostruito da un invalidate esterno, DOM e `componentMap` giusti ma residui permanenti in
  `onMountCallbackMap` (con le closure del componente), `invalidateIdHostMap`, e `currentRepeaterValueMap` per gli
  item mai creati.
- **Trovato** (2026-12-14) insieme alla 72.
- **Test**: `parse-skip-component.test.js` → "73: segnaposto rimosso durante l'await…", "73/74: repeat di componenti
  async distrutto…", "73: lasciata la rotta…". Rossi sul codice precedente.
- **Correzione**: si salta solo il componente, senza warning; la fase finale salta i componenti non più in
  `componentMap` (togliendo solo il `return` la callback `onMount` partirebbe su un componente distrutto e la sua
  cleanup non sarebbe mai chiamata); `removeAndDestroyById` chiama `removeOnMountCallbackReference`;
  `removeInvalidateId`/`removeRepeaterId` tolgono l'host da `*IdHostMap`; `removeOrphanTempIds` svuota anche
  `currentRepeaterValueMap` (rete di sicurezza del cambio rotta, a code ferme).
- **Esito** (2026-12-14): **corretto**. Doc: ARCHITETTURA §2.2, §3.2, §3.3, §4 (distruzione), I15.
    - Riassorbimento (2026-12-15, ARCHITETTURA §14 O13): l'host è un campo dell'istanza del modulo, le mappe
      `*IdHostMap` e i `delete` in `removeInvalidateId`/`removeRepeaterId` non esistono più.

### 74. Funzione-componente async distrutta durante l'await: `repeat()` lancia `TypeError` e blocca le code — **corretto**

- **Dove**: `src/js/mob/mob-js/parse/steps/get-params-for-component.js` (`repeat`, `invalidate`).
- **Cosa**: il codice dopo l'await di una funzione-componente gira anche se nel frattempo il componente è stato
  distrutto. Lo store è distrutto (`getState()` restituisce `{}`): `repeat()` passa `undefined` al primo render
  (`Cannot read properties of undefined (reading 'map')`). `invalidate()` invece si registrava per un id morto.
- **Effetto**: l'eccezione esce da `parseComponentsWhile`; se il parse è quello di un aggiornamento di repeat, le sue
  voci nelle code non escono mai: `tick()` non si risolve e il cambio rotta resta bloccato. Con `invalidate()`, voci
  permanenti in `invalidateIdsMap`/`invalidateInstancesMap`. Pattern legittimo: fetch nella funzione-componente, poi
  render con repeat.
- **Trovato** (2026-12-14) scrivendo il test della 73.
- **Test**: `parse-skip-component.test.js` → "73/74: repeat di componenti async distrutto…" (`SlowItem` usa repeat e
  invalidate dopo l'await) e "73: lasciata la rotta…" (`repeatIdsMap`/`invalidateIdsMap` tornano al valore iniziale).
  Sul codice precedente il file va in timeout con il `TypeError`.
- **Correzione**: `repeat()` e `invalidate()` controllano `componentMap.has(id)` all'inizio: se il componente non
  esiste più restituiscono `[]` senza registrare nulla. Il parse salta comunque il componente (73).
- **Esito** (2026-12-14): **corretto**. Gli errori dell'utente nella funzione-componente restano non protetti (I16).

### 75. `removeDOM` e `renderComponent` con `clean` lasciano vivi repeat e invalidate del componente nel nodo — **corretto**

- **Dove**: `src/js/mob/mob-js/parse/steps/get-params-for-component.js` (`removeDOM`, `renderComponent`).
- **Cosa**: distruggevano i componenti nel nodo (`destroyComponentInsideNodeById`) e svuotavano il DOM, senza
  `destroyNestedRepeat`/`destroyNestedInvalidate`. I moduli dichiarati dal componente stesso con il contenitore nel
  nodo (o uguale al nodo) restavano inizializzati.
- **Effetto**: un invalidate con il nodo come contenitore riscrive nel nodo svuotato al cambio successivo; con il
  contenitore dentro il nodo resta registrato su un elemento staccato; un repeat con key, dopo `renderComponent`, crede
  vivi gli item distrutti (stato `r1..r3`, DOM solo `r3`) e al giro dopo stacca il componente reso da
  `renderComponent`, che resta in `componentMap`. Nessun warning.
- **Trovato** (2026-12-14) analizzando ARCHITETTURA §14 O9.
- **Test**: `test/browser/mob-js/clear-node-modules.test.js` (3 test). Rossi sul codice precedente.
- **Correzione**: primitiva `clearNodeById({ id, container, includeContainer })` (moduli annidati, componenti, DOM,
  I8), usata da `removeDOM` e `renderComponent` con `clean` (`includeContainer: true`) e dai due percorsi che avevano
  già la sequenza completa, rebuild dell'invalidate e `clean` del repeat (`includeContainer: false`).
- **Esito** (2026-12-14): **corretto**. Doc: `remove-dom.json`, `render-dom.json`, ARCHITETTURA §11.1.

### 76. Il segnaposto mostra il suo contenuto light durante gli await del parse — **corretto**

- **Dove**: `src/js/mob/mob-js/web-component/user-component.js` (costruttore).
- **Cosa**: lo shadow root dei componenti ha un `<slot>`, quindi anche un segnaposto mostra il suo contenuto light,
  destinato allo slot del componente reale. Il ramo `if (this.#slotPosition && !this.active)
this.style.visibility = 'hidden'` del costruttore, pensato per i segnaposto con slot con nome, non scattava mai:
  `#slotPosition` si legge nel `connectedCallback`.
- **Effetto**: se il parse attende (funzione-componente async, onMount async con `scoped`) il contenuto dei segnaposto
  non ancora creati è visibile non stilizzato: nella posizione finale, o dentro lo slot con nome del padre per i
  segnaposto già spostati. Spostare il ramo nel `connectedCallback` avrebbe nascosto per sempre il componente reale
  (`transferAllAttributes` accoda lo `style`).
- **Trovato** (2026-12-14) analizzando ARCHITETTURA §14 O3, verificato analizzando O10.
- **Test**: `test/browser/mob-js/placeholder-hidden-content.test.js` → "durante l'await del parse il contenuto dei
  segnaposto non è visibile" (rosso sul codice precedente); gli altri tre controllano contenuto finale negli slot,
  `style` utente trasferito e radice custom visibile.
- **Correzione**: il `<slot>` interno nasce con `display: none` e torna visibile quando l'elemento diventa il componente
  reale (`disablePlaceHolderState`, `inizializeCustomComponent`). L'host non cambia, quindi niente passa al componente
  reale. Vale per tutti i segnaposto (decisione dell'utente). Tolto il ramo morto.
- **Esito** (2026-12-15): **corretto**. Doc: `component.json`, ARCHITETTURA §1, §3.2.

### 77. `clearNodeById` salta i moduli non ancora inizializzati: sopravvivono allo svuotamento del nodo — **corretto**

- **Dove**: `src/js/mob/mob-js/component/action/remove-and-destroy/clear-node-by-id.js` →
  `destroyNestedRepeat`/`destroyNestedInvalidate` (filtro `onlyInitialized` di `getRepeatOrInvalidateInsideElement`).
- **Cosa**: la distruzione dei moduli annidati considerava solo quelli con `initialized: true`. Un modulo creato dal
  render (fase A) e non ancora inizializzato (fase B) resta nelle mappe quando il suo nodo viene svuotato, e
  `initializeModule` gli attacca il watch subito dopo.
- **Effetto**: `removeDOM` (o `renderComponent` con `clean`) chiamato in `onMount` su un nodo con un invalidate del
  componente stesso: `onMount` gira prima di `initializeModule` (ARCHITETTURA §3.3), quindi il modulo resta vivo e al
  primo cambio riscrive nel nodo svuotato (`<span class="a">1</span>` invece di vuoto). È il caso della 75 nella
  finestra tra le due fasi.
- **Trovato** (2026-12-15) nel check di coerenza dopo le correzioni 69–76, con una sonda nel browser.
- **Test**: `test/browser/mob-js/uninitialized-modules-cleared.test.js` → "removeDOM in onMount… invalidate", "…
  repeat". Rossi sul codice precedente.
- **Correzione**: tolto il filtro: `destroyNested*` distrugge tutti i moduli dello scope nel nodo.
  `removeRepeatByRepeatId`/`removeInvalidateByInvalidateId` tolgono anche l'host da `*IdHostMap` (non ancora
  consumato). `initializeModule` esce se il modulo non esiste più: il parse dello scope ha già raccolto la funzione
  prima di `onMount` (senza, `afterUpdate` iniziale e un watcher su un modulo distrutto).
- **Esito** (2026-12-15): **corretto**. Un modulo non inizializzato con il contenitore nel nodo è sempre contenuto che
  sta per sparire: il modulo che svuota il proprio contenitore non può ripartire mentre il suo parse attende. Doc:
  ARCHITETTURA §5.8, I6, I8, §14 O11.
    - Riassorbimento (2026-12-15, ARCHITETTURA §14 O12, O13): la guardia in `initializeModule` e i `delete` dell'host
      sono stati tolti. I moduli si inizializzano per id leggendo l'istanza (`initializeRepeatById`/
      `initializeInvalidateById`), l'host è un campo dell'istanza.

### 78. Invalidate distrutto durante l'await del suo parse: inizializza un modulo annidato su un contenitore staccato — **corretto**

- **Dove**: `modules/invalidate/action/initialize/inizialize-invalidate-watch.js` (`onUpdate`, dopo
  `await mainStore.emitAsync`); stessa causa della 77 per il modulo che sopravvive.
- **Cosa**: invalidate `o` → invalidate `m` → [componente async, invalidate `n`]. Il rebuild di `m` crea un nuovo `n`
  (non inizializzato) e attende il componente async. In quell'attesa il rebuild di `o` svuota il contenitore:
  distrugge `m` (inizializzato) ma non il nuovo `n` (77). Quando il parse di `m` finisce, la sua continuazione non
  ricontrolla l'esistenza (I15) e chiama `inizializeNestedInvalidate` sul vecchio contenitore, ormai staccato.
- **Effetto**: un'istanza in più in `invalidateInstancesMap` con `initialized: true` e contenitore staccato (4 invece di
  3), con il suo watcher sullo store dello scope: a ogni cambio di `n` ricostruisce in un DOM staccato. Resta fino alla
  distruzione dello scope. Serve una funzione-componente async dentro il contenuto ricostruito: senza, l'attesa del
  parse dura solo microtask e un altro rebuild non può inserirsi.
- **Trovato** (2026-12-15) insieme alla 77. Il repeat ha la stessa forma (nessun controllo dopo `await updateRepeater`,
  poi `inizializeNested*` in `useNextLoop`): riprodotto con il test del repeat.
- **Test**: `uninitialized-modules-cleared.test.js` → "invalidate esterno ricostruito mentre il parse di quello
  interno attende", "… del repeat interno attende". Rossi sul codice precedente.
- **Correzione**: con la 77 il modulo annidato è distrutto insieme al nodo. In più repeat e invalidate ricontrollano
  l'esistenza dopo il parse (I15): se distrutti liberano guardia, freeze e code e si fermano, senza `afterUpdate` né
  `inizializeNested*` (prima il repeat distrutto chiamava ancora `afterUpdate`).
- **Esito** (2026-12-15): **corretto**. Doc: ARCHITETTURA §5.4, §5.5, I15, §14 O11.
    - Riassorbimento (2026-12-15, ARCHITETTURA §14 O14): tutte le uscite dell'aggiornamento passano da
      `releaseUpdate` (guardia, freeze, code), una per repeat e una per invalidate.

### 79. Aggiornamento perso di un repeat: gli item che restano tengono i dati del primo render — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/watch/index.js` (`missedUpdate`), `modules/bind-object/index.js`,
  `modules/bind-props/index.js` (confronto alla nascita dei watcher).
- **Cosa**: un invalidate su `mode` contiene un repeat su `items` e un componente con funzione asincrona. Il render
  dell'invalidate crea il repeat con la lista di quel momento; il parse attende il componente. Se `items` cambia durante
  l'attesa, il watch del repeat (che nasce dopo il parse) recupera l'aggiornamento perso con il diff (INCOERENZA 67):
  aggiunge, toglie e riordina. Ma gli item che restano, con la stessa key o nella stessa posizione, tengono il markup
  del primo render. I loro `bindObject`/`bindProps` avevano confrontato il valore iniziale a fine parse, quando il
  repeat non era ancora inizializzato e il proxi leggeva la lista vecchia: nessuna differenza, nessun aggiornamento. E
  lo stato non cambia di nuovo.
- **Effetto**: con `[a1, b1, c1]` → `[c2, a2, b2]` il DOM mostra `c1:2, a1:0, b1:1`: nodi riordinati, testo e indici
  vecchi, fino al prossimo cambio della lista. Con key, senza key, con nodi nativi e con componenti.
- **Trovato** (2026-12-15) da `repeat-invalidate-async-fuzz-*.test.js` (componenti asincroni + aggiornamenti a distanze
  casuali).
- **Test**: `test/browser/mob-js/async-parse-missed-update.test.js` → "lista cambiata durante il parse
  dell'invalidate…". Rosso sul codice precedente.
- **Correzione**: l'aggiornamento perso del repeat è una ricostruzione (come `clean`), non un diff: ogni item è
  renderizzato di nuovo con i dati attuali. Stessa regola dell'invalidate. Scartato: far attendere ai bind le code
  prima del confronto (un'attesa in più per ogni bind creato, per coprire un caso raro).
- **Cambio di comportamento**: se la lista cambia tra il primo render del repeat e il suo watcher (es. `setState`
  della lista in `onMount`), gli item del primo render vengono distrutti e ricreati invece di essere riusati.
- **Esito** (2026-12-15): **corretto**. Doc: ARCHITETTURA §5.7, §13, §14 O15.

### 80. Componente creato dopo un aggiornamento del repeat: nasce con valore e indice vecchi — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/repeater-value/index.js`, `parse/steps/utils.js`
  (`setRepeatAttribute`), `parse/steps/get-params-from-web-component.js`.
- **Cosa**: `setRepeatAttribute` salva valore e indice dell'item al momento del render, il componente li legge quando
  viene creato. In mezzo il segnaposto può restare nel DOM: un invalidate dentro l'item si ricostruisce, il suo parse
  attende un componente asincrono, e i segnaposto successivi aspettano. Se il repeat si aggiorna in quel momento, non
  li vede (non sono ancora componenti) e loro nascono con la copia vecchia.
- **Effetto**: `bindProps` (secondo e terzo argomento) e `bindEvents` ricevono valore e indice precedenti fino al
  prossimo aggiornamento del repeat. Con `[a1, b1]` → `[b2, a2]`: etichette `b1:1, a1:0`.
- **Trovato** (2026-12-15) dallo stesso fuzz.
- **Test**: `async-parse-missed-update.test.js` → "repeat aggiornato mentre l'invalidate del suo item attende…". Rosso
  sul codice precedente.
- **Correzione**: `currentRepeaterValueMap` conserva anche il proxi dell'item; `getComponentRepeaterState` legge
  valore e indice dal proxi alla creazione del componente. Con il repeat distrutto restano i valori del render.
- **Esito** (2026-12-15): **corretto**. Doc: ARCHITETTURA §5.6, I7.

### 81. Componenti nuovi in un item già esistente: quelli vecchi dello stesso item non vengono riallineati — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/watch/index.js`, `modules/repeater/utils.js`
  (`chunkIdsByCurrentValue`, `getOrderedChunkByCurrentRepeatValue`).
- **Cosa**: dopo il parse il repeat raggruppava i componenti per item usando `currentRepeaterState.index`, con un
  prefisso per quelli nuovi, poi ordinava i gruppi per chiave. Il metodo assumeva componenti nuovi solo in item nuovi.
  Con un invalidate dentro l'item che si ricostruisce durante l'aggiornamento, nello stesso item ci sono componenti
  vecchi e nuovi: due gruppi con la stessa chiave, e il secondo sostituiva il primo.
- **Effetto**: i componenti vecchi dell'item restano con valore e indice precedenti; al prossimo aggiornamento
  l'indice sbagliato entra nel raggruppamento.
- **Trovato** (2026-12-15) da `assertModulesConsistent` nel test della 80, dopo la sua correzione.
- **Test**: `async-parse-missed-update.test.js`, stesso test della 80 (controllo dello stato interno).
- **Correzione**: ogni componente trova il proprio item da solo: con key per chiave (`getElementsGroupedByKey`, indice =
  posizione nella lista), senza key per indice. Tolti `getOrderedChunkByCurrentRepeatValue` e il prefisso `_`.
- **Esito** (2026-12-15): **corretto**. Doc: ARCHITETTURA §5.4.

### 82. Repeat in attesa di `beforeUpdate`: il proxi dell'item legge la lista precedente — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/watch/index.js`, `update/add-with-key.js`, `update/add-without-key.js`.
- **Cosa**: `currentData`, letto dal proxi `current`, veniva aggiornato in `addWithKey`/`addWithoutKey`, cioè dopo
  `await beforeUpdate()`. Durante l'attesa lo store ha già la lista nuova ma il proxi legge la vecchia. Un componente
  creato in quel momento (invalidate dentro un item, parse lento) applica `bindProps` con i dati vecchi; quando nascono
  i suoi watcher lo stato del padre è già quello nuovo, quindi nessun recupero.
- **Effetto**: etichetta del componente ferma alla lista precedente fino al prossimo cambio. Serve un `beforeUpdate`
  asincrono sul repeat.
- **Trovato** (2026-12-15) dallo stesso fuzz, variante con `beforeUpdate` asincrono.
- **Test**: `async-parse-missed-update.test.js` → "componente creato mentre il repeat attende beforeUpdate…". Rosso
  ritardando la scrittura di `currentData`.
- **Correzione**: all'inizio dell'aggiornamento, nello stesso passo sincrono del cambio di stato, il repeat scrive
  `currentData` e allinea `currentRepeaterState` dei componenti presenti. `addWithKey`/`addWithoutKey` non scrivono
  più i dati. Proxi e `currentRepeaterState` restano coerenti tra loro anche durante l'aggiornamento.
- **Esito** (2026-12-15): **corretto**. Doc: ARCHITETTURA §5.4 punto 2, §5.6, I7, §14 O15.

### 83. Repeat con item con componenti e item nativi nella stessa lista: gli item nativi si perdono — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/repeater/update/add-with-key.js`, `add-without-key.js`,
  `modules/repeater/watch/index.js` e `parse/steps/get-params-for-component.js` (`setRepeaterNativeDOMChildren`).
- **Cosa**: le radici degli item nativi si registravano solo se tutta la lista era senza componenti, e il percorso di
  rimozione si sceglieva per lista. In una lista mista (`render` che restituisce un componente o un nodo nativo
  secondo i dati) gli item nativi non erano registrati da nessuna parte. Stesso problema se un invalidate dentro
  l'item aggiunge o toglie l'unico componente: il tipo dell'item cambia senza un aggiornamento del repeat.
- **Effetto**: con key, al primo aggiornamento della lista gli item nativi che dovevano restare spariscono dal DOM, e
  i loro repeat/invalidate restano vivi. Senza key, gli item nativi tolti restano nel DOM, e con item misti si
  possono togliere componenti dell'item sbagliato (gruppi contati per posizione, non per indice).
- **Trovato** (2026-12-15) separando in `addWithKey` il percorso con componenti da quello nativo.
- **Test**: `test/browser/mob-js/repeat-mixed-items.test.js`. Rosso in tutti i casi sul codice precedente.
- **Correzione**: le radici di tutti gli item si registrano sempre, e il percorso si sceglie per item:
  `update/item-with-components.js` o `update/native-item.js`, usati sia con key sia senza. Tolti
  `chunkIdsByCurrentValue` (sostituito da `getElementsGroupedByIndex`), `repeaterhasComponentChildren` e il parametro
  `currentChildren`.
- **Esito** (2026-12-15): **corretto**. Doc: ARCHITETTURA §5.4, §11.1.

### 107. Custom element spostato da un repeat con key: id vuoto e callback spenti — **corretto**

- **Dove**: `src/js/mob/mob-js/web-component/user-component.js`, `disconnectedCallback` → `resetParams()`.
- **Cosa**: spostare un nodo nel DOM vuol dire staccarlo e riattaccarlo. Se la radice di un componente è un custom
  element, `disconnectedCallback` lo tratta come distrutto: chiama il callback dell'utente, azzera id e parametri e mette
  `active` a `false`. Il `connectedCallback` successivo non lo riattiva.
- **Effetto**: dopo il riordino di una lista con key, per i soli item spostati: `getId()` restituisce `''`,
  `attributeChangedCallback` non scatta più, `disconnectedCallback` è già scattato e non scatta alla distruzione vera. Il
  componente MobJs (stato, bind, eventi) continua a funzionare. Gli item che non cambiano posizione non sono coinvolti.
- **Test**: `test/browser/mob-js/repeat-dom-moves.test.js` → "custom element che cambia posizione: resta attivo"
  (`todo`).
- **Correzione candidata**: distinguere lo spostamento dalla distruzione. La distruzione passa sempre da
  `removeAndDestroyById`, che toglie il componente da `componentMap`: al `connectedCallback`, se il componente esiste
  ancora, si ripristinano id, parametri e `active`. Da decidere se durante lo spostamento i callback dell'utente devono
  scattare, come fa un custom element nativo, oppure no.
- **Esito** (2026-12-24): **corretto** (decisione dell'utente). La correzione candidata non bastava: quando scatta il
  `disconnectedCallback` nativo il componente è ancora in `componentMap` sia per uno spostamento sia per una
  distruzione, e il callback dell'utente sarebbe già partito. Callback dell'utente e `resetParams()` sono ora in
  `removeCustomComponent()`, da cui passa ogni distruzione; il callback nativo gestisce solo i segnaposto. Il problema
  era più ampio della voce: riguardava anche un custom element dentro la radice dell'item, il pin di MobMotion e ogni
  nodo spostato da codice esterno. Un errore nel callback è segnalato in console e non ferma la distruzione. Test senza
  `todo` più `test/browser/mob-js/custom-element-callbacks.test.js`: rossi sul codice precedente, verdi ora.
  ARCHITETTURA §13 V10.

### 108. `getRefs` conserva il vecchio ordine se un repeat riordina i nodi senza aggiungerne — **corretto**

- **Dove**: `src/js/mob/mob-js/modules/bind-refs/index.js`: i ref si ordinano in `addBindRefsToComponent`, cioè solo
  quando il parse trova ref nuovi con quel nome.
- **Cosa**: un repeat con key che riordina i suoi item non crea ref nuovi, quindi l'elenco salvato non cambia ordine.
- **Effetto**: con `setRef('item')` negli item, lista `1,2,3` → `3,1,2`: `getRefs().item` resta `1,2,3` e `getRef().item`
  non è il primo nodo nel documento. Si riallinea alla prima aggiunta di un item.
- **Test**: `test/browser/mob-js/refs-order.test.js` → "riordino senza ref nuovi: ordine di documento" (`todo`).
- **Correzione candidata**: ordinare alla lettura (`getBindRefsById`) invece che all'aggiunta. L'ordine è sempre giusto,
  ma ogni `getRef`/`getRefs` costa un ordinamento: con pochi ref non si nota, su liste lunghe lette spesso va misurato.
- **Esito** (2026-12-24): **corretto** (decisione dell'utente: conta l'ordine del DOM, non quello di inserimento).
  `getBindRefsById` ordina a ogni lettura; `addBindRefsToComponent` non ordina più, toglie solo i ref staccati.
  `docs/data/mob-js/refs.json` prometteva già un ordine coerente tra gli aggiornamenti. Costo di una lettura con i ref già in
  ordine: 2 µs con 10 ref, 25 µs con 100, 1.3 ms con 1000. Test senza `todo` più "nodo spostato da codice esterno":
  rossi sul codice precedente, verdi ora.

## MobMotion — DOM

### 17. `destroy` di parallax/scrollTrigger azzera tutto lo style inline dell'elemento — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/scroller/mob-scroller.js`, `destroy()`: `if (el && 'style' in el) el.style =
''` su `applyTo ?? item`.
- **Cosa**: oltre alle proprietà applicate dallo scroller (`transform`, `opacity`, `will-change`…) vengono cancellati
  anche gli stili inline messi da altri (posizione, dimensioni, colori, custom property). `refresh()` fuori breakpoint fa
  invece la cosa mirata: `#resetTweenStyle` + `#getResetStyle()`.
- **Effetto**: un elemento che sopravvive all'istanza (es. scroller distrutto e ricreato a un cambio di breakpoint,
  oppure stili inline impostati da un componente) perde il suo stile. Nell'app le `destroy` avvengono quasi sempre con
  la rimozione del componente: impatto attuale basso.
- **Test**: `test/browser/mob-motion/scroll-trigger.test.js` → "destroy: conserva gli stili inline dell'elemento che non ha
  applicato" (`todo`).
- **Correzione candidata**: in `destroy()` usare lo stesso reset di `refresh()` (`#resetTweenStyle(el)` +
  `Object.assign(el.style, this.#getResetStyle())`) invece di `el.style = ''`.

- **Esito** (2026-12-10): **corretto** (decisione dell'utente: correzione mirata). `mob-scroller.js`, `destroy()`: con
  le proprietà built-in toglie solo quella applicata (`#getResetStyle`, ora anche `scaleX`/`scaleY` → `transform`) e
  `will-change`; con `propierties: 'tween'` azzera tutto lo style inline come `refresh()` fuori breakpoint (lo stile lo
  scrive la subscribe, lo scroller non sa quale). `mob-scroller-pin.js`, `destroy()`: se il pin è trasposto nel body
  toglie dall'elemento gli stili copiati (`#removeStyleToItem`), che prima sparivano solo grazie a `el.style = ''`. Test:
  "destroy: toglie solo la proprietà applicata e will-change…", "destroy con propierties 'tween'…" (scroll-trigger),
  "pin con forceTranspond…" (pin-marker); rossi sul codice precedente (il primo e il pin). Doc: `destroy` in
  `scroll-trigger.json` e `parallax.json`.

### 18. Parallax, `align` numerico: misurato dal bordo alto sul top dell'elemento, la doc dice dal bordo basso — **corretto**

- **Dove**: `mob-scroller.js`, `#getIsANumberValue()`: `(scroll + (scrollerHeight / 100) * align - offset) / range`.
- **Cosa**: il valore è neutro quando il **top** dell'elemento è ad `align`% dal **bordo alto** dello schermo. La doc
  (`parallax.json`, "align"): "values 0-100 (percentage from viewport bottom)", "number from 0 to 100 which corresponds to
  a value calculated from the bottom of the screen"; lo snippet `parallax-align.js`: "0 is at 20vh from bottom edge".
  Con `align: 25` il neutro cade a 25vh dall'alto invece che a 25vh dal basso (75vh dall'alto).
- **Effetto**: chi segue la doc ottiene il punto neutro speculare rispetto al centro (coincide solo con 50). Nell'app
  nessun parallax con `align` numerico.
- **Test**: `test/browser/mob-motion/parallax.test.js` → "align numerico 25: neutro con l’elemento a 25vh dal bordo basso
  (come la doc)" (`todo`); "align numerico 25: neutro con il top dell’elemento a 25vh dal bordo alto (oggi)" fissa il
  comportamento attuale: va tolto o invertito con la decisione.
- **Correzione candidata**: o la formula (`scroll + scrollerHeight * (1 - align / 100) - offset`, eventualmente anche sul
  centro dell'elemento come `center`), o la doc ("percentuale dal bordo alto, sul top dell'elemento").
- **Esito** (2026-12-10): **corretto** come la doc (decisione dell'utente). `#getIsANumberValue()`: `(scroll +
scrollerHeight * (100 - align) / 100 - offset) / range`: neutro con il top dell'elemento ad `align`% dal bordo basso
  (0 = basso, 100 = alto). Test: "align numerico: neutro con il top dell'elemento ad align% dal bordo basso…" (0, 25, 100),
  rosso sul codice precedente; tolto il test che fissava il comportamento vecchio. Doc: precisato in `parallax.json` che
  il riferimento è il top dell'elemento.

### 19. `move({ value: 0 })` ignorato: i figli collegati restano all'ultimo valore ricevuto — **corretto**

- **Dove**: `src/js/mob/mob-motion/animation/scroller/mob-scroller.js`, `move()`: `if (!value ||
!mq[this.#queryType](this.#breakpoint)) return;`.
- **Cosa**: `!value` è vero anche per `0`, che è il valore del padre allo start (e prima). Quando il padre torna a 0 il
  figlio non riceve l'aggiornamento e resta all'ultimo valore diverso da 0.
- **Effetto**: con uno scroll graduale il residuo è piccolo (l'ultimo tick è vicino a 0); con un salto (tasto Home,
  ancora, `scrollTo`, cambio rotta con scroll ripristinato) il figlio resta a metà animazione. Riguarda tutti i figli
  pilotati con `move`: `children` di `MobHorizontalScroller` e `MobSmoothScroller`, e i collegamenti manuali dello
  snippet `scroll-trigger-move.js`. Nell'app: `pages/horizontal-scroller/animation/animation.js` (`children: [...pins,
...titlesParallax]`).
- **Test**: `test/browser/mob-motion/scroll-trigger-move.test.js` → "figlio collegato: salto indietro fino allo start del
  padre (valore 0), il figlio torna al valore iniziale" (`todo`). Riprodotto: padre a `translateX(0px)`, figlio fermo a
  `translateX(49.3304px)` anche dopo 10 frame.
- **Correzione candidata**: `if (value === undefined || !mq[…])`. Da verificare con `#getScrollValueOnMove` (già gestisce
  `undefined`) e con i plugin che chiamano `move` (horizontal-scroller, smooth-scroller), che con 0 oggi non provocano
  render.
- **Esito** (2026-12-10): **corretto** (decisione dell'utente: classico falsy). `move()` salta solo `value === undefined`;
  stesso falsy in `#updateEndValue(scrollVal)` (`if (scrollVal)`: con 0 rileggeva la posizione dal DOM, giusta solo per
  coincidenza), ora `scrollVal === undefined`. I plugin passano sempre un numero (`value ?? 0`, `-val`). Test: il
  `todo` è diventato normale (rosso sul codice precedente) e lo scroll graduale fino allo start ora arriva esattamente a
  `translateX(0px)` (prima restava un residuo).

## MobCore — eventi DOM

### 20. `useScrollEnd`: il debounce sopravvive all'unsubscribe dell'ultimo callback, fine scroll anticipata per i callback successivi — **corretto**

- **Dove**: `src/js/mob/mob-core/events/scroll-utils/handle-scroll-utils.js` (`addCallback` → `handler()` con
  `callbacks.size === 0`), `src/js/mob/mob-core/events/debounce.js` (nessun modo di annullare il timer).
- **Cosa**: quando l'ultimo callback fa unsubscribe, `handler()` toglie il listener `scroll` e azzera `isInitialized`, ma il
  `setTimeout` del debounce (200ms) già in coda resta. Se entro 200ms arriva una nuova subscribe, `init()` crea un debounce
  nuovo, ma il timer vecchio scatta comunque: chiama `handler()`, che ora trova i callback nuovi e li esegue. La fine
  scroll arriva a ~200ms dallo scroll della sessione precedente, anche se si sta ancora scrollando.
- **Effetto**: cambio rotta (MobJs distrugge e ricrea scrollTrigger/parallax/smooth scroller) entro 200ms da uno scroll →
  fine scroll anticipata: gli scroller senza ease tolgono `translate3d` e fanno il render "finale" a scroll in corso, i
  `useScrollEnd` dell'utente scattano prima del tempo. Stessa causa per `useScrollStart`: `handler()` rimette
  `isScrolling = false`, il prossimo evento `scroll` produce un secondo scrollStart a scroll in corso (non testato).
  Stesso schema in `resize-utils/handle-resize.js`: callback di resize tardivo, con `verticalResize`/`horizontalResize`
  false (effetto minore).
- **Test**: `test/browser/mob-core/scroll-end.test.js` (poi `debounced-events.test.js`) → "useScrollEnd: unsubscribe di
  tutti e nuova subscribe entro 200ms, nessuna fine scroll dal debounce precedente" (`todo`). Riprodotto 3/3: fine
  scroll 83–100ms dopo l'ultimo scroll (atteso ≥ 200ms), ~217ms dopo lo scroll della sessione precedente.
- **Come è emerso** (2026-12-10, verifica di robustezza dei test): con `MOB_TEST_CPU_THROTTLE=4` il test "force3D" di
  `test/browser/mob-motion/scroll-trigger.test.js` falliva a caso (`translate3d` già tolto durante lo scroll): il test
  precedente ("ease lerp", ~100ms) scrolla e distrugge la sua istanza, il suo timer scattava sulle istanze del test
  force3D. Il margine normale era ~30ms. Il test force3D ora attende 250ms prima di creare le istanze (`waitMs`), così
  verifica solo force3D; il bug resta coperto dal `todo`.
- **Correzione candidata**: annullare il timer in coda quando la sessione si chiude (unsubscribe dell'ultimo callback),
  es. `debounceFuncion` che restituisce anche un `cancel()` (non rompe `MobCore.useDebounce`/`debounce`, che lo
  esportano), chiamato in `handler()` e nell'unsubscribe; lo stesso in `handle-resize.js`.
- **Esito** (2026-12-10): **corretto** (decisione dell'utente).
    - `debounce.js`: la funzione restituita ha `cancel()` (annulla la chiamata in coda; resto invariato, `MobCore.debounce`
      e `MobCore.useDebounce` compatibili).
    - `handle-scroll-utils.js` (fine e inizio scroll): alla chiusura della sessione (nessun callback) `cancel()` del
      debounce; in più un contatore di sessione: una fine scroll già partita (in coda tra `handleFrame` e
      `handleNextTick`) non raggiunge i callback di una sessione aperta nel frattempo.
    - `handle-resize.js`: `cancel()` alla chiusura della sessione (in `handler()` e nell'unsubscribe); i callback sono
      sincroni nel timer, il contatore non serve.
    - Test: `test/browser/mob-core/debounced-events.test.js` (4): fine scroll, inizio scroll (uno solo per uno scroll
      continuo), resize; rossi sul codice precedente (fine scroll a 83ms, 2 inizi, resize a 85ms), verdi ora. Node:
      `debounce-throttle.test.js` → "cancel() annulla la chiamata in coda". Tolta l'attesa di 250ms dal test force3D.

## MobMotion — eventi DOM

### 21. `useVelocity`: unsubscribe a movimento in corso, rejection non gestite e valori della spring vecchia alla sessione nuova — **corretto**

- **Dove**: `src/js/mob/mob-motion/event/velocity-utils/handle-velocity.js` (`updateVelocity`, `onPointerEnd`, `init`,
  unsubscribe in `addCallback`).
- **Ipotesi di partenza, smentita**: il debounce di fine movimento (200ms) sopravvive all'unsubscribe dell'ultimo
  callback, come la voce 20. Non succede: alla sessione nuova `init()` → `initPointerEnd()` chiama
  `clearPendingDebounce()`; senza sessione nuova il timer trova `tweenInstance` nullo e non fa nulla. Il test scritto
  per l'ipotesi passava anche sul codice precedente: tolto.
- **Cosa** (trovato con lo stesso scenario, unsubscribe a movimento in corso):
    1. l'unsubscribe distrugge la spring interna, che rifiuta (`animationStop`) le Promise dei `goTo` lanciati a ogni
       `pointermove`: `useVelocity` non le usa e non le gestiva. Nel browser `catchAnimationReject` le nasconde (stessa
       classe della voce 12);
    2. la mappa `callbacks` è condivisa tra sessioni: un valore della spring vecchia già in coda (`useNextTick`) arriva
       al callback di una sessione aperta nello stesso tick (velocità ~1.25 a puntatore fermo).
- **Esito** (2026-12-10): **corretto** (decisione dell'utente). I tre `goTo` interni con `void … .catch(() => {})` (Promise
  non usata); i `useNextTick` di `subscribe`/`onComplete` escono se `tweenInstance` non è più l'istanza della loro sessione.
  Test in `test/browser/mob-motion/core-dom.test.js`: "unsubscribe a movimento in corso, nessuna rejection non gestita" e
  "unsubscribe e nuova subscribe nello stesso tick, nessun valore della sessione precedente": rossi 3/3 sul codice
  precedente (`animationStop`; velocità 1.2462), verdi ora; stress CPU ×4 ×8 verde.

### 22. `useCache.unFreeze({ update: false })`: entry su un frame già passato, mai consegnate, loop acceso per sempre — **corretto (opzione tolta)**

- **Dove**: `src/js/mob/mob-core/events/raf-utils/handle-cache.js`, `unFreeze`; esposta da `unFreezeStagger({ updateFrame })`
  di time tween, spring e lerp.
- **Cosa**: con `update: false` le entry restavano sul frame originale. Se quel frame passava durante il freeze, nessun
  `fire` lo raggiungeva più: entry mai consegnata, `cacheCoutner` mai a 0, `handleFrame` richiedeva un rAF dopo
  l'altro finché qualcuno non chiamava `clean`/`unsubscribe`. Riprodotto con il clock finto: contatore a 1,
  `pendingFrames()` a 1 dopo 20 frame.
- **Uso**: nessuno. Tutti i chiamanti (pause/resume dei tween, sequencer, `resume` della sync timeline) usavano lo
  spostamento (default `true`); nessuna doc in `docs/data`.
- **Esito** (2026-12-10): **opzione tolta** (decisione dell'utente: API non usata, evita fraintendimenti; l'utente l'aveva
  già notata). `useCache.unFreeze({ id })` sposta sempre le entry in avanti dei frame passati in freeze;
  `unFreezeStagger()` senza parametri in time tween, spring e lerp; `unFreezeCachedId` del sequencer senza
  `update: true`. Test in `test/node/mob-core/raf/raf-utils.test.js`: "unFreeze dopo che il frame della entry è passato
  durante il freeze: consegnata, il loop si ferma" (guardia: con l'opzione non più disponibile non c'è un rosso sul
  codice precedente con le stesse chiamate).

### 109. `useVelocity`: speed sotto 1 e negativa mentre la spring si ferma — **corretto**

- **Dove**: `src/js/mob/mob-motion/event/velocity-utils/handle-velocity.js`, valori passati ai callback da `subscribe` e
  `onComplete` della spring.
- **Cosa**: la documentazione dice che i valori partono da un minimo di 1, per usarli come moltiplicatore. Il limite era
  solo su `rawSpeed`/`rawSpeedX`/`rawSpeedY`: a fine movimento la spring attraversa 1 e prosegue sotto. Misurato: minimo
  0.4 con un movimento normale, −1.3 con uno molto veloce.
- **Effetto nell'app**: `canvas/n1` usa `speed` come `scale`: elementi rimpiccioliti e, con un valore negativo, ribaltati.
- **Test**: `test/browser/mob-motion/core-dom.test.js` → "useVelocity: speed, speedX e speedY mai sotto 1, anche mentre la
  spring si ferma".
- **Esito** (2026-12-24): **corretto** (decisione dell'utente). `limitSpeed` porta a 1 i valori più bassi; la spring non
  cambia. Resta la risalita successiva della spring, sopra 1: 1.04–1.08 con movimenti normali, ~0.85s dopo il ritorno a 1.
  Test rosso sul codice precedente, verde ora.

## MobMotion — plugin

Nessuna doc del sito per i plugin: comportamento atteso dall'intento del modulo, dai `type.d.ts` e dall'uso nell'app.
Ogni voce è stata verificata con una correzione provvisoria (poi tolta): con la correzione il test `todo` passa e
nessun altro test dei plugin si rompe.

### 23. `MobSlide.down` interrotto da `up`: a fine corsa mette comunque `height: auto`, il pannello resta aperto — **corretto**

- **Dove**: `src/js/mob/mob-motion/plugin/slide/slide.js`, `down()`: dopo `await tween.goTo(…)` un
  `useNextTick(() => target.style.height = 'auto')` senza condizioni.
- **Cosa**: `up()` durante `down()` reindirizza lo stesso tween verso 0. Una chiamata durante una corsa riceve la
  Promise della prima (memoria "one Promise per run"), quindi l'`await` di `down` si risolve quando il tween arriva a 0.
  `down` mette allora `height: auto` e il pannello torna aperto all'altezza del contenuto. Il caso inverso
  (`down` durante `up`) finisce giusto per caso.
- **Effetto nell'app**: il sottomenu della navigazione e l'albero del debug overlay chiamano `MobSlide[action]` da un
  `watch` su `isOpen` senza protezione: un doppio clic rapido (apri, chiudi) lascia il pannello aperto con `isOpen`
  falso.
- **Test**: `test/browser/mob-motion/plugin/slide.test.js` → "up durante down (doppio clic rapido): finisce chiuso a 0"
  (`todo`; `height`: atteso `0px`, trovato `auto`).
- **Correzione candidata**: dopo l'`await`, mettere `auto` solo se il tween è ancora sulla destinazione di `down`
  (`tween.get().val === height`), oppure un id di corsa per elemento. La prova provvisoria con
  `if (tween.get().val !== height) return;` rende verde il test.
- **Esito** (2026-12-10): **corretto** (decisione dell'utente). `down()` dopo l'`await` esce se il tween non è sulla
  sua destinazione (`tween.get()` ≠ altezza aperta): un `up()` intermedio lascia il pannello chiuso. Test senza `todo`,
  rosso sul codice precedente (`auto`), verde ora.

### 24. `MobBodyScroll.to` senza `ease`: usa il default globale (`easeLinear`), non `easeOutQuad` del modulo — **corretto**

- **Dove**: `src/js/mob/mob-motion/plugin/body-scroll/body-scroll.js`, `to()`:
  `if (easeTweenIsValid(data?.ease)) tween.updateEase(data?.ease)`.
- **Cosa**: `easeTweenIsValid(undefined)` restituisce l'ease di default globale (una stringa, quindi vero): a ogni
  chiamata senza `ease` il tween passa a `updateEase(undefined)` = default globale `easeLinear`. Il preset del modulo
  `easeOutQuad` (tween creato con quello, rimesso a fine corsa in `onComplete`) non si usa mai senza `ease` esplicito.
- **Effetto nell'app**: tutte le chiamate dell'app sono senza `ease` (navigazione `to(0)`, anchor, scroll-to,
  horizontal scroller): lo scroll animato è lineare.
- **Test**: `test/browser/mob-motion/plugin/body-scroll.test.js` → "ease di default: easeOutQuad come il preset del
  modulo" (`todo`; al 30% del tempo 25% della strada, lineare). Con `ease: 'easeOutQuad'` esplicito il test gemello passa.
- **Correzione candidata**: `if (data?.ease && easeTweenIsValid(data.ease))` (prova provvisoria: verde). Da decidere se
  il default voluto è davvero `easeOutQuad` (cambierebbe la sensazione di tutti gli scroll dell'app).
- **Esito** (2026-12-10): **corretto** (decisione dell'utente: default `easeOutQuad`). `to()` usa `data.ease` solo se
  valido, altrimenti il preset del modulo `easeOutQuad` (anche con un ease non valido, dopo il warning). Test senza
  `todo`, rosso sul codice precedente, verde ora.

### 25. `MobBodyScroll` con page scroll attivo: a fine animazione il page scroll legge la posizione di un frame prima — **corretto**

- **Dove**: `src/js/mob/mob-motion/plugin/body-scroll/body-scroll.js`, `to()` → `finally { onComplete() }` →
  `UnFreezeAndUPdateMobPageScroll()` (`page-scroller.js`), che legge `window.scrollY`.
- **Cosa**: come ogni tween di MobMotion la Promise si risolve nel frame in cui il valore finale è calcolato; il valore
  arriva ai subscriber (`window.scrollTo`) nel frame dopo (`defaultCallbackOnComplete` → `useNextFrame`). Il page
  scroll si sblocca con `lastScrollValue` = posizione di un frame prima. Con `duration: 0` (anchor) è la posizione di
  partenza.
- **Effetto nell'app** (page scroll attivo da tablet in su): clic su un anchor (`duration: 0`) e rotella entro ~200ms
  (prima che la fine scroll riallinei) → la pagina torna in cima: da 1500 a 100. Con una durata normale uno scatto si
  perde (3000 invece di 3100).
- **Test**: `test/browser/mob-motion/plugin/page-scroll.test.js` → "anchor (MobBodyScroll duration 0) e subito la
  rotella: la pagina non torna in cima" e "MobBodyScroll appena finito e subito la rotella: riparte dalla destinazione"
  (`todo`).
- **Correzione candidata**: in `to()`, dopo `await tween.goFromTo(…)`, attendere il frame in cui arriva il valore finale
  (`await new Promise((r) => MobCore.useNextFrame(() => r()))`) prima di `onComplete`; così anche chi fa
  `await MobBodyScroll.to()` trova la finestra già a destinazione. Prova provvisoria: entrambi verdi, gli altri test di
  body-scroll invariati.
- **Esito** (2026-12-10): **corretto** (decisione dell'utente). `to()` dopo `await tween.goFromTo(…)` attende il frame
  successivo (`useNextFrame`), in cui il valore finale arriva a `window.scrollTo`: il page scroll si sblocca dalla
  destinazione e chi fa `await MobBodyScroll.to()` (anchor, scroll-to) trova la finestra già lì. Un'interruzione
  (rotella, mousedown, touchstart) salta l'attesa. Test senza `todo` più "la Promise si risolve con la finestra già a
  destinazione" in body-scroll.test.js: rossi sul codice precedente (es. anchor → 100 invece di 1600), verdi ora.

### 26. `MobHorizontalScroller`: `init()` non conserva l'unsubscribe di `useResize`, `destroy` non lo chiama — **corretto**

- **Dove**: `src/js/mob/mob-motion/plugin/horizontal-scroller/js/horizontal-scroller.js`, `init()`:
  `MobCore.useResize(({ horizontalResize }) => this.onResize(horizontalResize))` senza salvare il ritorno.
- **Cosa**: dopo `destroy()` l'istanza resta registrata: a ogni resize `onResize` → `#createScroller()` su riferimenti
  già azzerati (nessun errore: colonne vuote, trigger nullo). L'istanza non viene mai liberata e il listener `resize` di
  MobCore resta acceso.
- **Effetto nell'app**: un'istanza persa per ogni visita alla pagina horizontal-scroller (SPA), richiamata a ogni resize.
- **Test**: `test/browser/mob-motion/plugin/horizontal-scroller.test.js` → "destroy: nessun listener resize rimasto"
  (`todo`; primo test del file: 0 listener prima, 1 dopo `destroy`).
- **Correzione candidata**: salvare l'unsubscribe in un campo e chiamarlo in `destroy()` (prova provvisoria: verde).
- **Esito** (2026-12-10): **corretto** (decisione dell'utente). Campo `#unsubscribeResize` assegnato in `init()` e
  chiamato in `destroy()`. Test senza `todo`, rosso sul codice precedente (1 listener), verde ora.
