# MobJs — architettura e invarianti

Documento interno. Descrive la logica astratta della libreria: chi possiede quale stato, in che ordine succedono le
cose, quali regole devono valere sempre. Serve a due cose:

- decidere **dove** va una correzione, usando i meccanismi che esistono già invece di aggiungere strutture parallele
  (§12);
- rileggere il codice esistente per trovare correzioni "a sé stanti" che si possono riassorbire nella struttura.

Descrive solo il presente: come si è arrivati qui, e le alternative scartate, sono in `test/docs/archivio/`.

Se documento e codice non coincidono vale il codice: si aggiorna il documento. I riferimenti sono a funzioni e file
(percorsi relativi a `src/js/mob/mob-js/`), non a numeri di riga. Stato del codice: 2026-12-15 (`c0113c08d`); per i
bind (§2.1, §6, §9, I14), le mosse nel DOM del repeat (§5.4), la rimozione degli item (§11.1), i ref (§6) e i
callback dei custom element (V10) 2026-12-24.

Documenti collegati:

- `doc/README.md`: filosofia (Map/Set, accesso 1:1, custom element che si registrano da soli);
- `queue/readme.md`: chi scrive e chi legge le code;
- `test/docs/MOB-JS.md` §5: elenco completo dello stato globale, mappe di passaggio, controllo di coerenza;
- `test/infra/mob-js-modules-check.js`: le invarianti di repeat/invalidate in forma eseguibile;
- `test/docs/INCOERENZE.md`: incoerenze ancora aperte.

Diagrammi (rimandano alle sezioni con § e alle invarianti con I). Sono generati da `doc/diagrams/` con
`node src/js/mob/mob-js/doc/diagrams/build.js`: quando questo documento cambia, si aggiornano lì e si rigenerano.

- `doc/architettura-panoramica.svg`: ingressi, passi del parse (fase A e fase B), aggiornamenti, stato globale per
  durata con badge colorati in ogni passo, distruzione;
- `doc/architettura-aggiornamento.svg`: un `setState` nel tempo. Mostra i rami asincroni di repeat, invalidate
  nell'item, bindProps, bindText ed eventi; quando ognuno è in coda e quale coda attende; quando la prop è congelata;
- `doc/architettura-bind.svg` (in §6): la vita di `bindText`, `bindObject` e `bindEffect`, dal render allo scollegamento.

![Panoramica](./architettura-panoramica.svg)

![Aggiornamento nel tempo](./architettura-aggiornamento.svg)

---

## 1. Il modello in breve

1. **Segnaposto → elemento reale.** Ogni componente entra nel DOM come custom element segnaposto
   (`web-component/user-component.js`). Il `connectedCallback` legge gli attributi e lo mette in coda
   (`userPlaceholder`). La libreria non cerca i componenti: sono loro a mettersi in coda. Un segnaposto non mostra il
   suo contenuto light: il `<slot>` del suo shadow root è nascosto finché l'elemento non diventa il componente reale
   (`disablePlaceHolderState`/`initializeCustomComponent`).
2. **Parse.** `parseComponentsWhile` prende il primo segnaposto in coda dentro un contenitore, crea il record del
   componente, esegue la funzione-componente, sostituisce il segnaposto con il DOM restituito e ripete. Il DOM
   restituito può contenere altri segnaposto: entrano in coda e li prendono le iterazioni successive (ordine
   preorder).
3. **Due fasi per ogni modulo reattivo.** Dentro la funzione-componente i moduli (`repeat`, `invalidate`, `bindText`,
   `bindObject`, `bindProps`, …) producono **subito**, in modo sincrono, il primo render. Il watcher sullo stato si
   attacca **dopo**, a fine parse. Lo stato cambiato nel frattempo si recupera quando nasce il watcher (§5.7). Il
   render non si ritarda mai.
4. **Scope e contenitore.** Un `repeat`/`invalidate` appartiene al componente che lo dichiara: lo **scope**. La
   funzione `repeat`/`invalidate` arriva dall'oggetto di parametri di quel componente, quindi anche un modulo creato
   dentro l'item di un altro repeat appartiene allo stesso scope. Il modulo vive in un **contenitore** dedicato: il
   genitore DOM del suo segnaposto. La coppia (scope, contenitore) è l'indirizzo con cui la libreria trova moduli e
   componenti da inizializzare o distruggere (§9).
5. **Code.** Ogni aggiornamento asincrono che cambia il DOM si registra in una coda (`tick`, `repeaterTick`,
   `invalidateTick`). Chi deve leggere un DOM stabile aspetta la coda giusta. Le attese formano una gerarchia senza
   cicli (§7).
6. **Parse su richiesta via `mainStore`.** Repeat, invalidate e `renderComponent` chiedono un nuovo parse impostando
   `MAIN_STORE_PARSER_ASYNC` e chiamando `emitAsync`: è un pub/sub che evita le dipendenze circolari
   (`parse/index.js`, `initParseWatcher`).

---

## 2. Stato globale

Tutto lo stato è a livello di modulo e vive per tutta la durata della pagina. L'elenco completo è in
`test/docs/MOB-JS.md` §5; qui ci sono le strutture che contano per la logica, divise per durata.

### 2.1 Durabili: vivono quanto il componente o il modulo

| Struttura                                       | Chiave → valore                   | Scrive                                                                        | Pulisce                                                                                                         |
| ----------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `componentMap`                                  | id → record del componente        | `addComponentToStore` (parse), poi le funzioni in `component/action/`         | `removeAndDestroyById`                                                                                          |
| `weakElementMap`                                | elemento reale → id               | `setElementById` (parse)                                                      | GC                                                                                                              |
| `instanceMap`                                   | instanceName → id[]               | `addComponentToStore`                                                         | `removeAndDestroyById`                                                                                          |
| `nonPersistentComponentSet`                     | id dei componenti non persistenti | `addComponentToStore`                                                         | `removeAndDestroyById`; `removeCancellableComponent` li distrugge tutti al cambio rotta                         |
| `repeatIdsMap` / `invalidateIdsMap`             | scopeId → `[{ repeatId }]`        | `repeat()` / `invalidate()` in `parse/steps/get-params-for-component.js`      | `removeRepeatByRepeatId` filtra (l'array vuoto resta, voluto); `removeRepeaterId` toglie la chiave con lo scope |
| `repeatInstancesMap` / `invalidateInstancesMap` | moduleId → istanza del modulo     | creazione, `setParentRepeater`/`setParentInvalidate`, `set*` in `action/set/` | `destroyNestedRepeat`/`destroyNestedInvalidate`, `removeRepeaterId`/`removeInvalidateId`                        |

Fuori tabella perché senza pulizia esplicita: `freezeHolders` (`component/action/freeze.js`), WeakMap store →
`{ modules, user }`. Dice chi tiene congelata ogni prop (§7.3); la scrivono `freezePropById`, `unFreezePropById` e
`setUserFreezeById`, la voce sparisce con lo store.

Lo stesso vale per `moduleContainers` (`modules/module-containers/index.js`), WeakMap contenitore → id dei repeat e
invalidate che renderizzano lì dentro. Serve ai bind per sapere quali moduli possono togliere il loro nodo (§6). La
scrivono `setParentRepeater` e `setParentInvalidate` con `setModuleContainer`; la voce sparisce con il nodo. L'id di un
modulo distrutto può restare finché vive il contenitore: chi legge passa dall'istanza, che non c'è più, e lo salta.

**Record del componente** (`component/type.d.ts`), i campi che contano per la logica:

- `element`: il segnaposto fino a `setElementById`, poi l'elemento reale;
- `parentId`, `child` (componentName → id[]): l'albero, ricavato dal DOM (§4);
- `state`: lo store MobStore del componente. Ospita anche i watcher di tutti i moduli dichiarati dal componente;
- `persistent`;
- contesto del repeat: `componentRepeatId`, `currentRepeaterState` (`{ current, index }`), `repeaterInnerWrap`
  (radice dell'item quando il componente non è la radice), `key`, `repeatPropBind`;
- `parentPropsWatcher`: unwatch di `bindProps` e `watchParent`, chiamati per primi alla distruzione;
- `bindEventsHandlers`, `refs`, `methods`, `destroy`. Il freeze non sta nel record: è nello store (`state`, §7.3).

**Istanza di repeat** (`modules/repeater/type.d.ts`): `element` (contenitore), `host` (`<mobjs-repeat>`, fino al primo
accesso al contenitore, §5.2), `scopeId`, `observed` (una prop),
`initialized`, `initializeModule`, `unsubscribe` (una funzione), `currentData` (lista del repeat, deduplicata per key:
segue lo store appena lo stato cambia, §5.4), `indexByKey` (key → posizione in `currentData`, vuota senza key; scritta
insieme a `currentData` da `setRepeaterInstancesCurrentData`, unico punto),
`componentChildren` (id dei componenti con quel `componentRepeatId`), `nativeDOMChildren` (radice di ogni item, usata per gli item
senza componenti).

**Istanza di invalidate** (`modules/invalidate/type.d.ts`): `element`, `host`, `scopeId`, `observed` (più prop),
`initialized`, `initializeModule`, `unsubscribe` (una per prop), `repeatContext` (item del repeat che lo contiene, §5.6).

### 2.2 Di passaggio: vuote a code ferme

Schema comune: il render restituisce un id (attributo o segnaposto) e salva i dati in una mappa; il parse li consuma
e cancella la voce (delete on read). A code ferme devono essere vuote (`transit-maps.test.js`).

| Struttura                                                    | Produce                                           | Consuma                                                                   |
| ------------------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------- |
| `userPlaceholder`                                            | `connectedCallback` del segnaposto                | `getFirstUserChildPlaceholder` (parse)                                    |
| `staticPropsMap`                                             | `staticProps()`                                   | `getPropsFromParent` (in `getParamsFromPlaceholder`)                      |
| `currentRepeaterValueMap`                                    | `setRepeatAttribute` (render dell'item)           | `getComponentRepeaterState` (in `getParamsFromPlaceholder`)               |
| `bindPropsMap`, `bindComponentTobindId`                      | `bindProps()`                                     | `addCurrentIdToBindProps` (apply iniziale), `applyBindProps` a fine parse |
| `bindEventMap`                                               | `bindEvents()`                                    | `applyBindEvents` (parse)                                                 |
| `tempDelegateEventMap`, `eventToAdd`                         | `delegateEvents()`                                | `applyDelegationBindEvent` (fine parse)                                   |
| `bindEffectMap`                                              | `bindEffect()`                                    | `applyBindEffect`, `applyBindEffectFromComponent`                         |
| `bindTextToInitializeMap`/`PlaceholderMap` (e `bindObject…`) | `bindText()`/`bindObject()` + `connectedCallback` | `switchBindTextMap`/`switchBindObjectMap` (fine parse)                    |
| `onMountCallbackMap`                                         | `onMount()`                                       | `fireOnMountCallback`; `removeAndDestroyById` se mai montato              |
| `slotPlaceholder`                                            | `connectedCallback` di `<mobjs-slot>`             | `convertToRealElement`, svuotata dopo ogni conversione                    |
| `activeRepeatMap`                                            | `watchRepeat`, inizio aggiornamento               | `watchRepeat`, fine aggiornamento                                         |

Rete di sicurezza: `removeOrphanTempIds` a ogni cambio rotta svuota `staticPropsMap`, `bindEventMap`, `bindPropsMap`,
`bindComponentTobindId`, `currentRepeaterValueMap` (valori di item i cui segnaposto sono usciti dal DOM prima di essere
creati). Un residuo in queste mappe sparisce alla rotta successiva: per vederlo serve il controllo assoluto a pagina
montata.

### 2.3 Registri degli eventi delegati

`eventDelegationMap` (WeakMap elemento → eventi), `eventTargetRefs` (tipo → WeakRef[]), `activeHandlers`,
`eventRegistered`. Un solo listener per tipo di evento sulla root. La potatura (`cleanDelegateEvent`) è pigra: gira alla
fine di ogni parse.

### 2.4 Code e lock

`queue`, `repeaterQueue`, `invalidateQueue` (§7). `shouldFireEvent` (`modules/common-event.js`): lock "un evento per
tick" condiviso da `bindEvents` e `delegateEvents`.

### 2.5 `mainStore`

`activeRoute`, `activeParams`, `beforeRouteChange`, `afterRouteChange`, `routeIsLoading`, `parserAsync`. `parserAsync`
è il canale per chiedere un parse: dopo ogni uso torna al valore di default (`resetMainStoreAsyncParser`) per non
trattenere l'elemento.

### 2.6 Configurazione

`componentListMap`, `availableComponent`, `availableComponentTag` (registrazione dei tag, `createComponent` →
`useComponent`); `defaultComponent` (`scoped`, `maxParseIteration`, `debug`); `parse/strategy.js` (slot via query o
via `slotPlaceholder`).

---

## 3. Il parse

### 3.1 Punti d'ingresso

| Chiamante                                        | Contenitore                 | `persistent`                                    |
| ------------------------------------------------ | --------------------------- | ----------------------------------------------- |
| `initializeApp`                                  | root con il wrapper         | `true`                                          |
| `loadPage`                                       | contenuto della rotta       | `false`                                         |
| `updateRepeater` (via `MAIN_STORE_PARSER_ASYNC`) | contenitore del repeat      | ereditato dallo scope (`componentIsPersistent`) |
| `initializeInvalidateWatch` (idem)               | contenitore dell'invalidate | ereditato dallo scope                           |
| `renderComponent` (idem)                         | `attachTo`                  | ereditato dal componente                        |

### 3.2 Un'iterazione (`parse/parse-function-while.js`)

1. `getFirstUserChildPlaceholder(element)`: primo segnaposto in coda contenuto in `element`. Lo toglie dalla coda e lo
   segna come preso (`consumedPlaceholder`): se un repeat lo sposta prima della conversione, il `connectedCallback` non
   lo rimette in coda.
2. `getParamsFromPlaceholder`:
    - l'id, generato nel costruttore del segnaposto;
    - `parentId`, con `getParentIdFromWeakElementMap`: primo antenato DOM registrato in `weakElementMap`;
    - i props: dataset + `staticProps`, filtrati su quelli esportabili;
    - gli id dei moduli: `bindProps`, `bindEvents`, `bindEffect`;
    - il contesto del repeat: `componentRepeatId`, `key`, `repeatPropBind`, valore da `currentRepeaterValueMap`.
3. `addComponentToStore`: crea lo store e registra il componente in `componentMap`, `instanceMap`,
   `nonPersistentComponentSet` e nei `componentChildren` del repeat. `element` è ancora il segnaposto.
4. `addSelfIdToParentComponent`: aggiunge l'id alla mappa `child` del padre.
5. Dentro un repeat: `setRepeaterStateById` e `setRepeaterInnerWrap` (radice dell'item).
6. `addCurrentIdToBindProps`: collega il `bindProps` al componente e applica i props iniziali, senza emit e senza
   watcher. Salva `initialState` per il recupero (§5.7).
7. `getParamsForComponentFunction` + `await userFunctionComponent(...)`: qui girano i primi render di tutti i moduli.
   **Punto di await A.**
8. `convertToRealElement`:
    - crea l'elemento reale dal DOM restituito e lo inserisce dopo il segnaposto. È un elemento **nuovo**: se la
      radice è un custom element, `disablePlaceHolderState()` gli toglie il ruolo di segnaposto prima
      dell'inserimento, così il suo `connectedCallback` non lo mette in coda, e ne rende visibile il contenuto;
    - sposta il contenuto originale nello slot senza nome (o in testa);
    - sposta i figli con `slot` negli slot con nome e rimuove gli slot orfani;
    - trasferisce gli attributi di delegate e ref, poi rimuove il segnaposto.

    Se `newElement` è `undefined` si salta **solo questo componente** (`removeAndDestroyById`, no-op se già
    distrutto) e si passa al segnaposto successivo (`getNextPlaceholder`: anche il componente saltato conta per
    `maxParseIteration`):
    - segnaposto ancora nel DOM: la funzione-componente non ha restituito un elemento (`''`, solo testo). Warning `must
return an element`;
    - segnaposto uscito dal DOM durante l'await A: componente distrutto (il destroy rimuove il segnaposto, che è ancora
      il suo `element`) o rimosso dal codice utente. Niente warning.

    I segnaposto staccati non vengono ripresi: escono da `userPlaceholder` al disconnect.

9. `transferAllAttributes`, `applyBindEffectFromComponent`, `setElementById` (elemento reale + `weakElementMap`).
10. `applyBindEvents`.
11. Con `scoped`: `await fireOnMountCallback` subito. **Punto di await B.**
12. `initializeCustomComponent` (`connectedCallback` dell'utente, V10).
13. Nella lista `functionToFireAtTheEnd`: id del componente, onMount e watcher di `bindProps`. I moduli non si
    raccolgono qui: si leggono dalle istanze nella fase finale.

### 3.3 Fase finale

1. `getBindRefs` + `addBindRefsToComponent`. I ref si aggiungono senza ordinarli: l'ordine si calcola alla lettura (§6).
2. `functionToFireAtTheEnd.toReversed()`, quindi i figli prima dei padri. Per ogni componente: `await onMount()`, poi i
   moduli dichiarati dal componente, letti in quel momento dalle istanze (`initializeRepeatByScopeId`, poi
   `initializeInvalidateByScopeId`, §5.3), e infine i watcher di `bindProps`. Si saltano i componenti non più in
   `componentMap`, distrutti durante il parse (es. durante l'await di un componente successivo): niente onMount né
   moduli su un componente morto.
3. `applyDelegationBindEvent(element)`, `applyBindEffect(element)`, `switchBindTextMap()`, `switchBindObjectMap()`.
   Senza `await`: il parse può girare dentro la coda di un repeat.

### 3.4 Concorrenza

Possono essere in corso più parse insieme: quelli fermi ai punti A e B, e quelli lanciati da repeat, invalidate e
`renderComponent` mentre un altro aspetta. Le collezioni di passaggio sono globali e condivise. Ogni parse si limita
al proprio contenitore (`contains` in `getFirstUserChildPlaceholder`, query su `element` per bindEffect e delegate)
oppure consuma la voce che legge.

Eccezione: `switchBindTextMap`/`switchBindObjectMap` elaborano l'intera mappa. Un bind di un altro parse in corso può
quindi ricevere il watcher prima della fine del suo parse. È innocuo: lo store del componente esiste già
(`addComponentToStore` precede il render) e il recupero dello stato perso confronta il render.

---

## 4. Componente: ciclo di vita e relazioni

- **Id**: nasce nel costruttore del segnaposto (`MobCore.getUniqueId`).
- **Padre**: è la posizione nel DOM al momento del parse, dopo lo spostamento negli slot. È una scelta voluta (V2): la
  distruzione dei figli e `compareIdOrParentIdRecursive` contano su questa relazione. `bindProps` e `staticProps` invece
  vengono dal componente che **dichiara** il figlio (closure della sua funzione).
- **Componenti negli item di un repeat**: il padre di un componente messo nell'item, o in un modulo annidato
  nell'item, è il primo componente sopra di lui nel DOM. Di solito è lo scope del repeat, **non** un altro componente
  dello stesso item. Per questo la pulizia di un item passa anche da `destroyComponentInsideNodeById(scope, item)`.
- **`persistent`**: il wrapper è persistente. Tutto ciò che viene renderizzato da repeat, invalidate e
  `renderComponent` eredita il valore dello scope.
- **Distruzione** (`removeAndDestroyById`), in quest'ordine:
    1. listener di `bindEvents`;
    2. `parentPropsWatcher`, prima dei figli: il componente non riceve più aggiornamenti dal padre;
    3. figli, ricorsivamente dalla mappa `child`;
    4. `removeItselfFromParent`;
    5. callback `destroy` (in try/catch);
    6. `state.destroy()`: spegne **tutti** i watcher sullo store, compresi quelli dei repeat, invalidate e bind
       dichiarati dal componente;
    7. `removeInvalidateId`/`removeRepeaterId`: le istanze dei moduli di cui è scope (l'host non ancora consumato
       sparisce con l'istanza);
    8. `componentChildren` del suo repeat, `instanceMap`, `nonPersistentComponentSet`, residui di `bindPropsMap`, la
       callback di `onMount` se non è mai stata chiamata;
    9. DOM, azzeramento dei riferimenti, `componentMap.delete`.
- **Cambio rotta**: `removeCancellableComponent` distrugge in blocco tutti i componenti non persistenti.

---

## 5. Repeat e invalidate

### 5.1 Creazione (fase A, `getParamsForComponentFunction`)

**`repeat()`**:

1. genera il `repeatId`;
2. lo registra in `repeatIdsMap[scope]` e crea l'istanza con `initialized: false`;
3. `currentData` = stato iniziale (deduplicato per key), con `indexByKey`;
4. `getRepeatInitialRender`, per ogni item:
    - crea il proxi `current`;
    - chiama `render`;
    - `setRepeatAttribute` sui segnaposto del render;
    - `setInvalidateRepeatContext` sugli invalidate del render;
5. salva la closure `initializeModule`;
6. restituisce `[<mobjs-repeat>, ...items]`.

**`invalidate()`**:

1. genera l'id, lo registra e crea l'istanza;
2. salva `renderedState` (i riferimenti dei valori osservati al primo render);
3. salva `initializeModule`;
4. restituisce `[<mobjs-invalidate>, ...render()]`.

Un repeat o invalidate scritto nel render di un item viene creato e registrato **sotto lo stesso scope**, durante il
render dell'item.

### 5.2 Inserimento

Il `connectedCallback` di `<mobjs-repeat>`/`<mobjs-invalidate>` salva `host.parentNode` come contenitore
(`setParentRepeater`/`setParentInvalidate`) e l'host stesso nell'istanza del modulo (`host`). L'host resta nel DOM
fino all'inizializzazione perché, se viene spostato (slot), il nuovo `connectedCallback` aggiorna il contenitore,
nell'istanza e in `moduleContainers` (§2.1). Viene rimosso, dal DOM e dall'istanza, al **primo accesso al contenitore**:
`getRepeatParent` e `getInvalidateParent` hanno questo effetto collaterale. Per il repeat anche
`removeRepeaterWebComponent` all'inizio di `watchRepeat`; per l'invalidate una chiamata esplicita a
`getInvalidateParent` all'inizio di `initializeInvalidateWatch`.

### 5.3 Inizializzazione (fase B)

Due percorsi, a seconda di chi ha creato il modulo.

- **Dal parse dello scope.** A fine parse lo scope inizializza tutti i moduli registrati sotto di
  lui (`initializeRepeatByScopeId`/`initializeInvalidateByScopeId`), compresi quelli creati nel render degli item. Sono
  nell'ordine di registrazione, quindi l'esterno prima dell'interno.
- **Da un repeat o invalidate dopo il proprio parse.** Lo scope non viene ri-parsato, quindi i moduli creati dal nuovo
  render vanno inizializzati a parte: `initializeNestedRepeat` e `initializeNestedInvalidate` con (scope, contenitore).

In entrambi i percorsi si inizializza **per id** (`initializeRepeatById`/`initializeInvalidateById`): l'istanza si
legge al momento della chiamata, e non succede nulla se non esiste più (modulo distrutto) o se è già `initialized`.
Nessuno conserva la funzione `initializeModule` per chiamarla dopo.

`initializeModule` fa sempre gli stessi passi:

1. calcola l'aggiornamento perso (§5.7);
2. attacca il watch (`watchRepeat`/`initializeInvalidateWatch`);
3. `initialized = true`;
4. solo per il repeat: `setRepeaterNativeDOMChildren` (radice di ogni item).

### 5.4 Aggiornamento del repeat (`modules/repeater/watch/index.js`, `onUpdate`)

1. Se lo stesso repeat è già in corso (`activeRepeatMap`) esce senza toccare nulla: l'aggiornamento in corso disegna i
   dati attuali. Altrimenti `addActiveRepeat`, nello stesso passo sincrono: controllo e registrazione stanno prima di
   qualunque `await`.
2. Entra nelle code `tick` e `repeaterTick` e congela la prop osservata (`freezePropById`, §7.3). Nello stesso
   passo sincrono allinea i propri dati allo stato nuovo, prima di qualunque `await`:
    - `currentData` = lista da renderizzare (senza key duplicate se tutti gli item hanno la key);
    - `currentRepeaterState` dei componenti già presenti: con key per chiave (`getElementsGroupedByKey`, indice =
      posizione in `currentData`), senza key per indice (un componente conserva l'indice con cui è nato).

    Da qui proxi `current` e `currentRepeaterState` non leggono mai dati più vecchi dello store, anche mentre il repeat
    attende `beforeUpdate` o il parse. Il DOM segue: chi lo legge attende `repeaterTick`.

    `beforeUpdate` non riceve argomenti e sta fuori dal `render`, quindi non vede il proxi dei propri item. Lo
    raggiunge solo il `beforeUpdate` di un modulo annidato, tramite il `current` dell'item esterno: legge già i dati
    nuovi, con il DOM ancora precedente.

3. `await beforeUpdate()`. Poi, se il repeat non esiste più o il contenitore è staccato: `releaseUpdate` ed esce.
   `releaseUpdate` è l'unica uscita dall'aggiornamento: `removeActiveRepeat`, scongela la prop, esce dalle code.
4. Con `clean`, o se è il recupero di un aggiornamento perso (§5.7): distrugge i componenti dell'item, i moduli annidati, i componenti rimasti nel contenitore, poi svuota.
5. `updateRepeater`:
    - `addWithKey`/`addWithoutKey`, in modo sincrono: distruggono gli item tolti, tutti insieme (`destroyItems`,
      §11.1), riusano i nodi degli item rimasti, renderizzano i nuovi (attributi e contesto come in §5.1). Con `key` i
      componenti si raggruppano per chiave una volta per fase (`getElementsGroupedByKey`, prima e dopo le rimozioni), non
      una scansione per item. Il percorso si sceglie **per item**, non per lista: se l'item ha componenti (trovati per chiave, o per indice senza
      `key`) la radice viene da loro, altrimenti è quella salvata in `nativeDOMChildren` (`getItemRoot`, `update/item.js`).
      Una lista può essere mista, e un invalidate dentro l'item può aggiungere o togliere i suoi componenti;
    - con `key` il DOM lo scrive solo `placeItems` (`update/place-items.js`): inserisce i nodi nuovi e sposta il minor
      numero possibile di nodi fuori ordine. Un nodo già in ordine **non si stacca mai**: perderebbe focus e scroll. Il
      contenitore è del repeat: ogni altro nodo viene tolto;
    - poi `await` del parse del contenitore. I componenti nuovi leggono valore e indice dal proxi dell'item quando
      nascono (§5.6): non serve riallinearli dopo.
6. In `useNextLoop`:
    - `afterUpdate`, solo se il repeat esiste ancora;
    - `releaseUpdate`;
    - se il repeat non esiste più (distrutto durante il parse) esce qui (I15);
    - `initializeNestedInvalidate`/`initializeNestedRepeat` sul contenitore;
    - `setRepeaterNativeDOMChildren`, sempre: la lista può essere mista.

### 5.5 Aggiornamento dell'invalidate (`initialize-invalidate-watch.js`, `onUpdate`)

1. Se è già in corso esce (`isWatchRunning`). Altrimenti congela la prop ed entra nelle code `tick` e
   `invalidateTick`.
2. In `useNextLoop`:
    1. `await beforeUpdate()`;
    2. se è dentro un item (`repeatContext`): `await repeaterTick()` (§7);
    3. se non esiste più: esce;
    4. distrugge i moduli annidati nel proprio contenitore, **senza** `includeParentElement`: non deve distruggere se
       stesso né un modulo fratello;
    5. `destroyComponentInsideNodeById(scope, contenitore)`, poi svuota il contenitore;
    6. `render()`. Dentro un item riapplica `setRepeatAttribute` e passa il contesto agli invalidate del nuovo render
       (§5.6);
    7. inserisce e fa `await` del parse. Se nel frattempo è stato distrutto: `releaseUpdate` e si ferma (I15);
    8. inizializza i moduli annidati, con la prop ancora congelata e l'aggiornamento ancora in coda;
    9. `releaseUpdate`, poi `afterUpdate`.

    `releaseUpdate` è l'unica uscita dall'aggiornamento, usata anche dalle uscite anticipate: azzera `isWatchRunning`,
    scongela la prop, esce dalle code.

### 5.6 Contesto dell'item

Per lo stesso item esistono due fonti, che devono coincidere sempre per gli item che restano nella lista (non solo a
code ferme: entrambe seguono lo store dall'inizio dell'aggiornamento):

- **proxi `current`** (`getRepeatProxi`): closure passata al `render` dell'item. Legge `currentData` del repeat a ogni
  accesso: con key la posizione viene da `indexByKey`, mai da una ricerca nella lista, perché ogni bind dell'item legge
  il proxi a ogni aggiornamento (`repeat-current-lookup.test.js`). Restituisce `REPEAT_PROXI_FAIL` se il
  repeat è distrutto. Lo leggono `bindProps`, `bindText`, `bindObject`, `bindEffect` e i render;
- **`currentRepeaterState`** nel record del componente. Alla creazione si legge dal proxi dell'item: l'attributo del
  segnaposto porta a `currentRepeaterValueMap`, che conserva il proxi (`getComponentRepeaterState`). Un segnaposto può
  restare in attesa nel DOM mentre il repeat si aggiorna, e i valori scritti al render sarebbero vecchi. Poi lo aggiorna
  `watchRepeat` all'inizio di ogni aggiornamento (punto 2 di §5.4). Lo leggono `bindEvents`, `delegateEvents` e
  `bindProps` (secondo e terzo argomento della callback). I nodi nativi hanno solo il proxi.

Il contesto scende nel DOM **non ancora parsato** solo prima dell'inserimento, in due modi:

- attributi sui segnaposto (`setRepeatAttribute`);
- `repeatContext` sugli invalidate (`setInvalidateRepeatContext`).

In entrambi i casi vince il primo valore assegnato: con render annidati il primo a girare è il più interno.

Chi ricostruisce contenuto dentro un item senza passare dal repeat, cioè l'invalidate, deve riapplicare il contesto.
`repeatContext` contiene solo ciò che non cambia per la vita dell'item: repeatId, prop osservata, key e proxi. Valore e
indice si leggono dal proxi.

### 5.7 Stato cambiato tra il primo render e il watcher

Finestra: dal render sincrono (fase A) al watcher (fase B). Un `setState` in quella finestra non trova il watcher.
Regola: **non ritardare il render; riconciliare quando nasce il watcher.** Ogni modulo salva qualcosa al render e lo
confronta all'inizializzazione:

| Modulo        | Salva al render                                    | Alla nascita del watcher                                                          |
| ------------- | -------------------------------------------------- | --------------------------------------------------------------------------------- |
| repeat        | riferimento dello stato osservato (`initialState`) | `missedUpdate` → `onUpdate` come ricostruzione                                    |
| invalidate    | riferimenti delle prop osservate (`renderedState`) | `missedProps` → un solo rebuild                                                   |
| bindText/Obj. | output del primo render (`initialRender`)          | `render(track) !== initialRender` → `update`                                      |
| bindProps     | riferimenti dello stato del padre (`initialState`) | prima prop diversa → `onUpdate`                                                   |
| bindEffect    | nulla                                              | `firstDraw`: applica sempre una volta lo stato corrente, anche se non legge nulla |

Il repeat recupera l'aggiornamento perso **ricostruendo la lista** (come `clean`), non con il diff. Con il diff gli item
che restano (stessa key o stessa posizione) terrebbero il markup del primo render, e i loro bind non potrebbero essere
avvisati: lo stato non cambia di nuovo, e quando hanno confrontato il proprio valore iniziale il repeat non era ancora
inizializzato. È la stessa regola dell'invalidate: un aggiornamento perso rifà il contenuto.

### 5.8 Distruzione

Ordine: prima i **moduli** (`destroyNestedInvalidate`/`destroyNestedRepeat`: unsubscribe + rimozione dell'istanza, host
compreso; **anche i moduli non ancora inizializzati**, che da quel momento non si possono più inizializzare, §5.3), poi
i **componenti** (`removeAndDestroyById` su quelli tracciati + `destroyComponentInsideNodeById(scope, contenitore)` per
tutti gli altri dello scope nel contenitore), infine il **DOM**. Quando si distrugge uno scope basta
`removeAndDestroyById`: lo store spegne i watcher e `removeRepeaterId`/`removeInvalidateId` tolgono le istanze. I
percorsi che fanno questi passi sono elencati in §11.1.

---

## 6. Moduli bind ed eventi

| Modulo                  | Render                                                                                    | Parse (consumo)                                            | Reazione                                                                                                                                                                                           | Pulizia                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `bindProps`             | `setBindProps`: `observe` esplicito o rilevato con `props({}, {}, 0)`; attributo con l'id | `addCurrentIdToBindProps`: applicazione iniziale           | fine parse: `watchById` sullo store del componente che dichiara (+ `repeatPropBind`); coda `tick`, attende `repeaterTick` e `invalidateTick`, deduplica, `useNextLoop` → `setStateById` sul figlio | unwatch in `parentPropsWatcher` del figlio; residui con `removeCurrentIdToBindProps` |
| `bindText`/`bindObject` | `<mobjs-bind-text>`/`<mobjs-bind-object>` + `initialRender`                               | `switchBind*Map`: nodo = genitore del segnaposto           | `createContentBind`: attende `repeaterTick` e `invalidateTick`, deduplica, `useNextLoop` → `useFrame`; riscrive il nodo solo se l'output è cambiato                                                | pigra: `!isConnected` → unsubscribe; oppure `state.destroy()` dello scope            |
| `bindEffect`            | attributo sul nodo, o `ATTR_BIND_EFFECT_INSTANCE` sul componente                          | `applyBindEffect(element)`, `applyBindEffectFromComponent` | `createBindWatcher`, uno per oggetto: applica una volta (`firstDraw`, `useFrame`); al cambio come sopra, riapplicando tutto l'oggetto                                                              | pigra, come sopra                                                                    |
| `bindEvents`            | attributo con l'id                                                                        | `applyBindEvents` sulla radice del componente              | handler: lock, `await tick()`, callback con `currentRepeaterState`                                                                                                                                 | `removeEventListener` alla distruzione                                               |
| `delegateEvents`        | attributo con l'id                                                                        | `applyDelegationBindEvent` a fine parse                    | un listener per tipo sulla root; lock (`:FORCE` lo salta), `await tick()`                                                                                                                          | `cleanDelegateEvent`, pigra, a fine parse                                            |
| `staticProps`           | id in `staticPropsMap`                                                                    | `getPropsFromParent`                                       | —                                                                                                                                                                                                  | delete on read                                                                       |
| `setRef`                | attributi                                                                                 | `getBindRefs` a fine parse → `refs` dello scope            | —                                                                                                                                                                                                  | a ogni lettura filtrati con `element.contains` e messi in ordine di DOM              |
| `onMount`               | `onMountCallbackMap`                                                                      | `fireOnMountCallback`                                      | il valore restituito diventa la callback `destroy`                                                                                                                                                 | delete dopo l'esecuzione                                                             |
| slot                    | `<mobjs-slot>`                                                                            | `convertToRealElement`                                     | —                                                                                                                                                                                                  | `clearSlotPlaceholder` dopo ogni conversione                                         |

**Un solo meccanismo per i tre bind.** `createBindWatcher` (`modules/bind-watcher/index.js`) decide quando disegnare,
cosa osservare e quando scollegarsi. `bindText`, `bindObject` e `bindEffect` forniscono solo la funzione che disegna: una
correzione a questi tre aspetti va fatta una volta sola, lì.

![Vita di un bind](./architettura-bind.svg)

**Cosa osserva un bind**, sempre sullo store dello scope:

- gli `observe` espliciti; per `bindText` la prima prop di ogni chiave (`myProps.a.b` → `myProps`);
- dove `observe` non c'è, le prop lette mentre disegna. `track` le rileva **a ogni disegno** e aggiunge quelle nuove:
  una lettura dietro una condizione è osservata dal primo disegno in cui avviene. Le prop già osservate restano. In
  `bindObject` la scelta vale per ogni `${}`, in `bindEffect` per ogni oggetto;
- le prop dei repeat e invalidate dello scope che **contengono il nodo** (`getEnclosingObserved`), anche se il bind non
  le legge. Le altre liste dello scope non lo riguardano.

`track` usa la variabile globale di `MobDetectBindKey`: accetta solo codice sincrono e non va annidato.

**I bind non hanno un registro.** Un nodo semplice non ha un ciclo di vita: i suoi watcher si scollegano in modo pigro,
alla prima notifica con il nodo staccato o raccolto dal GC. Per questo osservano anche le liste che lo contengono: di
norma è una di loro a toglierlo, e la stessa notifica che rimuove l'item fa scattare la pulizia (nodo tolto a mano: V8).
Dopo lo scollegamento il bind è finito (`isActive`): un disegno già in attesa del suo frame non parte, altrimenti
osserverebbe di nuovo per un nodo morto.

---

## 7. Code e ordinamento

### 7.1 Le tre code

| Coda             | Entra                                                         | Si attende                                                             |
| ---------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `tick` (`queue`) | repeat, invalidate, watcher di `bindProps`, `renderComponent` | eventi (`bindEvents`, `delegateEvents`), `loadPage`, utente (`tick()`) |
| `repeaterTick`   | repeat                                                        | moduli bind, invalidate dentro un item                                 |
| `invalidateTick` | invalidate                                                    | moduli bind                                                            |

`tick()` si risolve quando la coda resta vuota alla fine di un `useNextLoop`.

Le tre code sono istanze di `createTickQueue` (`queue/create-tick-queue.js`): stessa logica, stesso limite (100.000
voci, oltre si assume un loop infinito: warning e coda svuotata). I file `tick.js`, `tick-repeater.js` e
`tick-invalidate.js` esportano solo i nomi di ciascuna. Una correzione alla logica delle code va fatta una volta sola,
lì.

### 7.2 Gerarchia delle attese (senza cicli)

```
repeat            → non attende nessuna coda
invalidate (item) → repeaterTick
bindProps         → repeaterTick, invalidateTick   (ed è dentro tick)
bindText/Object/Effect → repeaterTick, invalidateTick
eventi, loadPage  → tick
```

Regole:

- **Si entra in coda prima di qualunque `await`** e si esce in **ogni** percorso: uscite anticipate e `finally` (vedi
  `renderComponent`). `bindProps` entra in `tick` prima di attendere le altre code, altrimenti `tick()` vedrebbe una
  coda vuota con la cascata ancora in corso (`queue/readme.md`).
- **Mai attendere una coda che contiene se stessi**: una funzione-componente renderizzata da repeat, invalidate o
  `renderComponent` non deve fare `await tick()` (deadlock). Si usa `onMount`.
- Una nuova attesa va aggiunta solo verso il basso della gerarchia. La coda dei repeat non attende mai quella degli
  invalidate.

### 7.3 Freeze durante l'aggiornamento

Repeat e invalidate congelano la prop osservata per tutto l'aggiornamento. Restano bloccati `setState`, `updateState`,
`setStateById`, `updateStateById` e le scritture via proxi; nello stesso tick vince il primo cambio. L'unica fonte del
freeze è lo store del componente (`frozenProp`, letto con `getFrozenProps()`): `storeSetEntryPoint` salta in silenzio le
scritture. Limite con `bindStore`: V5.

**Chi tiene la prop** (`component/action/freeze.js`). Più moduli possono osservare la stessa prop, quindi MobJs non
chiama lo store direttamente:

- `freezePropById`/`unFreezePropById`: un contatore per prop, uno scatto per aggiornamento di repeat/invalidate in
  corso. Ogni `freezePropById` ha il suo `unFreezePropById` in ogni uscita;
- `setUserFreezeById`: il blocco di `freezeProp`/`unFreezeProp` del componente. È un flag, non un contatore: una
  `unFreezeProp` basta anche dopo più `freezeProp`;
- la prop è congelata nello store finché il contatore è maggiore di zero **o** l'utente la tiene. Un modulo che
  finisce prima non la scongela per gli altri, la fine di un aggiornamento non cancella il freeze dell'utente, e una
  `unFreezeProp` durante un aggiornamento non toglie quello del modulo.

Il freeze blocca le **scritture**, non le reazioni: `emit`/`emitAsync` non passano dal freeze, perché non cambiano il
valore. Un secondo avvio dello stesso repeat (es. `emit` durante il suo aggiornamento) è fermato da `activeRepeatMap`
(§5.4, punto 1); l'invalidate ha `isWatchRunning`.

**Prop calcolate.** Se la prop osservata è il target di un `computed` e una dipendenza cambia durante l'aggiornamento
(es. il filtro di una lista), lo store rimanda il ricalcolo: quando l'ultimo `unFreezePropById` libera la prop il
computed gira con i valori attuali e, se il risultato è diverso, il modulo si aggiorna di nuovo
(`mob-core/store/doc/ARCHITETTURA.md` §6.4). "Vince il primo cambio" vale solo per le scritture dirette.

### 7.4 Tempi

- I watcher di MobStore scattano in modo sincrono al `set` (con `wait` al loop successivo).
- `useNextLoop`: setTimeout con coda raggruppata.
- Le scritture DOM di `bindText`, `bindObject` e `bindEffect` avvengono in `useFrame` e **non** sono tracciate da
  `tick`.

---

## 8. Router

`loadPage`:

1. `routeIsLoading`, poi `await tick()`;
2. salva lo scroll, imposta `beforeRouteChange`, `removeOrphanTempIds`, rotta e parametri attivi;
3. `layout` della rotta;
4. clone per la transizione;
5. `replaceChildren`, `removeCancellableComponent`, inserisce il contenuto, `await parseComponents`;
6. `afterRouteChange`, se un'altra navigazione non è partita nel frattempo;
7. scroll, transizione, titolo, `routeIsLoading = false`.

`loadUrl` scarta le chiamate durante il caricamento.

---

## 9. Primitive di indirizzamento

Prima di aggiungere una mappa o una ricerca nel DOM, verificare se una di queste risponde già alla domanda.

| Domanda                                                  | Primitiva                                                                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| dati di un componente dall'id                            | `componentMap.get(id)`                                                                                                                        |
| id dall'elemento / componente più vicino sopra un nodo   | `getIdFromWeakElementMap`, `getParentIdFromWeakElementMap`                                                                                    |
| il modulo X è dentro lo scope Y (anche indirettamente)?  | `compareIdOrParentIdRecursive`                                                                                                                |
| moduli di uno scope dentro un contenitore                | `getRepeatOrInvalidateInsideElement` (`skipInitialized` per inizializzare, tutti per distruggere, `includeParentElement` per un item rimosso) |
| componenti di uno scope dentro uno o più nodi            | `destroyComponentInsideNodeById` (ricorsivo sull'albero `child`, una sola scansione per tutti i nodi)                                         |
| componenti, nodi nativi e dati di un repeat              | `getRepeaterComponentChildren`, `getRepeaterNativeDOMChildren`, `getRepeaterInstancesCurrentData`                                             |
| posizione di un item nella lista del repeat, per key     | `indexByKey` (`getRepeaterInstancesCurrentData`)                                                                                              |
| componenti di un item per key                            | `getElementsGroupedByKey`, `getRepeaterInnerWrap`                                                                                             |
| prop dei moduli di uno scope che contengono un nodo      | `getEnclosingObserved` (risale dal nodo alla radice dello scope con `moduleContainers`)                                                       |
| ridisegnare un nodo al cambio dello stato, con pulizia   | `createBindWatcher`; `createContentBind` se il disegno è una stringa HTML                                                                     |
| passare un contesto al DOM non ancora parsato            | attributi sul segnaposto (`setRepeatAttribute`) o campo sull'istanza del modulo (`setInvalidateRepeatContext`), prima dell'inserimento        |
| passare dati utente dal render al parse                  | mappa di passaggio id → dati, delete on read (§2.2)                                                                                           |
| sapere se un aggiornamento asincrono è finito            | le tre code (§7)                                                                                                                              |
| inizializzare un modulo (una volta, mai dopo il destroy) | `initializeRepeatById`, `initializeInvalidateById`; per scope `initialize*ByScopeId`                                                          |
| il modulo esiste ancora dopo un `await`?                 | `checkRepeaterExistence`, `checkInvalidateExistence`, `componentMap.has`, `isConnected`                                                       |

Una relazione nuova si **salva al momento della creazione**, nel record che esiste già (istanza del modulo o record del
componente). Non si ricostruisce ogni volta dal DOM con un'euristica.

---

## 10. Invarianti

Ogni invariante indica dove è garantita e, se c'è, il test che la controlla.

- **I1 — Record del componente.** Un componente esiste in `componentMap` da `addComponentToStore` a
  `removeAndDestroyById`. Dopo `setElementById` `element` è il nodo reale. A code ferme nessun componente ha
  l'elemento staccato dal DOM (`mob-js-modules-check.js`).
- **I2 — Albero dal DOM.** `parentId` è il primo componente sopra il segnaposto al momento del parse, dopo gli slot.
  `child` del padre contiene l'id. La distruzione scende da `child` (V2).
- **I3 — Proprietà dei moduli.** Repeat e invalidate appartengono allo scope che li dichiara, mai all'item. Ogni id
  compare una sola volta in `*IdsMap[scopeId]` e ha la sua istanza (`mob-js-modules-check.js`).
- **I4 — Contenitore dedicato.** Il contenitore di un modulo è il genitore del suo segnaposto, sta dentro l'elemento
  dello scope e non è condiviso con un altro modulo (`repeat.json`, `invalidate.json`, controllo di coerenza).
- **I5 — Due fasi.** Il primo render è sincrono e immediato. Il watcher nasce a fine parse (o dall'inizializzazione dei
  moduli annidati). Lo stato cambiato nel mezzo si riconcilia alla nascita del watcher, mai ritardando il render (§5.7).
- **I6 — Chi inizializza.** Un modulo si inizializza una sola volta e mai dopo la sua distruzione: si inizializza solo
  per id, leggendo l'istanza (`initialized`; nessuna istanza se distrutto), dal parse dello scope se nasce nel render
  dello scope, da `initializeNested*` sul contenitore se nasce in un re-render di repeat o invalidate.
- **I7 — Contesto dell'item.** Il contesto del repeat entra nel DOM non parsato solo prima dell'inserimento, con
  attributi o `repeatContext`; vince il primo assegnato. Chi ricostruisce contenuto dentro un item lo riapplica. Proxi
  `current` e `currentRepeaterState` coincidono per ogni item che resta nella lista, anche durante un aggiornamento:
  seguono lo store dallo stesso passo sincrono (§5.4 punto 2), e un componente nuovo legge il proxi quando nasce
  (`repeat-proxi.test.js`, `async-parse-missed-update.test.js`).
- **I8 — Distruzione.** Moduli, poi componenti, poi DOM. I moduli si distruggono tutti, inizializzati o no. Per un item
  rimosso: moduli con `includeParentElement: true`, componenti tracciati, `destroyComponentInsideNodeById(scope, item)`.
  Più item rimossi insieme fanno ogni passo per tutta la lista prima di passare al successivo.
  Per un contenitore che si ricostruisce (invalidate, `clean`): moduli senza `includeParentElement`, componenti del
  contenitore. Lo stesso insieme di passi in tutti i percorsi di §11.1.
- **I9 — Code.** Ogni aggiornamento asincrono che cambia il DOM entra nella sua coda prima di qualunque `await` ed esce
  in ogni percorso: repeat e invalidate da un solo punto, `releaseUpdate` (§5.4, §5.5). Le attese seguono la gerarchia
  di §7.2. Nessuno attende una coda che contiene se stesso.
- **I10 — Freeze.** Durante l'aggiornamento di un repeat o invalidate la prop osservata è congelata per tutte le vie di
  scrittura, proxi compreso. La prop si scongela solo quando nessun modulo in corso e non l'utente la tengono. Un repeat
  non ha mai due aggiornamenti in parallelo: guardia `activeRepeatMap` controllata e registrata prima di qualunque
  `await`. A code ferme nessuna prop è congelata dai moduli (`repeat-concurrent-update.test.js`).
- **I11 — Mappe di passaggio.** Ogni voce è consumata da un solo parse e a code ferme le mappe sono vuote
  (`transit-maps.test.js`). Un segnaposto preso dal parse non torna in coda.
- **I12 — Persistenza ereditata.** Tutto ciò che è renderizzato da un componente persistente è persistente. I non
  persistenti si distruggono in blocco al cambio rotta.
- **I13 — Parse concorrenti.** Ogni parse si limita al proprio contenitore o consuma le voci che legge (§3.4). Una
  nuova collezione globale di passaggio deve rispettare la stessa regola.
- **I14 — Bind senza registro.** I watcher dei bind vivono nello store dello scope e si scollegano in modo pigro con
  `!ref.deref()?.isConnected`: staccato **o** raccolto. Osservano anche le prop dei moduli dello scope che contengono il
  nodo. Un bind scollegato non disegna e non osserva più (`bind-cleanup.test.js`, `bind-gc.test.js`,
  `bind-watcher.test.js`).
- **I15 — Esistenza dopo un `await`.** Dopo ogni `await` (`beforeUpdate`, parse, tick) si ricontrolla che il modulo o il
  nodo esista ancora prima di toccarlo (`check*Existence`, `isConnected`, `REPEAT_PROXI_FAIL`). Vale anche per la
  funzione-componente async (await A): dopo l'await `repeat()`/`invalidate()` di un componente distrutto non si
  registrano, il parse salta il componente e la fase finale salta i componenti distrutti. Vale anche dopo il parse di un
  aggiornamento: un repeat o invalidate distrutto in quell'attesa non chiama `afterUpdate` e non inizializza moduli
  annidati.
- **I16 — Errori.** Le code si liberano anche in caso di errore (`finally` in `renderComponent`, lock eventi in
  `finally`). `onMount` e `destroy` sono in try/catch. `beforeUpdate`/`afterUpdate` non sono protetti di proposito:
  un errore dell'utente deve far fallire l'app.

---

## 11. Percorsi paralleli

La stessa operazione è implementata in più punti. Una correzione in uno di questi va verificata in tutti gli altri.

### 11.1 Rimozione di contenuto

| Percorso                                   | Moduli annidati                                                 | Componenti tracciati                        | Altri componenti dello scope                         | DOM                     |
| ------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------- | ----------------------- |
| item con componenti (`destroyItems`)       | sì, `includeParentElement: true`                                | `removeAndDestroyById` per key o per indice | `destroyComponentInsideNodeById(scope, item)`        | `remove()` sulla radice |
| item nativo (`destroyItems`)               | sì, `includeParentElement: true`                                | —                                           | `destroyComponentInsideNodeById(scope, item)`        | `remove()` sulla radice |
| repeat con `clean`                         | sì, sul contenitore                                             | tutti i `componentChildren`                 | `destroyComponentInsideNodeById(scope, contenitore)` | `textContent = ''`      |
| rebuild dell'invalidate                    | sì, sul contenitore                                             | —                                           | `destroyComponentInsideNodeById(scope, contenitore)` | `textContent = ''`      |
| `renderComponent` con `clean`, `removeDOM` | sì, `includeContainer: true` (`clearNodeById`)                  | —                                           | `destroyComponentInsideNodeById(componente, nodo)`   | `textContent = ''`      |
| distruzione dello scope                    | via `removeRepeaterId`/`removeInvalidateId` + `state.destroy()` | figli da `child`                            | —                                                    | `element.remove()`      |

Le prime due righe valgono sia per `addWithKey` sia per `addWithoutKey` e sono un'unica funzione, `destroyItems`
(`repeater/update/item.js`), che riceve tutti gli item rimossi: i componenti dello scope si cercano una volta per la
lista, non una per item.

Contenitore e nodo si svuotano sempre con `clearNodeById({ id, container, includeContainer })`
(`component/action/remove-and-destroy/clear-node-by-id.js`): moduli annidati, componenti, DOM, nell'ordine di I8. La
usano rebuild dell'invalidate e `clean` del repeat (`includeContainer: false`: il contenitore è del modulo stesso) e
`renderComponent`/`removeDOM` (`includeContainer: true`: il nodo può essere il contenitore di un modulo del componente).
Un nuovo percorso che svuota un nodo deve passare da lì.

### 11.2 Recupero dello stato perso

repeat, invalidate, bindText, bindObject, bindProps (§5.7). Una nuova forma di modulo reattivo che separa il render
dal watcher deve avere lo stesso recupero.

### 11.3 Attesa delle code prima di leggere

bindProps, bindText/bindObject/bindEffect (insieme, in `createBindWatcher`), invalidate dentro un item (§7.2). Chi legge
il proxi `current` o `currentData` mentre un repeat può essere in corso deve attendere `repeaterTick`.

### 11.4 Contesto dell'item

I tre render di `repeater/update/utils.js` (`getRepeatInitialRender`, `updateRepeaterWithoutKey`,
`updateRepeaterWithKey`) e il rebuild dell'invalidate: tutti chiamano `setRepeatAttribute` e
`setInvalidateRepeatContext`.

### 11.5 Inizializzazione dei moduli annidati

Dopo il parse di `watchRepeat` e dopo quello di `initializeInvalidateWatch`. `renderComponent` non la fa: il
componente renderizzato è parsato e inizializza da solo i propri moduli.

---

## 12. Dove va una correzione — checklist

1. **Quale invariante è violata?** Se non se ne trova una, prima va capito se il comportamento è voluto (§13).
2. **È un problema di fase**, cioè qualcosa succede prima che esista il watcher, il contenitore o il record? → il
   recupero di §5.7 e l'inizializzazione di §5.3. Non spostare il render.
3. **È un problema di "trovare qualcosa"** (moduli, componenti, item)? → le primitive di §9. Se serve una relazione
   nuova, salvarla alla creazione nel record che esiste già invece di ricostruirla dal DOM.
4. **È un problema di contesto del repeat?** → attributi o `repeatContext` prima dell'inserimento, vince il primo
   (I7).
5. **È un problema di ordine tra aggiornamenti asincroni?** → aggiungere un'attesa verso il basso della gerarchia
   (§7.2) e controllare che resti senza cicli.
6. **È un problema di distruzione?** → l'ordine di I8, poi la tabella §11.1: lo stesso passo deve comparire in ogni
   riga che lo richiede.
7. **Può succedere con due parse in corso?** → limitarsi al contenitore o consumare la voce (I13).
8. **Dopo un `await`?** → ricontrollare l'esistenza (I15).
9. **Simmetria**: applicata la correzione, ripassare i percorsi paralleli di §11 per la stessa famiglia.
10. **Verifica**: il controllo di coerenza (`assertModulesConsistent`) e le mappe di passaggio coprono buona parte
    delle invarianti. Un caso nuovo va aggiunto lì se è un'invariante, non solo al test del singolo bug.

---

## 13. Comportamenti voluti

Scelte confermate dall'utente e limiti noti: non vanno riproposti come difetti.

- **V1 — Il callback di un evento gira dopo `tick()`.** `bindEvents` e `delegateEvents` eseguono un callback per tick
  (§6). A quel punto il dispatch è concluso: `preventDefault()` e `stopPropagation()` nel callback non hanno effetto. Se
  servono si usa un listener nativo su un ref, in `onMount` (`events.test.js`).
- **V2 — Il padre è chi contiene, non chi dichiara** (§4, I2). Per un componente messo in uno slot il padre è il
  componente che ha lo slot: lo seguono `getParentId`, `getChildren` e `watchParent`. `bindProps` e `staticProps`
  restano di chi dichiara il figlio (`structure.test.js`).
- **V3 — Un aggiornamento perso del repeat ricrea gli item** (§5.7). Se la lista cambia tra il primo render e il
  watcher, per esempio con un `setState` in `onMount`, gli item del primo render vengono distrutti e ricreati, non
  riusati.
- **V4 — Il freeze blocca le scritture, non le reazioni** (§7.3). `emit` su una prop congelata chiama i watcher. Un
  secondo aggiornamento dello stesso modulo lo fermano `activeRepeatMap` e `isWatchRunning`, non lo store.
- **V5 — Limite: repeat e invalidate su una prop di `bindStore`.** Il freeze è sullo store dello scope, quindi non
  blocca le scritture fatte direttamente sullo store collegato. Se una arriva durante l'aggiornamento, la guardia la
  scarta e per il repeat va persa.
- **V6 — Utility senza chiamanti.** `getAllUserChildPlaceholder`, `clearUserPlaceholder`, `getUserChildPlaceholderSize`
  (`modules/user-component/`), `queryFirstDepthFutureComponent` (`query/`) e `addDOMfromString` (`parse/steps/utils.js`)
  sono tenute per usi futuri: non sono residui da togliere.
- **V7 — `onMount` parte quando tutto il parse è finito** (§3.3). Il parse aspetta anche le funzioni-componente
  asincrone: in `onMount` il DOM è definitivo e i figli sono già montati (`lifecycle.test.js`). Il router ci si appoggia
  per ripristinare lo scroll e avviare la transizione (`route/load-page.js`). I parse concorrenti (§3.4) e I15 sono il
  prezzo di questa garanzia. Eccezione: `scoped` chiama `onMount` prima di creare i figli.
    - Costo: un componente asincrono lento trattiene `onMount`, watcher ed eventi delegati di tutto il suo parse. Se lo
      renderizza un repeat, un invalidate o `renderComponent`, anche `tick()` aspetta (§7.1), e con lui i callback degli
      eventi e il cambio rotta di tutta l'app.
    - Per non aspettare: funzione-componente sincrona, caricamento avviato in `onMount` senza `await`, risultato nello
      stato.
- **V8 — Un nodo tolto a mano si scollega più tardi** (§6, I14). Se un nodo semplice con un bind esce dal DOM senza passare
  da una lista dello scope (`element.remove()`, `removeDOM`, o una lista del figlio che lo ha ricevuto in uno slot), i
  suoi watcher restano finché non cambia una sua dipendenza o non viene distrutto lo scope. L'alternativa, un registro dei
  bind da pulire in ogni percorso di §11.1, costa più di quello che risolve (`bind-watcher.test.js`).
- **V9 — `bindText` e `bindObject` scrivono solo se cambia l'output** (§6). A parità di risultato focus, testo digitato e
  nodi interni restano (`bind-update.test.js`). Di conseguenza un contenuto modificato da codice esterno non viene
  ripristinato finché l'output resta uguale.
- **V10 — I callback del custom element seguono il componente, non il nodo.** Se la radice di un componente è un custom
  element, il `connectedCallback` dell'utente scatta una volta durante il parse del componente
  (`initializeCustomComponent`, §3.2 punto 12) e il `disconnectedCallback` una volta alla distruzione
  (`removeCustomComponent`, chiamato da `removeAndDestroyById`). Il callback nativo scatta anche quando il nodo viene
  solo spostato (repeat con `key`, pin di MobMotion, codice esterno) e in quel momento non si distingue da una
  distruzione: gestisce solo i segnaposto. Di conseguenza un nodo tolto a mano con `element.remove()` non chiama
  `disconnectedCallback` finché MobJs non distrugge il componente (`custom-element-callbacks.test.js`).
