# MobCore: test dello store (e del resto)

Priorità della libreria: **lo store** (`src/js/mob/mob-core/store/`), che è anche il motore di reattività di MobJs.
Il resto di MobCore è in §8.

---

## 1. Fonti della specifica

- `src/js/mob/mob-core/store/readme.md`: documentazione tecnica completa, sezione per metodo (righe: Watch 529,
  Emit 583, Emit async 599, Computed 638, BindStore 750, Map/Set 828, Destroy 864; `quickSetProp` rimosso, voce 57).
- `docs/data/mob-core/store.json`: documentazione del sito (scritta a mano, versionata).
- `src/js/mob/mob-core/store/type.d.ts`: firme dei metodi e opzioni.

Fa testo il codice (`README.md` §1). Divergenze trovate e **già corrette nella doc** il 2026-12-09:

- `readme.md` §"useNextLoop implementation" mostrava `forEach` + `clear()` **dopo** l'esecuzione; `utils/next-tick.js`
  copia la coda e la svuota **prima** di eseguirla (un `useNextLoop` chiamato dentro un callback finisce nel loop
  successivo). Snippet del readme allineato al codice.
- §"Emit async": l'esempio dichiarava `prop` ma usava `myProp`. Corretto in `readme.md`,
  `docs/snippets/mob-core/emit-async.js`, `docs/snippets/mob-core/emit-async-proxi.js`.
- `watch(..., { immediate: true })`: la doc diceva "Triggers the initial callback immediately"; il codice
  (`store/index.js:199`) fa `useNextLoop(() => emit(prop))`, quindi è **asincrono** (fine del loop corrente) e,
  passando da `emit`, fa scattare **tutti** i watcher della prop, non solo quello appena registrato. Verificato:
  subito dopo `watch` le chiamate sono `[]`. Descrizione aggiornata in `readme.md` e `docs/data/mob-core/store.json`.

## 2. Caricare lo store in Node

- **Importare `store/index.js` direttamente** (`mobStore`), non il barrel `mob-core/index.js` né `modules.js`.
  Il barrel importa `events/raf-utils/handle-frame.js`, che **all'import** esegue un IIFE: `loadFps()`,
  `handleVisibilityChange(...)` (registra `visibilitychange` su `globalThis`, `handle-frame.js:515`),
  `catchAnimationReject()`. In Node nudo esplode con `globalThis.addEventListener is not a function`.
  `MobCore.createStore` è solo `return mobStore(data)` (`modules.js`), quindi testare `mobStore` equivale.
- **Shim** `Element`/`HTMLElement`/`NodeList` (`STRUTTURA.md` §3): `store-type.js:197` li usa come `case`.
- **Gli import dello store** sono tutti relativi o `@mobCore`/`@mobStoreType`/`@mobJsType` (questi ultimi due solo
  in JSDoc): coperti dal resolve hook.
- Dipendenze interne non-store usate a runtime: `getUnivoqueId` (`../utils`), `useNextLoop` (`../utils/next-tick`).
  Nessuna tocca il DOM.

Se un giorno serve testare `MobCore.*` dal barrel in Node, basta importare prima `fake-browser` (`MOB-MOTION.md`
§2): con quello il barrel si carica (verificato importando `mob-motion/index.js`).

## 3. API

Metodi restituiti da `mobStore()` (`store/index.js`):

`getId`, `bindStore`, `get`, `getProp`, `set`, `update`, `getProxi`, `getSelfProxi`, `getBoundedProxi`,
`watch`, `computed`, `emit`, `emitAsync`, `setProxiReadOnlyProp`, `getValidation`, `debug`,
`debugStore`, `debugValidate`, `destroy`.

Dichiarazione delle prop:

- semplice: `{ count: 0 }`
- avanzata (serve almeno `__value`): `__value`, `__type`, `__transform`, `__validate`, `__skipEqual` (default
  `true`), `__strict` (default `false`). **Il prefisso `__` è obbligatorio**: `{ value, type }` viene trattato come
  oggetto semplice (errore fatto nel primo POC).
- `__type`: costruttori (`Number`, `String`, `Boolean`, `Array`, `Object`, `Function`, `Map`, `Set`, `Element`,
  `HTMLElement`, `NodeList`) o stringhe equivalenti, `'any'`.
- oggetti annidati: ogni chiave può essere una prop avanzata; `set('obj', { prop: 10 })` fa merge.

## 4. Semantica temporale (fondamentale per i test)

| Operazione                               | Quando scattano i callback                                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `set` / `update` → `watch` senza opzioni | **Sincrono**, dentro `set`. Riceve `(new, old, validation)`.                                                                                                |
| `watch` con `{ wait: true }`             | Loop successivo (`useNextLoop` = `setTimeout(0)`), **una volta**, con l'ultimo valore. Verificato: `set(1); set(2)` → `[]` subito, `[[2, 0]]` dopo il loop. |
| `watch` con `{ immediate: true }`        | Fine del loop corrente (`useNextLoop`), via `emit`: scattano tutti i watcher della prop (§1).                                                               |
| `computed`                               | Ricalcolo al loop successivo. Il valore iniziale è calcolato subito alla dichiarazione.                                                                     |
| `emit(prop)`                             | Sincrono, tutti i watcher della prop.                                                                                                                       |
| `emitAsync(prop)`                        | Restituisce una Promise che attende i watcher async.                                                                                                        |
| `set(..., { emit: false })`              | Nessun watcher; i computed collegati non scattano.                                                                                                          |

Per attendere `useNextLoop` in un test: `await new Promise((r) => setTimeout(r, 0))`. Se un callback a sua volta
accoda un altro `useNextLoop` (computed a cascata), serve un loop per livello: usare un helper
`nextLoop(n)`.

Altre regole verificate:

- prop target di un `computed` è **bloccata**: `set('sum', 99)` viene ignorato (valore invariato).
- `destroy()` → i watcher non scattano più.
- Nessun `try/catch` attorno ai callback utente, per scelta ("architectural note" del readme): un errore in un
  callback deve propagare. Va testato come tale.
- Un errore in un callback del loop successivo arriva a `uncaughtException`: il test sostituisce i listener del
  processo per la sua durata (`captureUncaught` in `lifecycle.test.js` e `utils/next-loop.test.js`). Le funzioni
  rimaste nella coda girano al loop dopo (INCOERENZA 93): servono due `nextLoop`.

## 5. Stato globale (isolamento)

Stato a livello di modulo in MobCore, condiviso da tutti gli store dello stesso processo:

| File                        | Stato                               | Note per i test                                                                                                  |
| --------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `store/store-map.js:6`      | `storeMap` (export)                 | Tutte le istanze per id. **Utile per i test di leak**: dopo `destroy()` la size deve tornare al valore iniziale. |
| `store/fire-queque.js:6`    | `waitMap`                           | Watch con `wait` in attesa. Pulita in `removeIdFromWaitMap` al destroy.                                          |
| `store/current-key.js`      | `current_computed_keys`, `isActive` | Rilevamento automatico delle dipendenze via proxi.                                                               |
| `utils/next-tick.js:4`      | coda `useNextLoop`                  |                                                                                                                  |
| `utils/next-microtask.js:4` | coda `useMicrotask`                 |                                                                                                                  |
| `events/raf-utils/*`        | loop rAF, fps, cache, frame index   | Vedi `MOB-MOTION.md` §2.                                                                                         |
| `events/*/handle-*.js`      | `callbacks` Map + `isInitialized`   | Handler DOM: un listener globale per tipo.                                                                       |

Un file di test = un processo (`STRUTTURA.md` §4), quindi basta non dipendere dall'ordine dentro il file e
chiamare `destroy()` sugli store creati.

## 6. Checklist test store

Ogni voce = un file o un gruppo di test. Spuntare in `PIANO.md`.

**Dichiarazione e lettura**

- [x] prop semplici e avanzate; `get()`, `getProp()`; oggetti annidati.
- [x] `__type` per ogni tipo supportato (costruttore e stringa); `'any'`.
- [x] `__transform` applicato prima della validazione.
- [x] `__validate` non-strict: valore aggiornato, `validation` passata al watch e leggibile con `getValidation`.
- [x] `__strict`: blocca l'aggiornamento se la validazione fallisce.
- [x] `__skipEqual` (default `true`): stesso valore → nessun watch; `false` → watch.
- [x] tipo sbagliato senza strict: cosa succede (warning + valore?) → verificare e fissare.

**Scrittura**

- [x] `set` con merge su oggetti annidati.
- [x] `update(prop, fn)` e opzione `clone`.
- [x] `set(..., { emit: false })`; il computed che dipende dalla prop resta vecchio e si riallinea con `emit` o al
      cambio successivo (ARCHITETTURA I8).
- [x] ~~`quickSetProp`~~: rimosso dallo store (INCOERENZA 57), test eliminati.
- [x] Map/Set: mutazione + `emit`, `update` con `clone: true`, `__skipEqual: false`.
- [x] Array/Map/Set: valore iniziale o chiave di un gruppo di tipo sbagliato, nessun `TypeError`; Map con chiavi diverse
      e valori `undefined` (INCOERENZA 86, corretto).
- [x] `__type: Function` con funzioni `async` e generatori (INCOERENZA 90, corretto).
- [x] Istanze di classe ed elementi DOM: confronto, proxi e `clone` per riferimento (INCOERENZA 89, corretto); nel browser
      `store-dom-types.test.js`.

**Gruppi × opzioni** (`group-options.test.js`)

- [x] `__type`, `__transform` (argomenti, solo chiavi passate, non all'init, + `__strict`), `__validate` (oggetto per
      chiave nel watch, solo chiavi passate rivalidate, fallita all'init), `__strict` (tutte le chiavi scartate, via
      proxi), `__skipEqual: false` per chiave, array con/senza `__type`.
- [x] `update` con spread, `emit`, computed con target gruppo.
- [x] `__transform` saltato per valori uguali al corrente (INCOERENZA 48, voluto); idempotente uguale alla prop singola
      solo con valore corrente già trasformato (`__value` fuori range); non idempotente sulla prop
      singola: riscrittura e `update` ritrasformano il valore salvato.
- [x] Regole di scarto: errori strutturali tutto o niente con warning, `__strict` per chiave (INCOERENZA 49, voluto).
- [x] Tipo sbagliato alla dichiarazione: dato mantenuto, validation `false` sulla chiave senza validate, altre chiavi
      validate; prop singola `false` (INCOERENZA 55, corretto; test in `declaration.test.js`).
- [x] `__strict` come filtro: chiave scartata invisibile al watch, validation dell'ultimo valore accettato; payload
      vuoto `{}` no-op silenzioso (nessuna scrittura, watch, warning).
- [x] Prop avanzata con `__value` oggetto senza `'any'`: warning in dichiarazione, opzioni ignorate (INCOERENZA 50,
      corretto).
- [x] Istanza di classe in forma breve: letta come gruppo, warning in dichiarazione; nessun warning per oggetti semplici,
      senza prototipo, `Date`, `Map`, array, funzioni (INCOERENZA 98, corretto).
- [x] ~~`quickSetProp` (forma, merge, validation; INCOERENZE 51 e 56)~~: superato, `quickSetProp` rimosso dallo store
      (INCOERENZA 57), test eliminati.
- [x] `__validate` non booleana: warning e non valido, prop singola e gruppo; una chiamata per chiave; nessun errore
      con oggetti senza prototipo, funzioni, symbol (INCOERENZA 52, corretto).
- [x] Validation dei gruppi nel watch stabile (copia alla scrittura); `getValidation` riferimento diretto come `get`
      (INCOERENZA 53).
- [x] Profondità controllata prima della validazione: `set` rifiutato senza validate, validation invariata anche
      sulla chiave profonda (INCOERENZE 54 e 58, corretto); un solo warning per `set`.
- [x] Gruppo dichiarato con una chiave non valida (tipo o profondità): `update` e proxi con spread rifiutati, `set`
      senza la chiave funziona, `set` esplicito della chiave la corregge (INCOERENZA 59, voluto).
- [x] Valore uguale saltato da `skipEqual`: validation invariata, nessun watch, prop singola e gruppo; con
      `__skipEqual: false` validation riscritta e watch chiamato (INCOERENZA 60, corretto).
- [x] `skipEqual` nei gruppi vale per l'intero `set`: chiave invariata ripassata dallo spread insieme a una che
      cambia, validation riscritta e notificata; `set` senza la chiave non la tocca (INCOERENZA 61, voluto).

**Reattività**

- [x] `watch` sincrono, `(new, old, validation)`; unsubscribe.
- [x] più watcher sulla stessa prop (supportato per scelta, readme §Watch).
- [x] `wait: true` (un solo callback con l'ultimo valore).
- [x] `wait`: stessa prop riscritta in un callback `wait` o in un watcher sincrono, `emit` nel callback, destroy in un
      sincrono (INCOERENZA 84, corretto).
- [x] `wait`: `oldValue` iniziale `null` o `undefined` con più `set` nello stesso loop (INCOERENZA 87, corretto).
- [x] watcher registrati da un watcher sincrono durante il giro (uso non previsto): sincrono chiamato subito, `wait`
      dal cambio successivo (nota alla voce 84).
- [x] `immediate: true`: nessuna chiamata sincrona; dopo il loop chiamata con il valore corrente; scattano anche
      gli altri watcher della prop (§1). Su una prop inesistente: un solo warning, nessun `emit` (INCOERENZA 96,
      corretto).
- [x] `watch` con proxi `() => proxi.prop`.
- [x] primo `getProxi` dentro `__validate`/`__transform`: la richiesta successiva crea un altro proxi (eccezione nota,
      ARCHITETTURA O13); dentro un computed o `update` resta lo stesso.
- [x] `emit`, `emitAsync` (attende i watcher async).
- [x] `computed`: dipendenze esplicite (stringhe), via proxi (autodetect), proxi con dipendenze esplicite.
- [x] `computed` a cascata.
- [x] `computed` blocca il `set` manuale del target.
- [x] `computed` su un target inesistente o di uno store collegato: rifiutato, un warning; `emitAsync` su store
      distrutto `{ success: false }` (INCOERENZA 92, corretto).
- [x] `computed` rifiutato (ciclo, target già calcolato): target invariato, nessun watch (INCOERENZA 88, corretto).
- [x] `computed` con target congelato: ricalcolo rimandato a `unFreezeProp` (INCOERENZA 85, corretto); in MobJs
      `computed-frozen-target.test.js`. Durante il freeze la funzione non gira (INCOERENZA 99, corretto).

**Proxi**

- [x] `getProxi`: lettura e scrittura (= `set`).
- [x] `getSelfProxi` vs `getBoundedProxi` vs `getProxi` (con store collegati).
- [x] `setProxiReadOnlyProp`: scrittura via proxi bloccata.

**Più store**

- [x] `bindStore`: conflitti di nome tra chiamate separate, prop dei nipoti ignorate, cicli di 3 e 4 store (INCOERENZA
      91, corretto).
- [x] `bindStore` di uno store già distrutto: warning, nessun legame, anche in un array con uno store vivo
      (INCOERENZA 97, corretto).
- [x] `bindStore`: `get`, proxi in lettura, `watch`, `computed`, `emit`, `emitAsync` su prop dello store collegato.
- [x] destroy del parent con un `wait` in coda su una prop dello store collegato: il callback non gira, quelli degli
      altri store sì; unsubscribe normale invariato (INCOERENZA 94, corretto).
- [x] ordine di destroy (chi fa bind va distrutto prima): cosa succede nell'ordine sbagliato → fissare.

**Ciclo di vita e memoria**

- [x] `destroy()`: nessun watcher, nessun computed, `storeMap` torna alla size iniziale, `waitMap` ripulita.
- [x] stato interno in `storeMap` (helper `mapSnapshot`): `watcherByProp`/`watcherMetadata` dopo watch/unwatch, `bindInstance`/
      `bindInstanceBy`/`unsubscribeBindInstance` dopo bind, unwatch collegati e destroy (watch.test.js, bind-store.test.js).
- [x] proxi ottenuto prima del destroy: lettura `undefined`, scrittura ignorata senza `TypeError` né warning, per
      `getProxi`, `getSelfProxi`, `getBoundedProxi` (INCOERENZA 95, corretto).
- [x] `getId` univoco tra istanze.
- [x] errore in un callback: propaga (nessun try/catch).
- [x] errore in un callback del loop successivo (`wait`, funzione di un computed): non intercettato, computed e `wait`
      degli altri store e dello stesso store restano attivi (INCOERENZA 93).

**Debug** (bassa priorità)

- [x] `debug`, `debugStore`, `debugValidate` non lanciano e non mutano lo stato.

## 7. Trappole

- Le prop avanzate vogliono **`__`**: `{ value: 0, type: Number }` non è una prop avanzata.
- Mai importare il barrel `@mobCore` in un test Node dello store senza `fake-browser`.
- `useNextLoop` è `setTimeout(0)`: `await Promise.resolve()` **non basta** (è una microtask).

## 8. Il resto di MobCore

| Modulo                                                                                                 | Dove                                | Priorità                         |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------- | -------------------------------- |
| `throttle`, `debounce` (`events/throttle.js`, `events/debounce.js`)                                    | Node, con `node:test` `mock.timers` | media                            |
| `LinkedList` (`data-set/linked-list/`)                                                                 | Node, puro                          | media                            |
| `useNextLoop`, `useMicrotask` (`utils/`)                                                               | Node                                | media (base di tutto lo store)   |
| `checkEquality`, `cloneObj` (`store/`)                                                                 | Node, puro                          | alta (usati da skipEqual/update) |
| `useFrame`, `useNextTick`, `useNextFrame`, `useFrameIndex`, `useCache`, `useFps` (`events/raf-utils/`) | Node con `fake-browser`             | media: vedi `MOB-MOTION.md` §2   |
| Handler DOM: scroll, resize, mouse, pointer, visibility, esc, tab, load                                | Browser                             | bassa                            |
| `utils/index.js` (offset, `getComputedStyle`, `elementFromPoint`, viewport)                            | Browser                             | bassa                            |

`node:test` ha `mock.timers` (`setTimeout`, `setInterval`, `Date`) incluso: utile per `debounce`/`throttle`
senza attese reali.
