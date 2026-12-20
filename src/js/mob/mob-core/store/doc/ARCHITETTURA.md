# MobStore — architettura e invarianti

Documento interno. Descrive la logica dello store: dove vive lo stato, in che ordine succedono le cose dopo una
scrittura, quali regole devono valere sempre. Serve a due cose:

- decidere **dove** va una correzione, usando i meccanismi che esistono già (§13);
- rileggere il codice per trovare comportamenti incoerenti (§14).

Se documento e codice non coincidono vale il codice: si aggiorna il documento. I riferimenti sono a funzioni e file
(percorsi relativi a `src/js/mob/mob-core/store/`), non a numeri di riga. Stato del codice: 2026-12-20 (dopo
`728841899`).

Documenti collegati:

- `readme.md`: uso, metodo per metodo;
- `test/docs/MOB-CORE.md`: checklist dei test e semantica temporale (§4);
- `test/node/mob-core/store/`: i test che fissano i comportamenti descritti qui;
- `test/docs/INCOERENZE.md`, sezione "MobCore — store": storico delle decisioni;
- `src/js/mob/mob-js/doc/ARCHITETTURA.md` §7.3: come MobJs usa il freeze.

Diagrammi (rimandano alle sezioni con §, alle invarianti con I, alle osservazioni con O). Sono generati da
`doc/diagrams/` con `node src/js/mob/mob-core/store/doc/diagrams/build.js`: quando questo documento cambia, si
aggiornano lì e si rigenerano.

- `doc/architettura-panoramica.svg`: creazione, ingressi, reazioni, stato, store collegati, distruzione;
- `doc/architettura-scrittura.svg`: il percorso di un valore dentro `set`, controllo per controllo, con ogni uscita;
- `doc/architettura-aggiornamento.svg`: un `set` nel tempo. Mostra cosa è sincrono e cosa arriva nei loop successivi.

![Panoramica](./architettura-panoramica.svg)

![Scrittura](./architettura-scrittura.svg)

![Aggiornamento nel tempo](./architettura-aggiornamento.svg)

---

## 1. Il modello in breve

1. **Uno store è un id.** `mobStore()` crea un id e un record in `storeMap`. L'oggetto restituito non contiene stato:
   ogni metodo passa l'id a una funzione `*EntryPoint`, che rilegge il record in quel momento. Dopo `destroy` il
   record non c'è più e ogni metodo esce subito. Lo stesso i proxi: leggono `undefined` e ignorano le scritture.
2. **Una sola porta per scrivere.** `set`, `update`, scritture via proxi, risultato dei `computed` e valori iniziali
   passano tutti da `storeSetEntryPoint` (`store-set.js`).
3. **Due forme di prop.** Prop singola (`setProp`) e gruppo, cioè un oggetto controllato a due livelli (`setObj`). La
   forma si decide alla dichiarazione e non cambia più.
4. **Le opzioni sono tabelle parallele.** `type`, `fnTransformation`, `fnValidate`, `strict`, `skipEqual` hanno la
   stessa forma di `store`: per prop, oppure per prop e chiave nei gruppi.
5. **Le reazioni hanno due tempi.** I watcher normali scattano dentro `set`. I watcher con `wait`, i `computed` e
   `immediate` partono al loop successivo, dalla coda unica di `useNextLoop` (`utils/next-tick.js`).
6. **Le dipendenze sono nomi.** Un `computed` dipende da nomi di prop, non da riferimenti. Per questo i nomi devono
   essere univoci anche tra store collegati.
7. **Nessun try/catch.** Un errore in un callback dell'utente non viene intercettato: scelta voluta (readme,
   "architectural note"). In un callback del loop successivo l'errore non ferma però lo script: per questo la coda
   non perde le funzioni rimaste (§2.4).

---

## 2. Lo stato

### 2.1 A livello di modulo, condiviso da tutti gli store

| Struttura                           | File             | Contenuto                                                         | Pulizia                                                                                     |
| ----------------------------------- | ---------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `storeMap`                          | `store-map.js`   | id → record dello store                                           | `destroyStoreEntryPoint`                                                                    |
| `waitMap`                           | `fire-queque.js` | id → prop → `{ newValue, oldValue, validationValue, callbacks }`  | prima dell'esecuzione, una prop alla volta; `removeIdFromWaitMap` al destroy                |
| `current_computed_keys`, `isActive` | `current-key.js` | nomi letti dai proxi durante la rilevazione                       | azzerati all'inizio di ogni rilevazione                                                     |
| coda di `useNextLoop`               | `next-tick.js`   | funzioni da eseguire al prossimo `setTimeout(0)`, per tutta l'app | copiata e svuotata **prima** di eseguirla; dopo un errore le rimaste tornano in coda (§2.4) |

### 2.2 Il record (`StoreMapValue`, creato da `inizializeInstance`)

| Campo                                                           | Contenuto                                                    | Come cambia                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------- |
| `store`                                                         | i valori                                                     | mutato; il valore di un gruppo è sostituito |
| `validationStatusObject`                                        | esito delle validate: booleano, o un booleano per chiave     | come `store`                                |
| `type`, `fnTransformation`, `fnValidate`, `strict`, `skipEqual` | opzioni della dichiarazione                                  | mai                                         |
| `watcherByProp`                                                 | prop → (unsubscribeId → `{ fn, wait }`)                      | mutato                                      |
| `watcherMetadata`                                               | unsubscribeId → prop, per togliere un watcher senza cercarlo | mutato                                      |
| `callbackComputed`                                              | Set di `{ prop, keys, fn }`                                  | mutato                                      |
| `computedByProp`                                                | dipendenza → target da ricalcolare                           | mutato                                      |
| `computedPropsQueque`                                           | dipendenze cambiate dall'ultimo ricalcolo                    | mutato, poi sostituito da `fireComputed`    |
| `computedSkippedByFreeze`                                       | target di computed non scritti perché congelati (§6.4)       | mutato                                      |
| `computedRunning`                                               | un ricalcolo è già prenotato                                 | sostituito                                  |
| `bindInstance`, `bindInstanceBy`                                | store che leggo, store che mi leggono                        | sostituiti                                  |
| `unsubscribeBindInstance`                                       | unsubscribe dei watcher messi su store collegati             | sostituito                                  |
| `proxiObject`, `selfProxiObject`, `boundedProxiObject`          | i tre proxi, creati alla prima richiesta                     | sostituiti                                  |
| `proxiReadOnlyProp`, `frozenProp`                               | prop in sola lettura via proxi, prop congelate               | mutati                                      |

### 2.3 Copia dell'involucro, contenuto condiviso

`getStateFromMainMap` restituisce una copia superficiale del record (`strategy.js`, `STORE_STRATEGY_SHALLOW_COPY`):
l'involucro è nuovo, le collezioni interne sono le stesse. Ne derivano due regole diverse:

- un campo **mutato** è subito visibile a chiunque, anche senza `updateMainMap`;
- un campo **sostituito** esiste solo dopo `updateMainMap`. Se tra la lettura e la scrittura gira codice che ne
  cambia uno, la copia vecchia lo sovrascrive. Chi sostituisce un campo dopo aver chiamato altro codice rilegge il
  record (`watchEntryPoint`, `addToComputedWaitLsit`).

Non c'è mai un `await` tra lettura e scrittura. Ci sono però callback **sincroni** dell'utente: `__transform` e
`__validate` in `setProp`/`setObj`, la funzione del computed in `fireComputed`. Per questo devono essere funzioni
senza effetti sullo store (I9, O13).

### 2.4 Errori nel loop successivo

La coda di `useNextLoop` è una sola per tutta l'app: nello stesso giro ci sono `fireComputed`, giri dei `wait` ed
`emit` di store diversi. Ognuna di queste funzioni è l'unica che può sbloccare lo stato che l'ha prenotata:
`computedRunning` resta alzato finché `fireComputed` non gira, la voce di `waitMap` resta finché non gira il suo giro.
Una funzione prenotata e mai eseguita lascia quello store bloccato per sempre. Due regole lo evitano (INCOERENZA 93):

- `runQueque` (`next-tick.js`) usa `try/finally`: l'errore **non** è intercettato e resta un errore non gestito, ma le
  funzioni rimaste tornano in coda, davanti a quelle prenotate durante il giro, e girano al loop successivo. Un errore
  per loop: se anche una delle rimaste lancia, le altre passano al loop dopo ancora;
- `fireComputed` svuota la coda e abbassa `computedRunning` **prima** di chiamare le funzioni dei computed, come il giro
  dei `wait` toglie la voce prima dei callback (§5.2): chi lancia non lascia lo stato prenotato.

Resta perso solo il lavoro della funzione che ha lanciato: i callback `wait` dopo quello che lancia, i computed dello
stesso `fireComputed`. Non c'è nulla di bloccato: il cambio successivo li fa ripartire.

---

## 3. Creazione

`mobStore(data)` (`index.js`):

1. `inizializeInstance`: ricava i valori (`getDataRecursive`) e le tabelle delle opzioni (`getPropRecursive`). Un
   oggetto con `__value` è una prop avanzata; ogni altro oggetto `[object Object]` (`storeType.isObject`) è un gruppo,
   letto per un solo livello. Vale anche per un'istanza di classe in forma breve (`{ p: new Foo() }`): restano solo le
   proprietà enumerabili, con un warning che indica `__value` e `'any'` (INCOERENZA 98). Warning anche per un oggetto
   oltre il secondo livello e per un `__value` oggetto senza `'any'`.
2. `inizializeValidation`: prepara `{}` per ogni gruppo. `updateMainMap` registra il record.
3. `inizializeAllProps`: ripassa ogni valore in `storeSetEntryPoint` con `initalizeStep: true`. Serve a controllare
   tipo e validazione.

Con `initalizeStep` il dato è già nello store e **resta sempre**. Cambiano queste regole:

- `__transform` non viene applicata;
- `__strict` e `__skipEqual` non bloccano;
- tipo sbagliato o profondità eccessiva: warning e validation `false`, senza chiamare la validate (INCOERENZE 3, 55);
- validate fallita: warning e validation `false`;
- nessun watcher, nessun computed.

---

## 4. Scrittura

Diagramma: `architettura-scrittura.svg`.

### 4.1 Prima di `storeSetEntryPoint`

| Ingresso                                      | Controlli propri                                                                                                        |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `set`, `update` (`index.js`)                  | nome dalla stringa o dal proxi (`extractkeyFromProp`); target di un computed → warning, esce                            |
| proxi, trap `set`                             | prop non propria, target di un computed, `proxiReadOnlyProp` → warning e `return false`, cioè `TypeError` nei moduli ES |
| `fireComputed`, inizializzazione del computed | nessuno: è l'unica via che può scrivere il target                                                                       |
| `inizializeAllProps`                          | nessuno, `initalizeStep: true`                                                                                          |

Il controllo sul computed sta fuori da `storeSetEntryPoint` proprio perché anche il computed passa da lì.

### 4.2 `storeSetEntryPoint`

1. la prop esiste nello store stesso? Altrimenti warning. Gli store collegati non si scrivono mai da qui;
2. è congelata (`frozenProp`)? Esce in silenzio, **prima** di chiamare la funzione di `update`;
3. con `update`: chiama la funzione con il valore corrente, o con una copia superficiale se `clone: true` (solo `Map`,
   `Set`, array e oggetti semplici: un'istanza passa per riferimento);
4. sceglie la strada: valore corrente `[object Object]` (`storeType.isObject`) e tipo diverso da `'any'` → `setObj`,
   altrimenti `setProp`. Qui e alla dichiarazione il criterio è il `toString`, più largo di `isPlainObject` usato da
   proxi, `clone` e confronto (§4.3, §7): senza `'any'` un'istanza non resta mai tale.

### 4.3 `setProp`, nell'ordine

1. **forma**: un oggetto semplice è accettato solo con `'any'`;
2. **transform** `(nuovo, vecchio)`. Se restituisce `null` o `undefined` si usa il valore grezzo (`??`, O10);
3. **tipo**, sul valore trasformato;
4. **validate**: deve restituire un booleano, ogni altro valore dà warning e vale `false` (INCOERENZA 52);
5. **strict**: validate fallita → esce in silenzio;
6. **skipEqual**: valore uguale al precedente → esce. La validation non si tocca (INCOERENZA 60). Con `Array`, `Map` e
   `Set`, se uno dei due valori non è del tipo dichiarato sono diversi (INCOERENZA 86). Il confronto profondo entra
   solo in oggetti semplici (`isPlainObject`), array, `Map`, `Set`, `Date` e `RegExp`: istanze e oggetti nativi sono
   uguali solo se sono lo stesso riferimento (INCOERENZA 89);
7. **scrittura**: `validationStatusObject`, `store`, `updateMainMap`;
8. **reazioni** (§5, §6), se `emit` non è `false`.

### 4.4 `setObj`, cosa cambia per un gruppo

1. **forma**: il payload è un oggetto e contiene solo chiavi dichiarate;
2. **transform** solo sulle chiavi diverse dal valore corrente: l'`update` con spread ripassa tutte le chiavi e non
   deve trasformarle due volte (INCOERENZA 48);
3. **tipo** e **profondità**: una chiave sbagliata rifiuta tutto il payload, prima delle validate (INCOERENZE 49, 54);
4. **validate** per ogni chiave passata, una volta sola;
5. **strict**: scarta solo la chiave non valida. Se non ne resta nessuna, esce;
6. **merge** con il valore corrente;
7. **skipEqual** sull'intero `set`: si salta solo se tutte le chiavi scritte hanno `skipEqual` e tutto il gruppo è
   uguale (INCOERENZA 61);
8. **scrittura**: valore e validation del gruppo sono **oggetti nuovi** (INCOERENZA 53), quindi un watcher può
   conservare quello che riceve.

### 4.5 Uscite

| Motivo                            | Warning | Valore      | Validation | Reazioni |
| --------------------------------- | ------- | ----------- | ---------- | -------- |
| prop inesistente                  | sì      | invariato   | invariata  | no       |
| target di un computed             | sì      | invariato   | invariata  | no       |
| prop congelata                    | no      | invariato   | invariata  | no       |
| forma, chiavi, tipo, profondità   | sì      | invariato   | invariata  | no       |
| `__strict` con validate fallita   | no      | invariato   | invariata  | no       |
| `skipEqual` con valore uguale     | no      | invariato   | invariata  | no       |
| validate fallita senza `__strict` | no      | **scritto** | `false`    | sì       |
| `emit: false`                     | no      | **scritto** | aggiornata | no       |

Regola: gli errori di programmazione avvisano, i filtri dichiarati tacciono.

---

## 5. Reazioni dirette

### 5.1 `watch` (`store-watch.js`, `runCallbackQueqe`)

`runCallbackQueqe` percorre `watcherByProp` due volte, dentro `set`: prima prenota i watcher `wait` (§5.2), poi chiama
i sincroni nell'ordine di registrazione, con `(nuovo, vecchio, validation)` catturati all'inizio del giro. Conseguenze:

- quando il watcher gira, lo store contiene già il valore nuovo, ma i `computed` collegati sono ancora quelli vecchi;
- se un watcher fa un `set` sulla stessa prop, i watcher dopo di lui vedono prima il secondo valore e poi il primo
  (O9);
- togliere un watcher durante il giro è sicuro. Aggiungerne uno da dentro un watcher non è un uso previsto (O9): un
  sincrono aggiunto durante il giro viene chiamato nello stesso giro, un `wait` no, parte dal cambio successivo (i
  `wait` sono già stati prenotati).

La funzione restituita toglie il watcher. Se la prop è di uno store collegato, il watcher vive **in quello store** e
chi l'ha messo ne conserva l'unsubscribe (`unsubscribeBindInstance`).

### 5.2 `wait`

Il primo cambio di una prop crea la voce in `waitMap` e prenota un `useNextLoop`. I cambi successivi dello stesso
loop aggiornano `newValue` e `validationValue`, conservano il primo `oldValue` e aggiungono i callback mancanti. Al
loop successivo ogni callback gira una volta sola, con l'ultimo valore.

- I callback sono in un `Set`: la stessa funzione registrata due volte con `wait` gira una volta sola.
- Un `unsubscribe` fatto prima del loop **non** ferma un callback già in coda (`watch.test.js`). Il `destroy` sì:
  per le prop proprie toglie tutta la voce (`removeIdFromWaitMap`); per i watcher messi su uno store collegato, dove la
  voce è sotto l'id di quello store, toglie il solo callback (`removeCallbackFromWaitMap`, INCOERENZA 94).
- `emitAsync` non chiama i watcher con `wait`.

Il watcher riceve sempre l'ultimo valore, anche quando è un altro watcher a riscrivere la prop (INCOERENZA 84):

- la voce esce da `waitMap` **prima** di eseguire i callback: un `set` o un `emit` della stessa prop dentro un callback
  `wait` prenota un nuovo giro. Se il valore cambia ogni volta il giro non finisce mai, un loop alla volta: è
  l'equivalente asincrono della ricorsione infinita di un watcher sincrono;
- i `wait` si prenotano **prima** di chiamare i sincroni: il `set` annidato di un watcher sincrono aggiorna la voce già
  in coda e non viene sovrascritto dal valore del giro esterno.

`oldValue` è il valore prima del primo `set` del loop, anche se è `null` o `undefined` (INCOERENZA 87).

### 5.3 `emit`, `emitAsync`, `immediate`

- `emit(prop)`: chiama i watcher con `(valore, valore, validation)` e mette in coda i computed che dipendono dalla
  prop. Non controlla freeze, `skipEqual` o computed: non scrive nulla.
- `emitAsync(prop)`: come `emit`, ma attende i watcher **uno dopo l'altro**. I computed si mettono in coda dopo
  l'ultimo. Restituisce `{ success }`.
- `watch(..., { immediate: true })`: registra il watcher e prenota un `emit` al loop successivo. Scattano quindi
  tutti i watcher della prop. `watchEntryPoint` restituisce `{ unwatch, success }`: se il watcher non è registrato
  (prop inesistente) l'`emit` non parte, come per un computed rifiutato (§6.1, INCOERENZA 96).

Se la prop non è propria, `emit` ed `emitAsync` lavorano sullo store collegato che la possiede.

---

## 6. Computed

### 6.1 Dichiarazione (`storeComputedEntryPoint`)

1. il target ha già un computed, o non è una prop propria? Warning, esce (uno solo per prop, INCOERENZA 92);
2. dipendenze: quelle esplicite, oppure quelle rilevate eseguendo `callback({})` con la rilevazione attiva
   (`current-key.js`): ogni lettura da un proxi registra il nome della prop;
3. dipendenze circolari (DFS su `callbackComputed`)? Warning, esce;
4. `initializeCompuntedProp`: calcola il valore e lo scrive **subito**, senza emit;
5. `storeComputedAction`: registra in `callbackComputed` e `computedByProp`;
6. `index.js` prenota un `emit` del target: i suoi watcher ricevono il valore iniziale al loop successivo.

Ai punti 1 e 3 `storeComputedEntryPoint` restituisce `{ success: false }`: un computed rifiutato non scrive e non prenota l'`emit`
(INCOERENZA 88).

La rilevazione avviene **una volta sola**, alla dichiarazione: il callback gira due volte (rilevazione e calcolo) e le
prop lette solo in un ramo non percorso non diventano mai dipendenze (O11).

### 6.2 Ricalcolo

`addToComputedWaitLsit({ instanceId, prop })` è chiamata dopo i watcher da `setProp`, `setObj`, `emit` ed
`emitAsync`, per lo store della prop e per ogni store in `bindInstanceBy`:

1. nessun computed dipende dalla prop (`computedByProp`)? Esce;
2. aggiunge la prop a `computedPropsQueque`;
3. se `computedRunning` è `false`, lo alza e prenota `fireComputed`.

`fireComputed`, al loop successivo:

1. sceglie i computed che dipendono dalle prop in coda, più quelli saltati per un freeze (§6.4). Quelli con il
   target congelato in questo momento non vengono calcolati: restano segnati (§6.4);
2. svuota la coda e abbassa `computedRunning`;
3. unisce i valori propri e degli store collegati e calcola **tutti** i risultati;
4. scrive i risultati uno alla volta con `storeSetEntryPoint`: valgono tipo, validate, `skipEqual`. Un risultato
   uguale non propaga. Se il target è congelato non scrive e lo segna (§6.4).

Il passo 2 precede il 4: così un target che è a sua volta una dipendenza prenota il giro successivo. Precede anche il
3: se la funzione di un computed lancia, lo store non resta con un ricalcolo prenotato che non arriverà mai (§2.4).

Una dipendenza scritta con `emit: false` non passa da `addToComputedWaitLsit`: il computed resta al valore precedente.
Si riallinea al cambio successivo della dipendenza o con un `emit` della prop, che legge i valori attuali
(`write.test.js`).

### 6.3 Cascata

Serve **un loop per livello**. Se un computed dipende sia da una prop sia da un altro computed che deriva dalla stessa
prop, viene ricalcolato due volte e la prima volta mescola un valore nuovo e uno vecchio. Con `x`, `a = x * 10`,
`b = x + '/' + a` e un `set('x', 2)`, i watcher di `b` ricevono `2/10` e poi `2/20`. È una conseguenza del ricalcolo a
livelli: il valore finale è sempre giusto.

### 6.4 Target congelato

Il freeze ferma anche la scrittura di un computed, ma il ricalcolo non va perso (INCOERENZA 85):

1. `fireComputed` trova il target congelato e lo aggiunge a `computedSkippedByFreeze`. Il controllo è in due punti:
   prima del calcolo, per non eseguire una funzione il cui risultato sarebbe scartato (finché la prop resta
   congelata la funzione non gira, nemmeno quando cambiano altre prop dello store; INCOERENZA 99); alla scrittura,
   perché il watcher di un target scritto prima può congelarne uno dello stesso giro. Lo stesso segno lo mette la
   dichiarazione di un computed su una prop già congelata;
2. `unFreezeProp` (`recoverComputedSkippedByFreeze`) prenota un `fireComputed` se la prop è fra quelle segnate;
3. al loop successivo il computed gira con i valori **attuali** delle dipendenze: più cambi durante il freeze danno una
   sola scrittura, e un risultato uguale a quello già presente non propaga.

Se nel frattempo la prop è di nuovo congelata, resta segnata fino al prossimo `unFreezeProp`. Se un watcher la
scongela durante la scrittura dello stesso giro, non era stata calcolata: arriva al loop successivo. Le scritture dell'utente
su una prop congelata restano invece scartate: un `set` è un evento, un computed è una relazione con le dipendenze.

---

## 7. Proxi (`store-proxi.js`)

Tre proxi per store, creati alla prima richiesta e poi sempre gli stessi (unica eccezione: la prima richiesta fatta
dentro `__validate` o `__transform`, O13):

| Metodo            | Legge                                          | Scrive       |
| ----------------- | ---------------------------------------------- | ------------ |
| `getProxi`        | prop proprie, poi quelle degli store collegati | solo proprie |
| `getSelfProxi`    | solo proprie                                   | solo proprie |
| `getBoundedProxi` | solo degli store collegati                     | solo proprie |

- Il proxi non contiene dati: a ogni accesso rilegge `storeMap`. Vede quindi anche uno store collegato dopo la sua
  creazione. Dopo il `destroy` non trova il record: la lettura dà `undefined`, la scrittura è ignorata in silenzio
  (la trap `set` restituisce `true`, nessun `TypeError`: INCOERENZA 95). Il `TypeError` resta per gli errori di
  programmazione, che hanno il loro warning (§9).
- Oggetti semplici e array sono restituiti come copie superficiali congelate: obbliga a riassegnare. `Map`, `Set`,
  istanze di classe, nodi e funzioni sono restituiti come sono (INCOERENZA 89).
- Ogni lettura passa da `setCurrentDependencies`, che registra il nome solo durante una rilevazione. È il meccanismo
  che permette di usare `() => proxi.prop` al posto di `'prop'` in ogni metodo.
- Il bersaglio del `Proxy` è un oggetto vuoto: `Object.keys(proxi)` e `{ ...proxi }` sono vuoti. Per l'intero stato si
  usa `get()`.

---

## 8. Più store (`bind-store.js`)

`parent.bindStore(child)` scrive il legame sui due lati: `parent.bindInstance` contiene l'id del child,
`child.bindInstanceBy` quello del parent.

| Operazione dal parent                                                       | Come raggiunge il child                                                     |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `get`, `getProp`, `getProxi`, `getBoundedProxi`                             | legge il record del child                                                   |
| `watch`                                                                     | registra il watcher nel child                                               |
| `emit`, `emitAsync`                                                         | agisce sul child: scattano tutti i suoi watcher                             |
| `computed`                                                                  | il child, a ogni cambio, accoda la prop anche nei parent (`bindInstanceBy`) |
| `set`, `update`, scrittura via proxi, target di un `computed`, `freezeProp` | non lo raggiunge: valgono solo sulle prop proprie                           |

- Il legame vale per **un solo livello**: con `top → middle → leaf`, `top` non vede le prop di `leaf`. Per farle
  risalire serve un computed in `middle`, oppure un bind diretto.
- `bindStore` rifiuta, con warning e nell'ordine: uno store già distrutto (resterebbe un id senza record, INCOERENZA
  97), sé stesso o un ciclo di qualunque lunghezza (con computed incrociati i
  ricalcoli non finirebbero mai), uno store già collegato, nomi in conflitto. I nomi si confrontano tra le prop
  **proprie** di self, degli store già collegati e dei nuovi: quelle dei nipoti non sono visibili (INCOERENZA 91).
- Ordine di destroy: prima il parent, poi il child. Nell'ordine inverso c'è un warning e il parent perde le prop del
  child; un suo computed che le usa riceve `undefined`.

---

## 9. Chi può scrivere una prop

| Prop                   | `set`, `update` | proxi                     | computed che la ha come target    | `emit` |
| ---------------------- | --------------- | ------------------------- | --------------------------------- | ------ |
| normale                | sì              | sì                        | —                                 | sì     |
| target di un computed  | no, warning     | no, warning + `TypeError` | sì                                | sì     |
| `setProxiReadOnlyProp` | sì              | no, warning + `TypeError` | sì                                | sì     |
| `freezeProp`           | no, in silenzio | no, in silenzio           | rimandato a `unFreezeProp` (§6.4) | sì     |
| di uno store collegato | no, warning     | no, warning + `TypeError` | no, warning                       | sì     |
| store distrutto        | no, in silenzio | no, in silenzio           | —                                 | no     |

`frozenProp` è un `Set`, non un contatore: un solo `unFreezeProp` basta sempre. Chi ha più motivi per congelare tiene
il conto da sé, come fa MobJs (`component/action/freeze.js`).

---

## 10. Distruzione (`destroy.js`)

1. warning se un altro store lo usa ancora (`bindInstanceBy`), e rimozione del proprio id dalla loro `bindInstance`;
2. svuota watcher, computed, valori e proxi del record;
3. chiama gli unsubscribe dei watcher messi sugli store collegati, dall'ultimo al primo, con `removeQueued`: tolgono
   anche il callback `wait` già in coda nello store collegato (§5.2);
4. toglie il proprio id da `bindInstanceBy` degli store collegati;
5. `removeIdFromWaitMap` e `removeStateFromMainMap`.

Le funzioni già prenotate in `useNextLoop` restano nella coda e girano a vuoto: `fireComputed`, `emit` e il giro dei
`wait` escono quando non trovano il record. Vale anche per quelle rimesse in coda dopo un errore (§2.4). Se il destroy avviene dentro un watcher, gli altri watcher dello stesso
giro vengono comunque chiamati.

---

## 11. Invarianti

- **I1 — Una sola porta.** Ogni valore entra nello store da `storeSetEntryPoint`. Unica eccezione voluta: la mutazione
  diretta di `Map`, `Set` e contenuti letti con `get`/`getProp`, o ricevuti da `update` senza `clone`; serve `emit`
  per notificarla (`write.test.js`).
- **I2 — La validation descrive il valore salvato.** Una scrittura rifiutata o saltata non la tocca (INCOERENZE 58,
  60; `group-options.test.js`).
- **I3 — Forma stabile.** Prop e chiavi di un gruppo sono quelle della dichiarazione. Non se ne aggiungono e una prop
  non passa da singola a gruppo.
- **I4 — Errori strutturali tutto o niente.** Forma, chiavi, tipo e profondità rifiutano l'intero `set` con un warning,
  prima di ogni validate. Solo `__strict` scarta per chiave, in silenzio (INCOERENZA 49).
- **I5 — Prima scrivere, poi reagire.** `updateMainMap` precede watcher e computed: un callback legge sempre lo stato
  già aggiornato (`lifecycle.test.js`: se un watcher lancia, il valore è già scritto).
- **I6 — Reazioni in ordine.** Per ogni `set`: prenotazione dei `wait`, chiamata dei sincroni, prenotazione dei
  computed propri e dei parent. I watcher seguono l'ordine di registrazione, `useNextLoop` quello di prenotazione.
- **I7 — Un ricalcolo per loop.** Più dipendenze cambiate nello stesso loop danno una sola esecuzione di ogni computed
  (`computed.test.js`).
- **I8 — Il target appartiene al computed.** Uno solo per prop, nessun ciclo nello stesso store, nessuna scrittura
  esterna. A code ferme, se non è congelato, vale il risultato calcolato sulle dipendenze attuali (§6.4), salvo che la
  scrittura sia rifiutata da tipo o `__strict`, o che una dipendenza sia stata scritta con `emit: false` (§6.2): chi
  salta le reazioni rinuncia anche al ricalcolo, fino al cambio successivo o a un `emit`.
- **I9 — Callback puri.** `__transform`, `__validate` e la funzione di un computed leggono e basta: girano tra la
  lettura e la scrittura del record (§2.3). Dentro `__transform` e `__validate` anche la **prima** richiesta di un
  proxi è una scrittura del record: il campo del proxi è sostituito, la copia letta prima lo perde (O13).
- **I10 — Nomi univoci.** Una prop ha lo stesso nome in un solo store tra quelli collegati. Dipendenze, proxi e `get`
  cercano per nome.
- **I11 — Legami simmetrici.** `a` è in `b.bindInstanceBy` se e solo se `b` è in `a.bindInstance`, anche dopo un
  destroy nell'ordine sbagliato (`bind-store.test.js`, test "mappa").
- **I12 — Nessun residuo.** Dopo `destroy` l'id non è in `storeMap` né in `waitMap`, e nessun altro store ha watcher
  messi da lui, né suoi callback `wait` in coda (`bind-store.test.js`, `lifecycle.test.js`). Unica eccezione: un
  destroy fatto dentro un callback dello stesso giro non ferma i callback successivi di quel giro (§10).
- **I13 — Nessun `await` tra `getStateFromMainMap` e `updateMainMap`** (readme, "architectural note").
- **I14 — Una funzione prenotata gira sempre.** Un errore in un'altra funzione dello stesso loop la rimanda, non la
  cancella; chi lancia ha già tolto la propria prenotazione (`computedRunning`, voce di `waitMap`). Nessuno store resta
  bloccato per un errore, suo o di un altro (§2.4, `lifecycle.test.js`, `utils/next-loop.test.js`).

---

## 12. Percorsi paralleli

La stessa operazione è scritta in più punti. Una correzione in uno va verificata negli altri.

| Operazione                                   | Dove                                                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| controlli e scrittura di un valore           | `setProp`, `setObj`                                                                                                                               |
| transform, tipo, validate alla dichiarazione | rami `initalizeStep` di `setProp` e `setObj`                                                                                                      |
| trovare lo store che possiede una prop       | `storeGetPropEntryPoint`, `storeEmitEntryPoint`, `storeEmitAsyncEntryPoint`, `watchEntryPoint`, trap `get` e `has` del proxi (per ogni strategia) |
| unire i valori degli store collegati         | `storeGetEntryPoint`, `mergeStoreFromBindInstance`                                                                                                |
| chiamare i watcher                           | `runCallbackQueqe`, `runCallbackQueqeAsync`                                                                                                       |
| accodare i computed, propri e dei parent     | `setProp`, `setObj`, `storeEmit`, `storeEmitAsync`                                                                                                |
| prenotare un `emit` solo se registrato       | `computed` e `watch` con `immediate` in `index.js` (`success` di `storeComputedEntryPoint` e `watchEntryPoint`)                                   |
| bloccare il target di un computed            | `set` e `update` in `index.js`, trap `set` del proxi, `storeComputedEntryPoint`                                                                   |
| ricavare il nome dal proxi                   | `extractkeyFromProp`, `extractKeysFromArray`                                                                                                      |

---

## 13. Dove va una correzione — checklist

1. **Quale invariante è violata?** Se nessuna, prima va capito se il comportamento è voluto: lo storico è in
   `INCOERENZE.md`.
2. **Un valore sbagliato entra o un valore giusto è rifiutato?** → §4, nell'ordine dei controlli. Ripetere in
   `setProp` e `setObj`, e per entrambi alla dichiarazione.
3. **Un watcher riceve dati sbagliati o non scatta?** → `fire-queque.js`. Controllare sincrono, `wait` e `emitAsync`.
   Se non scatta **più**, dopo un errore in console: una prenotazione rimasta alzata (I14).
4. **Un computed non si aggiorna?** → nell'ordine: la dipendenza è in `computedByProp`? La prop passa da
   `addToComputedWaitLsit`? Il target è scrivibile (§9)?
5. **Serve un nuovo blocco di scrittura?** → in `storeSetEntryPoint`, se deve valere per tutti; nell'ingresso, se il
   computed deve poter passare (§4.1).
6. **Riguarda più store?** → le due liste del legame (I11) e l'ordine inverso di destroy.
7. **Nuovo campo nel record?** → decidere se è mutato o sostituito (§2.3) e aggiungerlo a `type.d.ts`, §2.2 e
   `destroy.js`.
8. **Verifica**: `mapSnapshot` (`test/node/mob-core/store/helpers.js`) fotografa watcher e legami. Un caso nuovo va
   aggiunto lì se riguarda la pulizia.

---

## 14. Osservazioni dalla lettura

Emerse scrivendo questo documento e verificate eseguendo il codice (2026-12-19), più una rilettura a freddo del
2026-12-20 (O14). **Nessuna è aperta**: i difetti sono corretti e restano come storico, gli altri comportamenti sono
voluti.

### Difetti

- **O1 — `wait`: un watcher poteva restare con un valore vecchio. Risolto (2026-12-19, INCOERENZA 84).** Due cause: la
  voce usciva da `waitMap` dopo i callback, quindi un `set` della stessa prop al loro interno andava perso; i `wait` si
  prenotavano nello stesso giro dei sincroni, quindi il valore esterno sovrascriveva quello di un `set` annidato. Ora la
  voce esce prima dei callback e i `wait` si prenotano prima dei sincroni (§5.2).
- **O2 — Un computed con il target congelato perdeva l'aggiornamento. Risolto (2026-12-19, INCOERENZA 85).** La
  scrittura era saltata in silenzio e la dipendenza risultava già elaborata: dopo `unFreezeProp` il target restava
  vecchio. Riprodotto in MobJs con una lista filtrata da un computed e il filtro cambiato durante l'aggiornamento di
  `repeat` o `invalidate`. Ora il target saltato è segnato e ricalcolato allo scongelamento (§6.4).
- **O3 — `TypeError` al posto del warning di tipo, con `Array`, `Map` e `Set`. Risolto (2026-12-19, INCOERENZA 86).**
  `checkEquality` presumeva valori del tipo dichiarato, ma il valore iniziale può essere sbagliato e nei gruppi il
  confronto precede il controllo del tipo. Ora valori non entrambi del tipo dichiarato sono diversi. Corretto insieme:
  due `Map` con chiavi diverse e valori `undefined` risultavano uguali.
- **O4 — `wait`: `oldValue` sbagliato se il valore iniziale è `null` o `undefined`. Risolto (2026-12-19, INCOERENZA
  87).** `existing?.oldValue ?? oldValue` scambiava un `null` salvato per un valore mancante. Ora si controlla la voce,
  non il suo valore (§5.2).
- **O5 — Un computed rifiutato lasciava tracce. Risolto (2026-12-19, INCOERENZA 88).** Il controllo delle dipendenze
  circolari arrivava dopo la scrittura del valore e `index.js` prenotava l'`emit` in ogni caso. Ora il controllo
  precede il calcolo e l'`emit` parte solo se il computed è registrato (§6.1).
- **O6 — Le istanze di classe in una prop `any` perdevano il prototipo. Risolto (2026-12-19, INCOERENZA 89).** Proxi e
  `clone` copiavano ogni `[object Object]`, istanze comprese. Ora copiano solo gli oggetti semplici. Corretto insieme:
  `skipEqual` confrontava istanze e nodi per proprietà enumerabili, e due elementi DOM diversi risultavano uguali.
- **O7 — `__type: Function` rifiutava le funzioni `async` e i generatori. Risolto (2026-12-19, INCOERENZA 90).**
  `isFunction` accettava solo `[object Function]`; ora `typeof value === 'function'`. Vale anche per MobMotion e MobJs,
  che usano `MobCore.checkType`.
- **O8 — Controlli di `bindStore` incompleti. Risolto (2026-12-20, INCOERENZA 91).** Due chiamate separate non
  confrontavano i nomi dei due store, il confronto contava anche le prop dei nipoti, un ciclo di tre store era
  accettato (§8).

- **O12 — Dettagli. Risolto (2026-12-20, INCOERENZA 92).** Una scrittura via proxi sul target di un computed stampava due
  warning; il commento di `getProxi` diceva che un `bindStore` successivo non si vede; un computed con un target
  inesistente o di uno store collegato era registrato; `emitAsync` su uno store distrutto restituiva `''`.
- **O14 — Un errore nel loop successivo bloccava per sempre altri store. Risolto (2026-12-20, INCOERENZA 93).** Prima
  classificata come voluta ("un errore ferma le altre funzioni dello stesso loop"): la rilettura ha mostrato che non
  erano solo saltate. Il `fireComputed` scartato lasciava `computedRunning` alzato, il giro dei `wait` scartato lasciava
  la voce in `waitMap`: computed e `wait` di quegli store non ripartivano più, senza altri errori. Lo stesso per lo
  store il cui computed lanciava. Ora le funzioni rimaste girano al loop successivo e `fireComputed` abbassa
  `computedRunning` prima di calcolare (§2.4, I14). L'errore resta non intercettato.
- **O15 — Dopo il destroy scattava ancora un `wait` messo su uno store collegato. Risolto (2026-12-20, INCOERENZA
  94).** La voce in coda è sotto l'id dello store che possiede la prop: il destroy del parent ripuliva `waitMap` solo
  per il proprio id e l'unsubscribe, per regola, non ferma ciò che è in coda. Ora il destroy toglie anche il callback
  dalla voce dello store collegato (§5.2, §10, I12). L'unsubscribe normale non cambia.
- **O16 — La scrittura via proxi dopo il destroy lanciava `TypeError`. Risolto (2026-12-20, INCOERENZA 95).** Senza
  record la trap `set` restituiva `false`: nessun warning, ma un `TypeError` nei moduli ES. `set`, `update` e la
  lettura dal proxi uscivano invece in silenzio. Ora la trap restituisce `true` e la scrittura è ignorata (§7, §9).
- **O17 — `watch` con `immediate` su una prop inesistente: due warning. Risolto (2026-12-20, INCOERENZA 96).**
  `index.js` prenotava l'`emit` anche senza watcher registrato. Era lo schema di O5, non allineato su `watch`. Ora
  l'`emit` parte solo se il watcher è registrato (§5.3).
- **O18 — `bindStore` accettava uno store distrutto. Risolto (2026-12-20, INCOERENZA 97).** Nessun warning e un id
  senza record in `bindInstance`: un secondo bind rispondeva "già collegato", I11 non valeva per quell'id. Ora è
  rifiutato con un warning, prima degli altri controlli; come gli altri rifiuti vale per tutta la chiamata (§8).
- **O19 — Un'istanza di classe in forma breve diventava un gruppo senza warning. Risolto (2026-12-20, INCOERENZA
  98).** `{ p: new Foo() }` perdeva prototipo e campi privati in silenzio; con `__value` senza `'any'` e con `set` il
  warning c'era già. Il dato è gestito come prima, ora la dichiarazione avvisa (§3).
- **O20 — Un computed con il target congelato girava a vuoto. Risolto (2026-12-20, INCOERENZA 99).** Non un errore di
  valore: la funzione era eseguita a ogni `fireComputed` dello store, anche per cambi di prop non collegate, e il
  risultato scartato. Ora il target congelato è escluso prima del calcolo (§6.2, §6.4).

### Voluti

Confermati dall'utente il 2026-12-20: non vanno corretti.

- **O9 — `set` e `watch` dentro un watcher sincrono.** Con un `set` annidato sulla stessa prop, l'ultima chiamata
  ricevuta dai watcher successivi porta il valore **vecchio**: con `set('a', 5)` corretto a 3 dal primo watcher, il
  secondo riceve `(3, 5)` e poi `(5, 0)`. È il comportamento normale di un pub/sub sincrono; chi ha bisogno del
  valore attuale lo legge dallo store. Registrare un watcher da dentro un altro watcher è un pattern da evitare
  (utente, 2026-12-20): non è previsto e non ha garanzie. Oggi un sincrono aggiunto durante il giro viene chiamato
  subito, per come si itera la `Map`; un `wait` no, parte dal cambio successivo. Fino alla voce 84 anche il `wait`
  riceveva il valore del giro: la differenza viene dalla prenotazione dei `wait` prima dei sincroni (§5.2) ed è
  fissata da un test (`watch.test.js`), non corretta.
- **O10 — `__transform` che restituisce `null` o `undefined`**: si usa il valore grezzo. Documentato nel readme.
- **O11 — Dipendenze rilevate una volta sola**: `() => proxi.flag ? proxi.a : proxi.b` con `flag` falso non dipenderà
  mai da `a`. Documentato nel readme: con rami condizionali servono le dipendenze esplicite. La rilevazione registra
  inoltre i nomi letti da **qualunque** proxi, anche di uno store non collegato, che però non farà ripartire il
  calcolo.
- **O13 — Effetti in callback che devono essere puri (I9).** Un `destroy` dentro `__validate` viene annullato:
  `updateMainMap` rimette il record in `storeMap`. Un `set` dentro la funzione di un computed è vietato dal readme.
  Fino alla correzione di O14 perdeva anche il ricalcolo dei computed che dipendono dalla prop scritta; ora
  `fireComputed` non riscrive più il record dopo aver chiamato le funzioni e il ricalcolo parte. Resta un uso vietato.
  Caso innocuo dello stesso meccanismo: un primo `getProxi()` (o `getSelfProxi`, `getBoundedProxi`) dentro
  `__validate` o `__transform` crea un proxi che `setProp`/`setObj` perdono riscrivendo il record; la richiesta
  successiva ne crea un altro. Cambia solo l'identità: il proxi non contiene dati, entrambi leggono e scrivono lo
  store. Dentro un computed o la funzione di `update` non succede. Lasciato così (utente, 2026-12-20), fissato in
  `proxi.test.js`.
