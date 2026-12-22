# Archivio — osservazioni dei tre ARCHITETTURA.md

Storico chiuso (2026-12-14 – 2026-12-22): i punti emersi scrivendo i documenti di architettura, con le cause, le
alternative scartate e le decisioni. Era la §14 di ogni `ARCHITETTURA.md` (più la §13 di MobJs). Non si aggiorna.

- I numeri O<n> ripartono da 1 in ogni modulo. Li citano le voci di `INCOERENZE.md` (in questa cartella).
- §<n> e I<n> sono le sezioni e le invarianti dell'`ARCHITETTURA.md` del modulo in quella data.
- I comportamenti voluti ancora validi sono in ogni `ARCHITETTURA.md`, nella sezione "Comportamenti voluti", con
  numerazione propria V<n>.

---

## MobJs — incoerenze e invarianti

| #   | Invariante | Correzione                                                              | Nota sulla struttura                                                                                               |
| --- | ---------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 13  | I10        | freeze nello store                                                      | lo store è l'unica fonte del freeze (§14, O1 risolto)                                                              |
| 14  | —          | voluto, documentato                                                     | conseguenza di I9: il callback dell'evento gira dopo `tick()`                                                      |
| 15  | I2         | voluto, documentato                                                     | albero dal DOM, provenienza dei dati dal dichiarante                                                               |
| 16  | —          | router                                                                  | fuori dal modello dei componenti                                                                                   |
| 27  | I8         | `includeParentElement` per gli item rimossi                             | primitiva esistente estesa con un'opzione                                                                          |
| 28  | I14        | `!deref()?.isConnected`                                                 | stessa condizione di `delegateEvents`                                                                              |
| 62  | I7         | `nativeDOMChildren` da `currentData`                                    | una sola fonte dei dati renderizzati                                                                               |
| 63  | I11, I13   | `consumedPlaceholder` (WeakSet)                                         | stato "preso dal parse" nel modulo che possiede la coda (§14, O2)                                                  |
| 64  | I7         | `repeatContext` salvato alla creazione, riapplicato dall'invalidate     | la prima versione ricostruiva il contesto dal DOM: sostituita perché si salva la relazione alla creazione (§9)     |
| 65  | I8         | `destroyComponentInsideNodeById` sull'item e con `clean`                | allineati i percorsi di §11.1                                                                                      |
| 66  | I9         | invalidate nell'item attende `repeaterTick`                             | stessa attesa dei bind (§11.3)                                                                                     |
| 67  | I5         | `missedUpdate`/`missedProps`                                            | regola delle due fasi                                                                                              |
| 68  | I5         | `initialRender`/`initialState` nei bind                                 | stessa regola estesa ai bind (§11.2)                                                                               |
| 69  | I10        | guardia `activeRepeatMap` prima di ogni `await`                         | guardia esistente resa atomica, tolto il ripristino dello stato (§14, O6)                                          |
| 70  | I10        | contatore dei moduli + blocco dell'utente sul freeze                    | lo store resta l'unica fonte, MobJs decide quando congelare (§7.3)                                                 |
| 71  | I9         | limite unico (100.000) delle tre code                                   | implementazione unica `createTickQueue` (§7.1, §14 O7)                                                             |
| 72  | I1         | componente senza elemento: warning e componente saltato                 | il parse continua con il segnaposto successivo (§3.2, §14 O8)                                                      |
| 73  | I15, I11   | componente distrutto durante il parse: saltato, pulizia nel destroy     | fase finale solo per i vivi; `onMount` e host tolti da `removeAndDestroyById`                                      |
| 74  | I15        | `repeat()`/`invalidate()` di un componente distrutto                    | non si registrano: niente `TypeError` sullo store distrutto né moduli per un id morto                              |
| 75  | I8         | `clearNodeById` per ogni nodo svuotato                                  | primitiva unica per i quattro percorsi di §11.1 che svuotano un nodo (§14 O9)                                      |
| 76  | —          | `<slot>` dello shadow root nascosto nel segnaposto                      | regola unica per ogni segnaposto, senza toccare l'host (§1, §14 O10)                                               |
| 77  | I8, I6     | distruzione anche dei moduli non inizializzati                          | tolto il filtro `onlyInitialized` dalla primitiva esistente; inizializzazione per id dall'istanza (§14 O11, O12)   |
| 78  | I15        | controllo di esistenza dopo il parse in repeat e invalidate             | stesso controllo già usato dopo `beforeUpdate` (§5.4, §5.5)                                                        |
| 79  | I5         | aggiornamento perso del repeat = ricostruzione                          | stessa regola dell'invalidate (§5.7): nessun bind da avvisare negli item che restano                               |
| 80  | I7         | valore e indice dell'item letti dal proxi alla creazione del componente | il segnaposto porta al proxi, non a una copia dei valori (§5.6)                                                    |
| 81  | I7         | `currentRepeaterState` allineato per chiave (o per indice)              | ogni componente trova il proprio item da solo: tolto il raggruppamento per indice vecchio/nuovo (§5.4)             |
| 82  | I7         | dati del repeat allineati allo store all'inizio dell'aggiornamento      | un solo momento per `currentData` e `currentRepeaterState`, prima di ogni `await` (§5.4)                           |
| 83  | I7         | radice di ogni item sempre registrata, percorso scelto per item         | un modulo per l'item con componenti e uno per l'item nativo, usati da `addWithKey` e `addWithoutKey` (§5.4, §11.1) |

---

## MobJs — osservazioni

Punti emersi scrivendo questo documento e i diagrammi: candidati riletti con la checklist di §12, in particolare per
capire se una patch si può riassorbire nella struttura. O1–O10 sono chiusi (risolti o verificati) e restano come
storico delle decisioni e delle alternative scartate, come O11–O15.

- **O1 — Due stati del freeze. Risolto (2026-12-14).** `freezedPros` nel record del componente duplicava
  `frozenProp` dello store. Tutte le vie di scrittura (`setState`, `updateState`, `setStateById`, `updateStateById`,
  proxi) arrivano a `storeSetEntryPoint`, che dopo l'INCOERENZA 13 salta già le prop congelate: il controllo nel
  componente non cambiava l'esito di nessuna scrittura. Rimossi `freezedPros` e `getFreezePropStatus`;
  `freezePropById`/`unFreezePropById` chiamano solo lo store. Per l'overlay di debug, unico altro lettore, MobStore
  espone `getFrozenProps()`. Effetti collaterali, entrambi su chiamate già sbagliate: `setStateById` su una prop
  congelata non esportabile ora dà il warning "not exportable"; `setState` su una prop di `bindStore` congelata dà il
  warning "prop not exist", come senza freeze.
  Resta un limite che c'era già: se repeat o invalidate osservano una prop di `bindStore`, il freeze è sullo store
  dello scope e non blocca le scritture fatte direttamente sullo store collegato.
- **O2 — Stati del segnaposto. Verificato (2026-12-14): nessuna modifica.** La premessa ("libero e convertito
  sull'elemento, preso in un WeakSet") non corrisponde al codice. Il segnaposto non diventa mai "convertito":
  `convertToRealElement` crea un elemento nuovo e rimuove il segnaposto (§3.2, passo 8). `disablePlaceHolderState()`
  agisce sul nodo nuovo prima dell'inserimento, `inizializeCustomComponent()` (`active = true`) su `newElement`. Sul
  segnaposto `#isPlaceholder` resta `true` e `active` resta `false` per tutta la vita.
    - I due flag sull'elemento descrivono il **ruolo**: sostituto (`#isPlaceholder`) oppure host reale di un componente
      vivo (`active`). Non sono stati del segnaposto.
    - Gli stati del segnaposto riguardano solo la coda e stanno tutti nel modulo che la possiede
      (`modules/user-component`): in coda (`userPlaceholder`), preso dal parse (`consumedPlaceholder`), scartato
      (fuori da entrambi: delete al disconnect, poi GC).
    - Alternative scartate. Riusare `#isPlaceholder = false` alla presa mescolerebbe ruolo e coda: il segnaposto preso
      resta un sostituto letto dal parse (`getParamsFromPlaceholder`, `convertToRealElement`), e se spostato il
      `connectedCallback` entrerebbe nel ramo dell'host reale. Un flag `#consumed` sull'elemento dividerebbe lo stato
      della coda tra modulo ed elemento e farebbe dipendere il custom element dal parse.
    - Note: in `getFirstUserChildPlaceholder` il controllo `getIsPlaceholder()` è sempre vero (nel Set entrano solo
      sostituti, e il flag del segnaposto non cambia), quindi resta solo come difesa. `getAllUserChildPlaceholder`,
      `clearUserPlaceholder`, `getUserChildPlaceholderSize` e `queryFirstDepthFutureComponent` non hanno chiamanti:
      restano come utility per usi futuri (decisione dell'utente), non sono residui da togliere.
- **O3 — Meccanismo `skip` inutilizzato. Risolto (2026-12-14): rimosso.** Residuo del render a stringa. Fino a
  `403cb01f8` (2026-04-17) il render dell'item passava da `createContextualFragment`: con `skip` attivo il costruttore
  di ogni segnaposto metteva il proprio host in `inMemoryElementSet`, e su quell'insieme si impostavano gli attributi
  del repeat. Con il render a nodi reali gli attributi si impostano con `queryAllFutureComponent` + `setRepeatAttribute`
  (§5.1, §11.4). Il flag era rimasto impostato solo da `addDOMfromString`, senza chiamanti, quindi valeva sempre
  `false`. Anche lì era inutile: gli elementi di un fragment non sono connessi, quindi entrano in coda all'inserimento
  comunque, con il flag già ripristinato. L'unico effetto possibile era dannoso: il costruttore saltava `<style>` e
  `<slot>` dello shadow root.
    - Rimossi `setSkipAddUserComponent`/`getSkipAddUserComponent` e le letture nel costruttore e nel `connectedCallback`
      del segnaposto e di `<mobjs-repeat>`. `addDOMfromString` resta come utility, senza il flag. Corretti i commenti
      di `repeater/update/utils.js`.
- **O4 — `ATTR_PARENT_ID` / `#parentId` del segnaposto. Risolto (2026-12-14): rimosso.** Residuo della strategia
  di ricerca del padre precedente a `weakElementMap`. Il padre arrivava al segnaposto con l'attributo (`92ae07e54`,
  2023-09), poi con `setParentId` (`3b253fb47`, `f98f4291c`). Dal 2025-08 (`88bbefcb6`, `22983be2d`) il padre si
  ricava da `weakElementMap` (`autoDetectParentId`). `ad1cdd5e6` (2026-03-18) ha tolto la strategia vecchia, ma sono
  rimasti la costante, la lettura nel `connectedCallback`, il campo e `getParentId()`/`setParentId()` del custom
  element: nessuno scriveva l'attributo né chiamava i metodi.
    - Rimossi `ATTR_PARENT_ID`, `#parentId`, la lettura e i due metodi (anche da `web-component/type.d.ts`). Resta la
      `getParentId()` dei parametri del componente (`getParentIdById`, API pubblica): è un'altra funzione.
- **O5 — Proprietario dei componenti nel rebuild dell'invalidate. Risolto (2026-12-14): allineato allo scope.**
  L'invalidate distruggeva i componenti del contenitore partendo da `fallBackParentId ?? scope`, calcolato una volta
  all'inizializzazione con `getParentIdFromWeakElementMap(contenitore)`.
    - Storia: `1fe2e3cd4` (2024-08) lo usa nella distruzione perché allora il parse dell'invalidate riceveva
      `parentId: fallBackParentId` e i componenti nascevano figli di quel componente. `ad1cdd5e6` (2026-03) ha tolto
      `fallBackParentId` dal repeat e, nell'invalidate, solo il `parentId` passato al parse: erano rimasti il calcolo,
      il commento "used with autoDetectParentId strategy disabled only" (falso) e l'uso nella distruzione.
    - Perché lo scope basta: `destroyComponentInsideNodeById` scende ricorsivamente l'albero `child` dal punto di
      partenza, quindi da qualunque antenato di tutti i componenti del contenitore il risultato è lo stesso. Con I2
      (albero dal DOM) e I4 (contenitore dentro l'elemento dello scope, verificato dal controllo di coerenza) lo
      scope è un antenato. Cambiava solo il percorso: più corto con il contenitore nello slot di un figlio, più lungo
      con il contenitore radice dello scope (la ricerca parte da `parentNode`, quindi trovava il **padre** dello
      scope).
    - Effetto collaterale trovato: il calcolo era l'unica chiamata a `getInvalidateParent` prima del primo
      aggiornamento, quindi era lui a rimuovere `<mobjs-invalidate>` e la voce di `invalidateIdHostMap` (§5.2). Ora è
      una chiamata esplicita, commentata, all'inizio di `inizializeInvalidateWatch`. `transit-maps.test.js` controlla
      che la mappa sia vuota.
    - Caso coperto dai test: `repeat-invalidate.shared.js` (`keyed-slot`/`unkeyed-slot`), invalidate nello slot del
      `Layout` radice dell'item, dichiarato dall'host. È il caso in cui i due punti di partenza differiscono.
- **O6 — Doppia protezione del repeat. Risolto (2026-12-14): non era doppia, erano due bug (INCOERENZE 69, 70).**
  Freeze e `activeRepeatMap` proteggono cose diverse: il freeze le scritture, `activeRepeatMap` l'avvio di un secondo
  aggiornamento dello stesso repeat (`emit`, prop di `bindStore`). Verificato con sonde nel browser:
    - la guardia controllava prima di `await beforeUpdate()` e registrava dopo. Un `emit` durante il `beforeUpdate`
      avviava un secondo aggiornamento in parallelo: con key il DOM perdeva le righe (vuoto con stato `c,d`; 5 casi su
      12 in una sequenza casuale). Ora controllo e registrazione sono insieme all'inizio di `onUpdate`;
    - il ramo "repeat già in corso" scongelava la prop dell'aggiornamento in corso e ripristinava lo stato con
      `setState(previous, { emit: false })`. Con il freeze contato il ripristino non serve più (una scrittura non può
      arrivare; con `emit` il valore è lo stesso) e per una prop di `bindStore` falliva con un warning: tolto, insieme
      al parametro `setState` di `watchRepeat`;
    - il freeze era un flag per prop: un invalidate veloce sulla stessa prop la scongelava mentre il repeat era ancora
      nel `beforeUpdate`, e un `setState` passava. Ora è contato (§7.3).
    - Valutato e scartato: bloccare `emit` sulle prop congelate in MobStore. Chiudeva il caso riprodotto ma cambiava
      la semantica pubblica (il freeze blocca le scritture, non le reazioni) e non copriva le altre cause.
    - Resta un limite già noto (O1): con una prop di `bindStore` il freeze è sullo store dello scope; una scrittura
      sullo store collegato durante l'aggiornamento viene scartata dalla guardia e va persa per il repeat.
- **O7 — Tre code identiche. Risolto (2026-12-14): implementazione unica.** `tick.js`, `tick-repeater.js` e
  `tick-invalidate.js` erano la stessa implementazione copiata, diversa solo per Map, nome nel warning, limite e due
  helper `is*QuequeEmpty` (senza chiamanti). Ora sono istanze di `createTickQueue` e conservano i nomi esportati: i
  chiamanti, `MobJsInternal` e i test non cambiano; `isEmpty` è disponibile per tutte e tre (`isTickQuequeEmpty`
  nuovo).
    - Il limite era diverso e non per scelta: `tick` è passato da 1000 a 100.000 (`d5779b341`, `322fbff5c` "global tick
      need higher maxQuequeSize"), `repeaterTick` e `invalidateTick` erano rimasti a 1000. Una lista con più di 1000
      righe con un repeat o un invalidate per riga sulla stessa prop (es. il benchmark `repeat-key-nested`) mette in
      coda un aggiornamento per riga con un solo `setState`: falso warning "Likely an infinite watch loop" e coda
      svuotata, quindi attese risolte in anticipo (INCOERENZA 71). Ora 100.000 per tutte e tre (`tick-queue-limit.test.js`, rosso
      prima).
- **O8 — Uscita anticipata del parse. Risolto (2026-12-14): si salta solo il componente (INCOERENZE 72–74).** Il
  `return` scattava quando `convertToRealElement` non restituiva un elemento e saltava la fase finale per tutti i
  componenti del parse. Verificato con sonde nel browser:
    - casi che lo attivano: funzione-componente che restituisce `''` o solo testo (sincrono, sempre); segnaposto
      uscito dal DOM durante l'await di una funzione-componente async (componente distrutto da un modulo esterno,
      perché il destroy rimuove il segnaposto, o rimosso dal codice utente). Il router non c'entra: il cambio rotta è
      bloccato durante il caricamento;
    - effetti con `[A][X][B]`: A vivo senza onMount e con l'invalidate mai inizializzato; B segnaposto nel DOM per
      sempre; record di X zombie; `onMountCallbackMap` che cresce a ogni occorrenza, residui in `invalidateIdHostMap` e
      `currentRepeaterValueMap`;
    - il caso del commento (contenitore ricostruito da un invalidate esterno) era giusto per DOM e `componentMap`, ma
      lasciava le callback `onMount` dei componenti distrutti prima del montaggio: il destroy non le toglieva
      (`removeOnMountCallbackReference` esisteva senza chiamanti). Sotto la stessa causa: il codice dopo l'await di
      un componente distrutto chiamava `repeat()` sullo store distrutto → `TypeError`, parse interrotto, code del
      repeat mai liberate (INCOERENZA 74).
    - Correzione: si salta il solo componente (warning se non ha restituito un elemento, decisione dell'utente: è un
      errore); fase finale solo per i componenti ancora in `componentMap`; il destroy toglie callback `onMount` e host
      dei moduli mai inizializzati; `currentRepeaterValueMap` nella rete di sicurezza del cambio rotta;
      `repeat()`/`invalidate()` di un componente distrutto restituiscono `[]` senza registrarsi.
    - Test: `parse-skip-component.test.js` (5 test, rossi sul codice precedente).
- **O9 — `renderComponent` con `clean` e `removeDOM`. Risolto (2026-12-14): primitiva unica `clearNodeById`
  (INCOERENZA 75).** Distruggevano solo i componenti nel nodo. Il caso è possibile: un nodo del template che contiene
  un repeat o un invalidate dichiarato dal componente stesso. Verificato con sonde nel browser:
    - `removeDOM` sul contenitore di un invalidate: il modulo restava vivo e al cambio successivo riscriveva nel nodo
      svuotato;
    - `removeDOM` su un nodo che contiene il contenitore: modulo registrato con il contenitore staccato fino alla
      distruzione del componente;
    - `renderComponent` (`clean` è il default) sul contenitore di un repeat con key: il repeat credeva vivi gli item
      distrutti (DOM `r3` con stato `r1..r3`) e al giro dopo staccava il componente reso da `renderComponent`, che
      restava in `componentMap`.
    - Correzione: la sequenza moduli → componenti → DOM era già scritta due volte (rebuild dell'invalidate, `clean`
      del repeat). Ora è `clearNodeById`, usata dai quattro percorsi (§11.1); per `renderComponent`/`removeDOM` con
      `includeContainer: true`. Rebuild e `clean` invariati nel comportamento.
    - Test: `clear-node-modules.test.js` (3 test, rossi sul codice precedente).
- **O10 — `visibility: hidden` del segnaposto per gli slot con nome mai applicato. Risolto (2026-12-15): nessun
  segnaposto mostra il suo contenuto (INCOERENZA 76).** Il ramo nel costruttore era morto da quando la lettura degli
  attributi è passata al `connectedCallback` (`#slotPosition` sempre `undefined`; introdotto in `6f2f82e27`, quando si
  leggevano nel costruttore). Verificato con sonde nel browser:
    - il salto visivo esiste: lo shadow root dei componenti ha un `<slot>`, quindi anche un segnaposto mostra il suo
      contenuto light. Durante un await del parse si vede grezzo nella posizione finale, o dentro lo slot con nome del
      padre;
    - spostare il ramo nel `connectedCallback` sarebbe stato un bug: `transferAllAttributes` accoda lo `style` del
      segnaposto a quello del componente reale, che sarebbe rimasto con `visibility: hidden`;
    - correzione (decisione dell'utente: tutti i segnaposto, non solo quelli con slot con nome): il `<slot>` interno è
      nascosto dal costruttore e mostrato da `disablePlaceHolderState`/`inizializeCustomComponent`. L'host non cambia.
      Tolto il ramo morto.
    - Test: `placeholder-hidden-content.test.js` (rosso sul codice precedente per il caso durante l'await).
- **O11 — Moduli non ancora inizializzati in un nodo svuotato. Risolto (2026-12-15, INCOERENZE 77, 78).** Trovato nel
  check di coerenza dopo O6–O10. `clearNodeById` e `destroyNested*` cercavano solo i moduli inizializzati: un modulo
  tra fase A e fase B sopravviveva allo svuotamento del suo nodo (I8) e veniva inizializzato dopo. Verificato con sonde
  nel browser:
    - `removeDOM`/`renderComponent` in `onMount` su un nodo con un modulo del componente: `onMount` precede
      `initializeModule` (§3.3), il modulo riscriveva nel nodo svuotato;
    - un repeat o invalidate distrutto durante l'await del suo parse (serve un componente async nel contenuto) non
      ricontrollava l'esistenza (I15) e inizializzava il modulo annidato sul contenitore staccato: istanza e watcher in
      più fino alla distruzione dello scope.
    - Perché distruggere anche i non inizializzati è sicuro: un modulo non inizializzato con il contenitore nel nodo è
      sempre contenuto che sta per sparire. Il modulo che svuota il proprio contenitore è inizializzato e non può
      ripartire mentre il suo parse attende (`isWatchRunning`, `activeRepeatMap`), quindi non trova moduli del proprio
      render in corso; a fine parse dello scope i moduli si inizializzano tutti nello stesso passo sincrono.
    - Correzione: tolto il filtro sui soli inizializzati da `getRepeatOrInvalidateInsideElement` (la distruzione prende
      tutti i moduli); repeat e invalidate ricontrollano l'esistenza dopo il parse: liberano guardia, freeze e code,
      senza `afterUpdate` né `inizializeNested*`. Le due toppe della prima versione (guardia di esistenza dentro
      `initializeModule`, `delete` dell'host in `*IdHostMap`) sono state riassorbite in O12 e O13.
    - Test: `uninitialized-modules-cleared.test.js` (4 test, rossi sul codice precedente; ogni parte della correzione
      verificata togliendola).
- **O12 — Chi tiene le funzioni di inizializzazione. Risolto (2026-12-15): inizializzazione per id.** Il parse
  raccoglieva le `initializeModule` dei moduli dello scope al passo 10, prima di `onMount`, e le chiamava nella fase
  finale. Ogni closure doveva quindi difendersi da sola: un flag locale `isInizialized` e, dopo la 77, un controllo di
  esistenza. L'istanza sapeva già entrambe le cose (`initialized`; nessuna istanza dopo il destroy).
    - Ora nessuno conserva le funzioni: fase finale e `inizializeNested*` inizializzano per id
      (`initializeRepeatById`/`initializeInvalidateById`, `initialize*ByScopeId`), leggendo l'istanza in quel momento.
      Tolti i due flag e le due guardie, `getRepeatFunctions`/`getInvalidateFunctions` e `initializeModule` dal
      risultato di `getRepeatOrInvalidateInsideElement`.
    - Test: `uninitialized-modules-cleared.test.js` (`removeDOM` in `onMount`: nessun `afterUpdate` né watcher per il
      modulo distrutto). La doppia inizializzazione non è raggiungibile dai test: la protezione è `initialized`.
- **O13 — `*IdHostMap` parallele alle istanze. Risolto (2026-12-15): l'host è un campo dell'istanza.**
  `repeatIdHostMap`/`invalidateIdHostMap` avevano la stessa chiave dell'istanza del modulo. Le INCOERENZE 73 e 77
  avevano aggiunto quattro `delete` per tenerle allineate in ogni percorso di distruzione.
    - Ora `host` sta nell'istanza (§2.1, regola di §9: la relazione si salva nel record che esiste già) e sparisce con
      lei. Tolte le due mappe, i quattro `delete`, gli export di `MobJsInternal` e le righe dell'overlay di debug.
    - Valutato e scartato: far rimuovere l'host da solo nel `connectedCallback`. Deve restare fino
      all'inizializzazione, perché uno spostamento (slot) registra di nuovo il contenitore (§5.2).
    - Test: `assertModulesConsistent` segnala un host non consumato in ogni istanza (`modules-check.test.js`; rosso
      togliendo l'azzeramento di `host` in `getRepeatParent`/`getInvalidateParent`). Le due mappe escono da
      `transit-maps.test.js`.
- **O14 — Uscite dell'aggiornamento copiate. Risolto (2026-12-15): `releaseUpdate`.** "Scongela ed esci dalle code"
  era scritto quattro volte nell'invalidate e due nel repeat (con `removeActiveRepeat`); le uscite anticipate
  dell'invalidate non azzeravano `isWatchRunning`.
    - Ora ogni aggiornamento crea all'ingresso la sua `releaseUpdate` (guardia, freeze, code) e ogni uscita la chiama
      (I9, I10). Repeat: ordine invariato. Invalidate: nel percorso normale i moduli annidati si inizializzano prima
      di `releaseUpdate` (prima l'uscita dalle code li precedeva e lo scongelamento li seguiva): tutto nello stesso
      passo sincrono, quindi `tick()` e le scritture non vedono differenze; un `emit` dal primo `afterUpdate` di un
      modulo annidato ora trova la guardia ancora attiva.
    - Test: `repeat-concurrent-update.test.js` e `invalidate.test.js` (rossi togliendo lo scongelamento da
      `releaseUpdate`).
- **O15 — Fuzz di concorrenza con componenti asincroni. Risolto (2026-12-15, INCOERENZE 79–82).** I fuzz esistenti
  avevano `beforeUpdate` asincrono ma componenti sincroni: il parse durava solo microtask e un secondo aggiornamento
  non poteva cadere dentro. `repeat-invalidate-async-fuzz-*.test.js` aggiunge funzioni-componente asincrone (punto di
  await A, §3.2) e aggiornamenti successivi a distanze casuali, anche sulla stessa prop. Due seed su tre rossi al primo
  giro. Le quattro cause hanno la stessa radice: per un item esistevano copie dei dati scritte in momenti diversi
  (attributi del segnaposto al render, `currentData` dopo `beforeUpdate`, `currentRepeaterState` dopo il parse), e un
  `await` in mezzo le lasciava disallineate.
    - 79: aggiornamento perso del repeat recuperato con il diff, bind degli item rimasti mai avvisati → ora
      ricostruzione (§5.7).
    - 80: componente nato da un segnaposto rimasto in attesa mentre il repeat si aggiornava → ora legge il proxi alla
      creazione (§5.6).
    - 81: componenti nuovi in un item già esistente facevano perdere l'allineamento a quelli vecchi (il raggruppamento
      per indice assumeva componenti nuovi solo in item nuovi) → ora ogni componente trova il proprio item per chiave
      o per indice. Tolti `getOrderedChunkByCurrentRepeatValue` e il prefisso `_` di `chunkIdsByCurrentValue`.
    - 82: durante `beforeUpdate` il proxi leggeva la lista precedente → ora `currentData` e `currentRepeaterState` si
      allineano nello stesso passo sincrono del cambio di stato (§5.4 punto 2).
    - Risultato sul flusso: un solo momento di scrittura (inizio dell'aggiornamento) e una sola fonte per i componenti
      nuovi (il proxi). Il passo "aggiorna `currentRepeaterState` dopo il parse" non esiste più.
    - Cambio di comportamento accettato con la 79: se la lista cambia tra il primo render del repeat e il suo watcher
      (es. `setState` in `onMount`), gli item del primo render vengono distrutti e ricreati invece di essere riusati.
    - Test: `async-parse-missed-update.test.js` (deterministico, rosso sul codice precedente; ogni correzione
      verificata togliendola), tre file di fuzz, più 16 seed extra da 25–30 passi in tre varianti, verdi.

---

## MobStore — osservazioni

Emerse scrivendo questo documento e verificate eseguendo il codice (2026-12-19), più una rilettura a freddo del
2026-12-20 (O14). **Nessuna è aperta**: i difetti sono corretti e restano come storico, gli altri comportamenti sono
voluti.

### MobStore — Difetti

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

### MobStore — Voluti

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

---

## Raf-utils — osservazioni

Emerse scrivendo questo documento e **riprodotte eseguendo il codice** con il clock finto (2026-12-22). O1–O4,
O6–O9 e O12 sono corrette e restano come storico; O5, O10, O11 e O13 sono comportamenti voluti. Nessuna osservazione aperta.

### Raf-utils — Difetti

- **O1 — Un errore in una funzione fermava il loop per sempre. Risolto (2026-12-22, INCOERENZA 100).** Il resto del giro
  non girava e `isFrameRuning` restava vero: con un `throw` nel `subscribe` di un tween nessuna animazione della pagina
  ripartiva più. Ora il giro interrotto riprende al loop successivo (§4.4, I11). L'errore resta non intercettato.
- **O2 — Un subscriber della cache che si fermava da solo falsava il contatore. Risolto (2026-12-22, INCOERENZA 101).**
  `handleCache.fire` toglieva la voce dopo aver chiamato la funzione: con `tween.stop()` nel proprio `subscribeCache` era
  scalata due volte. Con il contatore negativo il loop si fermava prima delle ultime consegne, anche di animazioni non
  collegate (ultimo elemento di uno stagger a 93,4 invece di 100). Ora la voce esce prima (§6, I8).
- **O3 — Il ritorno alla tab poteva sembrare un calo di prestazioni. Risolto (2026-12-22, INCOERENZA 103).** Con
  `visible` prima del primo frame, la durata dell'assenza entrava nella finestra di `realFps` come 100ms e i segnali si
  alzavano per 4 secondi. Lo stesso dopo un cambio di workspace, che non manda nessun evento. Ora un'interruzione non
  entra nella finestra (§8.3).
- **O4 — Un solo frame lungo bastava ad alzare i segnali. Risolto (2026-12-22, INCOERENZA 103).** Nove frame regolari
  più uno da 100ms davano 40 a 60Hz (soglia 48) e 57 a 120Hz (soglie 96 e 72). Ora il frame più lungo conta quanto il
  secondo.
- **O6 — Spring e lerp correvano alla velocità sbagliata quando `fps` non era quello vero. Risolto (2026-12-22,
  INCOERENZA 102).** Avanzavano di `1 / fps` a ogni frame. Succedeva prima della misura iniziale (a 120Hz metà corsa in
  167ms invece di 308), con un refresh diverso da quello misurato (617 invece di 333) e, a qualunque frequenza, per un
  secondo dopo un calo di prestazioni (183 invece di 333). Ora avanzano di `delta` (§7.1). Lo stagger usa ancora
  `instantFps`: gli serve la frequenza, e il tween attende `useFps()`.
- **O7 — Cache: `unFreeze` poteva creare una chiave nel passato. Risolto (2026-12-22, INCOERENZA 104).** Valore mai
  consegnato e loop acceso per sempre. Con le API pubbliche bastava `resume()` di un tween, o di una sync timeline, dal
  `subscribeCache` di un altro tween registrato dopo. Riguardava anche `update` su un subscriber in pausa: in ritardo
  dei frame già passati in pausa, oppure mai consegnato se il loop si era fermato nel frattempo. Ora vedi §6.1.
- **O8 — Una distanza decimale, `NaN` o `Infinity` non coincideva mai con il contatore. Risolto (2026-12-22, INCOERENZA
  105).** La funzione non girava e il loop restava acceso, senza warning. Valeva per `useFrameIndex` e per
  `useCache.update`. Lo stagger arrotonda, quindi riguardava solo chi li chiama con un valore calcolato. Ora vedi §5.1.
- **O9 — Codice morto e commenti sbagliati. Risolto (2026-12-22).** Nessun cambio di comportamento.
    - tolti `handleFrame.addMultiple`, mai usata, i rami `typeof globalThis === 'undefined'` (`time.js`, `initFrame`),
      mai veri, e `defaultTimestep`;
    - `modules.js` descriveva i segnali come "sotto i 2/5" e "sotto 1/5" del massimo: sono 3/5 e 4/5 (§8.3), cioè un calo
      **di** 2/5 e **di** 1/5;
    - `events.json`, `type.d.ts` e `getInstantFps` parlavano di una misura di 30 frame: è il minimo (10 scartati più 20
      misurati), con la soglia dei 400ms sono circa 35 a 60Hz e 60 a 120Hz (§8.1);
    - il commento di `currentFrameLimit` diceva 10000, il valore è 10 milioni (§9.3).
- **O12 — `useCache.update` su una chiave occupata ignorava il valore nuovo. Risolto (2026-12-22, INCOERENZA 106).** Con
  due `draw` di un sequencer nello stesso frame `subscribe` finiva sull'ultimo valore, `subscribeCache` restava sul
  primo. Ora vince l'ultimo e il contatore non cambia (§6, I8).

### Raf-utils — Comportamenti voluti

Confermati dall'utente (2026-12-22): non vanno riproposti come difetti.

- **O5 — `maxFps` non scende mai. Voluto.** Passando da 120 a 60Hz i segnali restano alzati, anche se tutto è fluido.
  Per un breve periodo il riferimento scendeva dopo un secondo di frame regolari (INCOERENZA 103), poi è stato tolto: a
  120Hz un carico che fa perdere un frame su due dà 60fps regolari, uguali a uno schermo a 60Hz, e il segnale si spegneva
  dopo 4 secondi con il calo ancora in corso. **Il calo ha la precedenza sul cambio di monitor.**
- **O10 — `useNextTick`, `useNextFrame` e `useCache.update` non accendono il loop. Voluto.** Il loop non è continuo:
  gira solo quando serve e si ferma quando tutte le code sono vuote (I4), come controllano i test su `pendingFrames()`.
  A loop fermo la funzione aspetta che qualcun altro lo accenda: con l'API pubblica `sequencer.draw({ partial })`
  chiamato a loop fermo non aggiorna nulla fino al frame successivo di qualcun altro.
- **O11 — `useFrame` dentro `useFrame` gira nello stesso frame**, e `useNextTick` dentro `useNextTick` nello stesso tick.
  **Non è un pattern valido**: una funzione che si richiama così blocca la pagina. Per un ciclo vedi §5.2. Il primo è
  fissato da un test.
- **O13 — `instantFps` si misura solo al caricamento. Voluto.** Se poi cambia la frequenza dello schermo lo stagger usa
  ancora quella vecchia: con `each: 5` il ritardo tra due elementi passa da 83 a 167ms (da 120 a 60Hz) o a 42ms (da 60 a
  120Hz), fino al ricaricamento della pagina. I valori finali sono giusti. Aggiornarlo dai frame del loop ha lo stesso
  difetto di O5: un calo regolare sarebbe preso per un cambio di monitor.
