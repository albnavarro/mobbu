# MobJs — architettura e invarianti

Documento interno. Descrive la logica astratta della libreria: chi possiede quale stato, in che ordine succedono le
cose, quali regole devono valere sempre. Serve a due cose:

- decidere **dove** va una correzione, usando i meccanismi che esistono già invece di aggiungere strutture parallele
  (§12);
- rileggere il codice esistente per trovare correzioni "a sé stanti" che si possono riassorbire nella struttura
  (§14).

Se documento e codice non coincidono vale il codice: si aggiorna il documento. I riferimenti sono a funzioni e file
(percorsi relativi a `src/js/mob/mob-js/`), non a numeri di riga. Stato del codice: 2026-12-14 (dopo `6d74d56f2`).

Documenti collegati:

- `doc/README.md`: filosofia (Map/Set, accesso 1:1, custom element che si registrano da soli);
- `queque/readme.md`: chi scrive e chi legge le code;
- `test/docs/MOB-JS.md` §5: elenco completo dello stato globale, mappe di passaggio, controllo di coerenza;
- `test/infra/mob-js-modules-check.js`: le invarianti di repeat/invalidate in forma eseguibile;
- `test/docs/INCOERENZE.md`: storico delle correzioni (collegato alle invarianti in §13).

Diagrammi (rimandano alle sezioni con § e alle invarianti con I). Sono generati da `doc/diagrams/` con
`node src/js/mob/mob-js/doc/diagrams/build.js`: quando questo documento cambia, si aggiornano lì e si rigenerano.

- `doc/architettura-panoramica.svg`: ingressi, passi del parse (fase A e fase B), aggiornamenti, stato globale per
  durata con badge colorati in ogni passo, distruzione;
- `doc/architettura-aggiornamento.svg`: un `setState` nel tempo. Mostra i rami asincroni di repeat, invalidate
  nell'item, bindProps, bindText ed eventi; quando ognuno è in coda e quale coda attende; quando la prop è congelata.

![Panoramica](./architettura-panoramica.svg)

![Aggiornamento nel tempo](./architettura-aggiornamento.svg)

---

## 1. Il modello in breve

1. **Segnaposto → elemento reale.** Ogni componente entra nel DOM come custom element segnaposto
   (`web-component/user-component.js`). Il `connectedCallback` legge gli attributi e lo mette in coda
   (`userPlaceholder`). La libreria non cerca i componenti: sono loro a mettersi in coda. Un segnaposto non mostra il
   suo contenuto light: il `<slot>` del suo shadow root è nascosto finché l'elemento non diventa il componente reale
   (`disablePlaceHolderState`/`inizializeCustomComponent`, INCOERENZA 76).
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
| `nonPersisitentComponentSet`                    | id dei componenti non persistenti | `addComponentToStore`                                                         | `removeAndDestroyById`; `removeCancellableComponent` li distrugge tutti al cambio rotta                         |
| `repeatIdsMap` / `invalidateIdsMap`             | scopeId → `[{ repeatId }]`        | `repeat()` / `invalidate()` in `parse/steps/get-params-for-component.js`      | `removeRepeatByRepeatId` filtra (l'array vuoto resta, voluto); `removeRepeaterId` toglie la chiave con lo scope |
| `repeatInstancesMap` / `invalidateInstancesMap` | moduleId → istanza del modulo     | creazione, `setParentRepeater`/`setParentInvalidate`, `set*` in `action/set/` | `destroyNestedRepeat`/`destroyNestedInvalidate`, `removeRepeaterId`/`removeInvalidateId`                        |

**Record del componente** (`component/type.d.ts`), i campi che contano per la logica:

- `element`: il segnaposto fino a `setElementById`, poi l'elemento reale;
- `parentId`, `child` (componentName → id[]): l'albero, ricavato dal DOM (§4);
- `state`: lo store MobStore del componente. Ospita anche i watcher di tutti i moduli dichiarati dal componente;
- `persistent`;
- contesto del repeat: `componentRepeatId`, `currentRepeaterState` (`{ current, index }`), `repeaterInnerWrap`
  (radice dell'item quando il componente non è la radice), `key`, `repeatPropBind`;
- `parentPropsWatcher`: unwatch di `bindProps` e `watchParent`, chiamati per primi alla distruzione;
- `bindEventsHandlers`, `refs`, `methods`, `destroy`. Il freeze non sta nel record: è nello store (`state`, §7.3).

**Istanza di repeat** (`modules/repeater/type.d.ts`): `element` (contenitore), `scopeId`, `observed` (una prop),
`initialized`, `initializeModule`, `unsubscribe` (una funzione), `currentData` (lista renderizzata, deduplicata per key),
`componentChildren` (id dei componenti con quel `componentRepeatId`), `nativeDOMChildren` (radici degli item quando
l'item non ha componenti).

**Istanza di invalidate** (`modules/invalidate/type.d.ts`): `element`, `scopeId`, `observed` (più prop),
`initialized`, `initializeModule`, `unsubscribe` (una per prop), `repeatContext` (item del repeat che lo contiene, §5.6).

### 2.2 Di passaggio: vuote a code ferme

Schema comune: il render restituisce un id (attributo o segnaposto) e salva i dati in una mappa; il parse li consuma
e cancella la voce (delete on read). A code ferme devono essere vuote (`transit-maps.test.js`).

| Struttura                                                    | Produce                                                      | Consuma                                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `userPlaceholder`                                            | `connectedCallback` del segnaposto                           | `getFirstUserChildPlaceholder` (parse)                                    |
| `staticPropsMap`                                             | `staticProps()`                                              | `getPropsFromParent` (in `getParamsFromPlaceholder`)                      |
| `currentRepeaterValueMap`                                    | `setRepeatAttribute` (render dell'item)                      | `getComponentRepeaterState` (in `getParamsFromPlaceholder`)               |
| `bindPropsMap`, `bindComponentTobindId`                      | `bindProps()`                                                | `addCurrentIdToBindProps` (apply iniziale), `applyBindProps` a fine parse |
| `bindEventMap`                                               | `bindEvents()`                                               | `applyBindEvents` (parse)                                                 |
| `tempDelegateEventMap`, `eventToAdd`                         | `delegateEvents()`                                           | `applyDelegationBindEvent` (fine parse)                                   |
| `bindEffectMap`                                              | `bindEffect()`                                               | `applyBindEffect`, `applyBindEffectFromComponent`                         |
| `bindTextToInitializeMap`/`PlaceholderMap` (e `bindObject…`) | `bindText()`/`bindObject()` + `connectedCallback`            | `switchBindTextMap`/`switchBindObjectMap` (fine parse)                    |
| `onMountCallbackMap`                                         | `onMount()`                                                  | `fireOnMountCallback`; `removeAndDestroyById` se mai montato              |
| `slotPlaceholder`                                            | `connectedCallback` di `<mobjs-slot>`                        | `convertToRealElement`, svuotata dopo ogni conversione                    |
| `repeatIdHostMap`/`invalidateIdHostMap`                      | `connectedCallback` di `<mobjs-repeat>`/`<mobjs-invalidate>` | primo accesso al contenitore (§5.2); destroy dello scope se mai inizial.  |
| `activeRepeatMap`                                            | `watchRepeat`, inizio aggiornamento                          | `watchRepeat`, fine aggiornamento                                         |

Rete di sicurezza: `removeOrphanTempIds` a ogni cambio rotta svuota `staticPropsMap`, `bindEventMap`, `bindPropsMap`,
`bindComponentTobindId`, `currentRepeaterValueMap` (valori di item i cui segnaposto sono usciti dal DOM prima di essere
creati, INCOERENZA 73). Un residuo in queste mappe sparisce alla rotta successiva: per vederlo serve il controllo
assoluto a pagina montata.

### 2.3 Registri degli eventi delegati

`eventDelegationMap` (WeakMap elemento → eventi), `eventTargetRefs` (tipo → WeakRef[]), `activeHandlers`,
`eventRegistered`. Un solo listener per tipo di evento sulla root. La potatura (`cleanDelegateEvent`) è pigra: gira alla
fine di ogni parse.

### 2.4 Code e lock

`queque`, `repeaterQueque`, `invalidateQueque` (§7). `shouldFireEvent` (`modules/common-event.js`): lock "un evento per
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
| `inizializeApp`                                  | root con il wrapper         | `true`                                          |
| `loadPage`                                       | contenuto della rotta       | `false`                                         |
| `updateRepeater` (via `MAIN_STORE_PARSER_ASYNC`) | contenitore del repeat      | ereditato dallo scope (`componentIsPersistent`) |
| `inizializeInvalidateWatch` (idem)               | contenitore dell'invalidate | ereditato dallo scope                           |
| `renderComponent` (idem)                         | `attachTo`                  | ereditato dal componente                        |

### 3.2 Un'iterazione (`parse/parse-function-while.js`)

1. `getFirstUserChildPlaceholder(element)`: primo segnaposto in coda contenuto in `element`. Lo toglie dalla coda e
   lo segna come preso (`consumedPlaceholder`): se un repeat lo sposta prima della conversione, il `connectedCallback`
   non lo rimette in coda (INCOERENZA 63).
2. `getParamsFromPlaceholder`:
    - l'id, generato nel costruttore del segnaposto;
    - `parentId`, con `getParentIdFromWeakElementMap`: primo antenato DOM registrato in `weakElementMap`;
    - i props: dataset + `staticProps`, filtrati su quelli esportabili;
    - gli id dei moduli: `bindProps`, `bindEvents`, `bindEffect`;
    - il contesto del repeat: `componentRepeatId`, `key`, `repeatPropBind`, valore da `currentRepeaterValueMap`.
3. `addComponentToStore`: crea lo store e registra il componente in `componentMap`, `instanceMap`,
   `nonPersisitentComponentSet` e nei `componentChildren` del repeat. `element` è ancora il segnaposto.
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
    distrutto) e si passa al segnaposto successivo:
    - segnaposto ancora nel DOM: la funzione-componente non ha restituito un elemento (`''`, solo testo). Warning
      `must return an element` (INCOERENZA 72);
    - segnaposto uscito dal DOM durante l'await A: componente distrutto (il destroy rimuove il segnaposto, che è ancora
      il suo `element`) o rimosso dal codice utente. Niente warning (INCOERENZA 73).

    I segnaposto staccati non vengono ripresi: escono da `userPlaceholder` al disconnect.

9. `transferAllAttributes`, `applyBindEffectFromComponent`, `setElementById` (elemento reale + `weakElementMap`).
10. `getInvalidateFunctions`/`getRepeatFunctions` (moduli dello scope da inizializzare), `applyBindEvents`.
11. Con `scoped`: `await fireOnMountCallback` subito. **Punto di await B.**
12. `inizializeCustomComponent` (callback del custom element).
13. Nella lista `functionToFireAtTheEnd`: onMount, repeat, invalidate e watcher di `bindProps`.

### 3.3 Fase finale

1. `getBindRefs` + `addBindRefsToComponent`.
2. `functionToFireAtTheEnd.toReversed()`, quindi i figli prima dei padri. Per ogni componente: `await onMount()`,
   poi i `initializeModule` dei repeat, quelli degli invalidate e infine i watcher di `bindProps`. Si saltano i
   componenti non più in `componentMap`, distrutti durante il parse (es. durante l'await di un componente successivo):
   niente onMount né moduli su un componente morto (INCOERENZA 73).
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

- **Id**: nasce nel costruttore del segnaposto (`MobCore.getUnivoqueId`).
- **Padre**: è la posizione nel DOM al momento del parse, dopo lo spostamento negli slot. È una scelta voluta
  (INCOERENZA 15): la distruzione dei figli e `compareIdOrParentIdRecursive` contano su questa relazione. `bindProps` e
  `staticProps` invece vengono dal componente che **dichiara** il figlio (closure della sua funzione).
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
    7. `removeInvalidateId`/`removeRepeaterId`: le istanze dei moduli di cui è scope e il loro host in
       `*IdHostMap` se il modulo non è mai stato inizializzato;
    8. `componentChildren` del suo repeat, `instanceMap`, `nonPersisitentComponentSet`, residui di `bindPropsMap`, la
       callback di `onMount` se non è mai stata chiamata;
    9. DOM, azzeramento dei riferimenti, `componentMap.delete`.
- **Cambio rotta**: `removeCancellableComponent` distrugge in blocco tutti i componenti non persistenti.

---

## 5. Repeat e invalidate

### 5.1 Creazione (fase A, `getParamsForComponentFunction`)

**`repeat()`**:

1. genera il `repeatId`;
2. lo registra in `repeatIdsMap[scope]` e crea l'istanza con `initialized: false`;
3. `currentData` = stato iniziale (deduplicato per key);
4. `getRepeatIntialRender`, per ogni item:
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
(`setParentRepeater`/`setParentInvalidate`) e l'host nella host map. Il segnaposto viene rimosso al **primo accesso al
contenitore**: `getRepeatParent` e `getInvalidateParent` hanno questo effetto collaterale. Per il repeat anche
`removeRepeaterWebComponent` all'inizio di `watchRepeat`; per l'invalidate una chiamata esplicita a
`getInvalidateParent` all'inizio di `inizializeInvalidateWatch`.

### 5.3 Inizializzazione (fase B)

Due percorsi, a seconda di chi ha creato il modulo.

- **Dal parse dello scope.** A fine parse lo scope chiama i `initializeModule` di tutti i moduli registrati sotto di
  lui (`getRepeatFunctions`/`getInvalidateFunctions`), compresi quelli creati nel render degli item. Sono
  nell'ordine di registrazione, quindi l'esterno prima dell'interno.
- **Da un repeat o invalidate dopo il proprio parse.** Lo scope non viene ri-parsato, quindi i moduli creati dal nuovo
  render vanno inizializzati a parte: `inizializeNestedRepeat` e `inizializeNestedInvalidate` con (scope, contenitore).

`initializeModule` fa sempre gli stessi passi:

1. calcola l'aggiornamento perso (§5.7);
2. attacca il watch (`watchRepeat`/`inizializeInvalidateWatch`);
3. `initialized = true`;
4. solo per il repeat senza componenti: `setRepeaterNativeDOMChildren`.

### 5.4 Aggiornamento del repeat (`modules/repeater/watch/index.js`, `onUpdate`)

1. Se lo stesso repeat è già in corso (`activeRepeatMap`) esce senza toccare nulla: l'aggiornamento in corso
   disegna i dati attuali. Altrimenti `addActiveRepeat`, nello stesso passo sincrono: controllo e registrazione stanno
   prima di qualunque `await` (INCOERENZA 69).
2. Entra nelle code `tick` e `repeaterTick` e congela la prop osservata (`freezePropById`, §7.3).
3. `await beforeUpdate()`. Poi, se il repeat non esiste più o il contenitore è staccato: `removeActiveRepeat`,
   scongela ed esce.
4. Con `clean`: distrugge i componenti dell'item, i moduli annidati, i componenti rimasti nel contenitore, poi svuota.
5. `updateRepeater`:
    - `addWithKey`/`addWithoutKey`, in modo sincrono: aggiornano `currentData`, distruggono gli item tolti (§11.1),
      riusano i nodi degli item rimasti, renderizzano i nuovi (attributi e contesto come in §5.1);
    - poi `await` del parse del contenitore.
6. Aggiorna `currentRepeaterState` (valore e indice reale) di ogni componente rimasto, raggruppato per item.
7. In `useNextLoop`:
    - `afterUpdate`;
    - `removeActiveRepeat`, scongela la prop, esce dalle code;
    - `inizializeNestedInvalidate`/`inizializeNestedRepeat` sul contenitore;
    - `setRepeaterNativeDOMChildren` se non ci sono componenti.

### 5.5 Aggiornamento dell'invalidate (`inizialize-invalidate-watch.js`, `onUpdate`)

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
    7. inserisce e fa `await` del parse;
    8. esce dalle code;
    9. inizializza i moduli annidati, scongela, `afterUpdate`.

### 5.6 Contesto dell'item

Per lo stesso item esistono due fonti, che a code ferme devono coincidere:

- **proxi `current`** (`getRepeatProxi`): closure passata al `render` dell'item. Legge `currentData` del repeat a ogni
  accesso (con key cerca `item[key] === keyValue`). Restituisce `REPATE_PROXI_FAIL` se il repeat è distrutto. Lo
  leggono `bindProps`, `bindText`, `bindObject`, `bindEffect` e i render;
- **`currentRepeaterState`** nel record del componente: arriva dagli attributi al parse e lo aggiorna `watchRepeat`
  dopo il parse (punto 6 di §5.4). Lo leggono `bindEvents`, `delegateEvents` e `bindProps` (secondo e terzo argomento
  della callback). I nodi nativi hanno solo il proxi.

Il contesto scende nel DOM **non ancora parsato** solo prima dell'inserimento, in due modi:

- attributi sui segnaposto (`setRepeatAttribute`);
- `repeatContext` sugli invalidate (`setInvalidateRepeatContext`).

In entrambi i casi vince il primo valore assegnato: con render annidati il primo a girare è il più interno.

Chi ricostruisce contenuto dentro un item senza passare dal repeat, cioè l'invalidate, deve riapplicare il contesto
(INCOERENZA 64). `repeatContext` contiene solo ciò che non cambia per la vita dell'item: repeatId, prop osservata, key
e proxi. Valore e indice si leggono dal proxi.

### 5.7 Stato cambiato tra il primo render e il watcher

Finestra: dal render sincrono (fase A) al watcher (fase B). Un `setState` in quella finestra non trova il watcher.
Regola (INCOERENZE 67/68): **non ritardare il render; riconciliare quando nasce il watcher.** Ogni modulo salva
qualcosa al render e lo confronta all'inizializzazione:

| Modulo        | Salva al render                                    | Alla nascita del watcher                               |
| ------------- | -------------------------------------------------- | ------------------------------------------------------ |
| repeat        | riferimento dello stato osservato (`initialState`) | `missedUpdate = { current, previous }` → `onUpdate`    |
| invalidate    | riferimenti delle prop osservate (`renderedState`) | `missedProps` → un solo rebuild                        |
| bindText/Obj. | output del primo render (`initialRender`)          | `render() !== initialRender` → `onUpdate`              |
| bindProps     | riferimenti dello stato del padre (`initialState`) | prima prop diversa → `onUpdate`                        |
| bindEffect    | nulla                                              | applica sempre lo stato corrente quando crea i watcher |

### 5.8 Distruzione

Ordine: prima i **moduli** (`destroyNestedInvalidate`/`destroyNestedRepeat`: unsubscribe + rimozione dell'istanza),
poi i **componenti** (`removeAndDestroyById` su quelli tracciati + `destroyComponentInsideNodeById(scope, contenitore)`
per tutti gli altri dello scope nel contenitore), infine il **DOM**. Quando si distrugge uno scope basta
`removeAndDestroyById`: lo store spegne i watcher e `removeRepeaterId`/`removeInvalidateId` tolgono le istanze. I
percorsi che fanno questi passi sono elencati in §11.1.

---

## 6. Moduli bind ed eventi

| Modulo                  | Render                                                                                    | Parse (consumo)                                            | Reazione                                                                                                                                                                                           | Pulizia                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `bindProps`             | `setBindProps`: `observe` esplicito o rilevato con `props({}, {}, 0)`; attributo con l'id | `addCurrentIdToBindProps`: applicazione iniziale           | fine parse: `watchById` sullo store del componente che dichiara (+ `repeatPropBind`); coda `tick`, attende `repeaterTick` e `invalidateTick`, deduplica, `useNextLoop` → `setStateById` sul figlio | unwatch in `parentPropsWatcher` del figlio; residui con `removeCurrentIdToBindProps`   |
| `bindText`/`bindObject` | `<mobjs-bind-text>`/`<mobjs-bind-object>` + `initialRender`                               | `switchBind*Map`: nodo = genitore del segnaposto           | `watchById` sullo scope; attende `repeaterTick` e `invalidateTick`, deduplica, `useNextLoop` → `useFrame`                                                                                          | pigra: `!ref.deref()?.isConnected` → unsubscribe; oppure `state.destroy()` dello scope |
| `bindEffect`            | attributo sul nodo, o `ATTR_BIND_EFFECT_INSTANCE` sul componente                          | `applyBindEffect(element)`, `applyBindEffectFromComponent` | applica subito (`useFrame`); al cambio attende `repeaterTick` e `invalidateTick`, controlla il nodo, `useNextLoop` → `useFrame`                                                                    | pigra, come sopra                                                                      |
| `bindEvents`            | attributo con l'id                                                                        | `applyBindEvents` sulla radice del componente              | handler: lock, `await tick()`, callback con `currentRepeaterState`                                                                                                                                 | `removeEventListener` alla distruzione                                                 |
| `delegateEvents`        | attributo con l'id                                                                        | `applyDelegationBindEvent` a fine parse                    | un listener per tipo sulla root; lock (`:FORCE` lo salta), `await tick()`                                                                                                                          | `cleanDelegateEvent`, pigra, a fine parse                                              |
| `staticProps`           | id in `staticPropsMap`                                                                    | `getPropsFromParent`                                       | —                                                                                                                                                                                                  | delete on read                                                                         |
| `setRef`                | attributi                                                                                 | `getBindRefs` a fine parse → `refs` dello scope            | —                                                                                                                                                                                                  | filtrati con `element.contains` a ogni lettura                                         |
| `onMount`               | `onMountCallbackMap`                                                                      | `fireOnMountCallback`                                      | il valore restituito diventa la callback `destroy`                                                                                                                                                 | delete dopo l'esecuzione                                                               |
| slot                    | `<mobjs-slot>`                                                                            | `convertToRealElement`                                     | —                                                                                                                                                                                                  | `clearSlotPlaceholder` dopo ogni conversione                                           |

**I bind non hanno un registro.** I watcher di `bindText`, `bindObject` e `bindEffect` vivono nello store del
componente che li dichiara e si scollegano in modo pigro: alla prima notifica con il nodo staccato o raccolto dal GC
(INCOERENZA 28). Per questo osservano **anche** le prop dei repeat e invalidate dello scope
(`getRepeaterObservedByComponentid`, `getInvalidateObservedByComponentid`): quando un item viene rimosso, la stessa
notifica che rimuove il nodo fa scattare la pulizia.

---

## 7. Code e ordinamento

### 7.1 Le tre code

| Coda              | Entra                                                         | Si attende                                                             |
| ----------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `tick` (`queque`) | repeat, invalidate, watcher di `bindProps`, `renderComponent` | eventi (`bindEvents`, `delegateEvents`), `loadPage`, utente (`tick()`) |
| `repeaterTick`    | repeat                                                        | moduli bind, invalidate dentro un item                                 |
| `invalidateTick`  | invalidate                                                    | moduli bind                                                            |

`tick()` si risolve quando la coda resta vuota alla fine di un `useNextLoop`.

Le tre code sono istanze di `createTickQueue` (`queque/create-tick-queue.js`): stessa logica, stesso limite (100.000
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
  coda vuota con la cascata ancora in corso (`queque/readme.md`).
- **Mai attendere una coda che contiene se stessi**: una funzione-componente renderizzata da repeat, invalidate o
  `renderComponent` non deve fare `await tick()` (deadlock). Si usa `onMount`.
- Una nuova attesa va aggiunta solo verso il basso della gerarchia. La coda dei repeat non attende mai quella degli
  invalidate.

### 7.3 Freeze durante l'aggiornamento

Repeat e invalidate congelano la prop osservata per tutto l'aggiornamento. Restano bloccati `setState`, `updateState`,
`setStateById`, `updateStateById` e le scritture via proxi (INCOERENZA 13); nello stesso tick vince il primo cambio.
L'unica fonte del freeze è lo store del componente (`frozenProp`, letto con `getFrozenProps()`): `storeSetEntryPoint`
salta in silenzio le scritture (§14, O1).

**Chi tiene la prop** (`component/action/freeze.js`, INCOERENZA 70). Più moduli possono osservare la stessa prop, quindi
MobJs non chiama lo store direttamente:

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

| Domanda                                                 | Primitiva                                                                                                                                          |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| dati di un componente dall'id                           | `componentMap.get(id)`                                                                                                                             |
| id dall'elemento / componente più vicino sopra un nodo  | `getIdFromWeakElementMap`, `getParentIdFromWeakElementMap`                                                                                         |
| il modulo X è dentro lo scope Y (anche indirettamente)? | `compareIdOrParentIdRecursive`                                                                                                                     |
| moduli di uno scope dentro un contenitore               | `getRepeatOrInvalidateInsideElement` (`skipInitialized` per creare, `onlyInitialized` per distruggere, `includeParentElement` per un item rimosso) |
| componenti di uno scope dentro un contenitore           | `destroyComponentInsideNodeById` (ricorsivo sull'albero `child`)                                                                                   |
| componenti, nodi nativi e dati di un repeat             | `getRepeaterComponentChildren`, `getRepeaterNativeDOMChildren`, `getRepeaterInstancesCurrentData`                                                  |
| componenti di un item per key                           | `getElementsByKeyAndRepeatId`, `getRepeaterInnerWrap`                                                                                              |
| prop osservate dai moduli di uno scope                  | `getRepeaterObservedByComponentid`, `getInvalidateObservedByComponentid`                                                                           |
| passare un contesto al DOM non ancora parsato           | attributi sul segnaposto (`setRepeatAttribute`) o campo sull'istanza del modulo (`setInvalidateRepeatContext`), prima dell'inserimento             |
| passare dati utente dal render al parse                 | mappa di passaggio id → dati, delete on read (§2.2)                                                                                                |
| sapere se un aggiornamento asincrono è finito           | le tre code (§7)                                                                                                                                   |
| il modulo esiste ancora dopo un `await`?                | `checkRepeaterExistence`, `checkInvalidateExistence`, `componentMap.has`, `isConnected`                                                            |

Una relazione nuova si **salva al momento della creazione**, nel record che esiste già (istanza del modulo o record
del componente). Ricostruirla ogni volta dal DOM con un'euristica è l'alternativa scartata nella prima versione della
correzione 64.

---

## 10. Invarianti

Ogni invariante indica dove è garantita e, se c'è, il test che la controlla.

- **I1 — Record del componente.** Un componente esiste in `componentMap` da `addComponentToStore` a
  `removeAndDestroyById`. Dopo `setElementById` `element` è il nodo reale. A code ferme nessun componente ha
  l'elemento staccato dal DOM (`mob-js-modules-check.js`).
- **I2 — Albero dal DOM.** `parentId` è il primo componente sopra il segnaposto al momento del parse, dopo gli
  slot. `child` del padre contiene l'id. La distruzione scende da `child` (INCOERENZA 15).
- **I3 — Proprietà dei moduli.** Repeat e invalidate appartengono allo scope che li dichiara, mai all'item. Ogni id
  compare una sola volta in `*IdsMap[scopeId]` e ha la sua istanza (`mob-js-modules-check.js`).
- **I4 — Contenitore dedicato.** Il contenitore di un modulo è il genitore del suo segnaposto, sta dentro l'elemento
  dello scope e non è condiviso con un altro modulo (`repeat.json`, `invalidate.json`, controllo di coerenza).
- **I5 — Due fasi.** Il primo render è sincrono e immediato. Il watcher nasce a fine parse (o dall'inizializzazione
  dei moduli annidati). Lo stato cambiato nel mezzo si riconcilia alla nascita del watcher, mai ritardando il render
  (INCOERENZE 67/68, §5.7).
- **I6 — Chi inizializza.** Un modulo si inizializza una sola volta (`isInizialized` + `initialized`), dal parse
  dello scope se nasce nel render dello scope, da `inizializeNested*` sul contenitore se nasce in un re-render di
  repeat o invalidate.
- **I7 — Contesto dell'item.** Il contesto del repeat entra nel DOM non parsato solo prima dell'inserimento, con
  attributi o `repeatContext`; vince il primo assegnato. Chi ricostruisce contenuto dentro un item lo riapplica
  (INCOERENZA 64). A code ferme proxi `current` e `currentRepeaterState` coincidono (`repeat-proxi.test.js`).
- **I8 — Distruzione.** Moduli, poi componenti, poi DOM. Per un item rimosso: moduli con `includeParentElement: true`
    - componenti tracciati + `destroyComponentInsideNodeById(scope, item)`. Per un contenitore che si ricostruisce
      (invalidate, `clean`): moduli senza `includeParentElement` + componenti del contenitore. Lo stesso insieme di passi
      in tutti i percorsi di §11.1 (INCOERENZE 27, 65).
- **I9 — Code.** Ogni aggiornamento asincrono che cambia il DOM entra nella sua coda prima di qualunque `await` ed
  esce in ogni percorso. Le attese seguono la gerarchia di §7.2. Nessuno attende una coda che contiene se stesso
  (INCOERENZA 66 per l'aggiunta di `repeaterTick` all'invalidate).
- **I10 — Freeze.** Durante l'aggiornamento di un repeat o invalidate la prop osservata è congelata per tutte le vie
  di scrittura, proxi compreso (INCOERENZA 13). La prop si scongela solo quando nessun modulo in corso e non l'utente
  la tengono (INCOERENZA 70). Un repeat non ha mai due aggiornamenti in parallelo: guardia `activeRepeatMap`
  controllata e registrata prima di qualunque `await` (INCOERENZA 69). A code ferme nessuna prop è congelata dai
  moduli (`repeat-concurrent-update.test.js`).
- **I11 — Mappe di passaggio.** Ogni voce è consumata da un solo parse e a code ferme le mappe sono vuote
  (`transit-maps.test.js`). Un segnaposto preso dal parse non torna in coda (INCOERENZA 63).
- **I12 — Persistenza ereditata.** Tutto ciò che è renderizzato da un componente persistente è persistente. I non
  persistenti si distruggono in blocco al cambio rotta.
- **I13 — Parse concorrenti.** Ogni parse si limita al proprio contenitore o consuma le voci che legge (§3.4). Una
  nuova collezione globale di passaggio deve rispettare la stessa regola.
- **I14 — Bind senza registro.** I watcher dei bind vivono nello store dello scope e si scollegano in modo pigro con
  `!ref.deref()?.isConnected`: staccato **o** raccolto (INCOERENZA 28). Osservano anche le prop dei moduli dello
  scope.
- **I15 — Esistenza dopo un `await`.** Dopo ogni `await` (`beforeUpdate`, parse, tick) si ricontrolla che il modulo
  o il nodo esista ancora prima di toccarlo (`check*Existence`, `isConnected`, `REPATE_PROXI_FAIL`). Vale anche per
  la funzione-componente async (await A): dopo l'await `repeat()`/`invalidate()` di un componente distrutto non si
  registrano, il parse salta il componente e la fase finale salta i componenti distrutti (INCOERENZE 73, 74).
- **I16 — Errori.** Le code si liberano anche in caso di errore (`finally` in `renderComponent`, lock eventi in
  `finally`). `onMount` e `destroy` sono in try/catch. `beforeUpdate`/`afterUpdate` non sono protetti di proposito:
  un errore dell'utente deve far fallire l'app.

---

## 11. Percorsi paralleli

La stessa operazione è implementata in più punti. Una correzione in uno di questi va verificata in tutti gli altri.

### 11.1 Rimozione di contenuto

| Percorso                                   | Moduli annidati                                                 | Componenti tracciati              | Altri componenti dello scope                         | DOM                                           |
| ------------------------------------------ | --------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------- | --------------------------------------------- |
| `addWithKey`, item con componenti          | sì, `includeParentElement: true`                                | `removeAndDestroyById` per key    | `destroyComponentInsideNodeById(scope, item)`        | `elementWrapper.remove()` o con il componente |
| `addWithKey`, item nativo                  | sì, `includeParentElement: true`                                | —                                 | `destroyComponentInsideNodeById(scope, item)`        | non reinserito (`replaceChildren`)            |
| `addWithoutKey`, item con componenti       | sì, `includeParentElement: true`                                | `removeAndDestroyById` per indice | `destroyComponentInsideNodeById(scope, item)`        | `elementWrapper.remove()` o con il componente |
| `addWithoutKey`, item nativo               | sì, `includeParentElement: true`                                | —                                 | `destroyComponentInsideNodeById(scope, item)`        | `element.remove()`                            |
| repeat con `clean`                         | sì, sul contenitore                                             | tutti i `componentChildren`       | `destroyComponentInsideNodeById(scope, contenitore)` | `textContent = ''`                            |
| rebuild dell'invalidate                    | sì, sul contenitore                                             | —                                 | `destroyComponentInsideNodeById(scope, contenitore)` | `textContent = ''`                            |
| `renderComponent` con `clean`, `removeDOM` | sì, `includeContainer: true` (`clearNodeById`)                  | —                                 | `destroyComponentInsideNodeById(componente, nodo)`   | `textContent = ''`                            |
| distruzione dello scope                    | via `removeRepeaterId`/`removeInvalidateId` + `state.destroy()` | figli da `child`                  | —                                                    | `element.remove()`                            |

Contenitore e nodo si svuotano sempre con `clearNodeById({ id, container, includeContainer })`
(`component/action/remove-and-destroy/clear-node-by-id.js`): moduli annidati, componenti, DOM, nell'ordine di I8. La
usano rebuild dell'invalidate e `clean` del repeat (`includeContainer: false`: il contenitore è del modulo stesso) e
`renderComponent`/`removeDOM` (`includeContainer: true`: il nodo può essere il contenitore di un modulo del
componente). Un nuovo percorso che svuota un nodo deve passare da lì (INCOERENZA 75).

### 11.2 Recupero dello stato perso

repeat, invalidate, bindText, bindObject, bindProps (§5.7). Una nuova forma di modulo reattivo che separa il render
dal watcher deve avere lo stesso recupero.

### 11.3 Attesa delle code prima di leggere

bindProps, bindText, bindObject, bindEffect, invalidate dentro un item (§7.2). Chi legge il proxi `current` o
`currentData` mentre un repeat può essere in corso deve attendere `repeaterTick`.

### 11.4 Contesto dell'item

I tre render di `repeater/update/utils.js` (`getRepeatIntialRender`, `updateRepeaterWitoutKey`,
`updateRepeaterWithtKey`) e il rebuild dell'invalidate: tutti chiamano `setRepeatAttribute` e
`setInvalidateRepeatContext`.

### 11.5 Inizializzazione dei moduli annidati

Dopo il parse di `watchRepeat` e dopo quello di `inizializeInvalidateWatch`. `renderComponent` non la fa: il
componente renderizzato è parsato e inizializza da solo i propri moduli.

---

## 12. Dove va una correzione — checklist

1. **Quale invariante è violata?** Se non se ne trova una, prima va capito se il comportamento è voluto (come per le
   INCOERENZE 14 e 15).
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

## 13. INCOERENZE di MobJs ↔ invarianti

| #   | Invariante | Correzione                                                          | Nota sulla struttura                                                                                           |
| --- | ---------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 13  | I10        | freeze nello store                                                  | lo store è l'unica fonte del freeze (§14, O1 risolto)                                                          |
| 14  | —          | voluto, documentato                                                 | conseguenza di I9: il callback dell'evento gira dopo `tick()`                                                  |
| 15  | I2         | voluto, documentato                                                 | albero dal DOM, provenienza dei dati dal dichiarante                                                           |
| 16  | —          | router                                                              | fuori dal modello dei componenti                                                                               |
| 27  | I8         | `includeParentElement` per gli item rimossi                         | primitiva esistente estesa con un'opzione                                                                      |
| 28  | I14        | `!deref()?.isConnected`                                             | stessa condizione di `delegateEvents`                                                                          |
| 62  | I7         | `nativeDOMChildren` da `currentData`                                | una sola fonte dei dati renderizzati                                                                           |
| 63  | I11, I13   | `consumedPlaceholder` (WeakSet)                                     | stato "preso dal parse" nel modulo che possiede la coda (§14, O2)                                              |
| 64  | I7         | `repeatContext` salvato alla creazione, riapplicato dall'invalidate | la prima versione ricostruiva il contesto dal DOM: sostituita perché si salva la relazione alla creazione (§9) |
| 65  | I8         | `destroyComponentInsideNodeById` sull'item e con `clean`            | allineati i percorsi di §11.1                                                                                  |
| 66  | I9         | invalidate nell'item attende `repeaterTick`                         | stessa attesa dei bind (§11.3)                                                                                 |
| 67  | I5         | `missedUpdate`/`missedProps`                                        | regola delle due fasi                                                                                          |
| 68  | I5         | `initialRender`/`initialState` nei bind                             | stessa regola estesa ai bind (§11.2)                                                                           |
| 69  | I10        | guardia `activeRepeatMap` prima di ogni `await`                     | guardia esistente resa atomica, tolto il ripristino dello stato (§14, O6)                                      |
| 70  | I10        | contatore dei moduli + blocco dell'utente sul freeze                | lo store resta l'unica fonte, MobJs decide quando congelare (§7.3)                                             |
| 71  | I9         | limite unico (100.000) delle tre code                               | implementazione unica `createTickQueue` (§7.1, §14 O7)                                                         |
| 72  | I1         | componente senza elemento: warning e componente saltato             | il parse continua con il segnaposto successivo (§3.2, §14 O8)                                                  |
| 73  | I15, I11   | componente distrutto durante il parse: saltato, pulizia nel destroy | fase finale solo per i vivi; `onMount` e host tolti da `removeAndDestroyById`                                  |
| 74  | I15        | `repeat()`/`invalidate()` di un componente distrutto                | non si registrano: niente `TypeError` sullo store distrutto né moduli per un id morto                          |
| 75  | I8         | `clearNodeById` per ogni nodo svuotato                              | primitiva unica per i quattro percorsi di §11.1 che svuotano un nodo (§14 O9)                                  |
| 76  | —          | `<slot>` dello shadow root nascosto nel segnaposto                  | regola unica per ogni segnaposto, senza toccare l'host (§1, §14 O10)                                           |

---

## 14. Osservazioni dalla lettura

Punti emersi scrivendo questo documento. **Non sono bug accertati**: sono candidati da rileggere con la checklist di
§12, in particolare per capire se una patch si può riassorbire nella struttura.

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
