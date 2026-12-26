# MobMotion: test delle animazioni

Libreria quasi tutta di calcolo: la maggior parte dei file non tocca il DOM e si testa in Node con un **clock
finto**. Il resto (scroller, plugin) va nel browser.

---

## 1. API pubblica

Da `src/js/mob/mob-motion/index.js`: `MobMotionCore`, `MobTween`, `MobTimeline`, `MobScroll` (+ plugin da
`plugin/index.js`).

| Modulo                        | Export                                                                                                                               | Metodi principali                                                                                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tween.js` (`MobTween`)       | `createTimeTween`, `createSpring`, `createLerp`, `createSequencer`, `createMasterSequencer`, `createScrollerTween`, `createStaggers` | tween/spring/lerp: `goTo`, `goFrom`, `goFromTo`, `set`, `setImmediate`, `stop`, `pause`, `resume`, `subscribe`, `subscribeCache`, `onComplete`, `get`, `getFrom`, `getTo`, `setData`, `resetData`, `updateEase` (tween), `updateConfig`/`updateConfigProp` (spring), `destroy` |
|                               |                                                                                                                                      | sequencer: `goTo`, `goFrom`, `goFromTo`, `add`, `label`, `draw`, `setDuration`, `getDuration`, `setStretchFactor`, `subscribe`, `subscribeCache`, `onStop`, `destroy`                                                                                                          |
| `timeline.js` (`MobTimeline`) | `createAsyncTimeline`, `createSyncTimeline`                                                                                          | async: `goTo`, `goFrom`, `goFromTo`, `set`, `add`, `addAsync`, `createGroup`/`closeGroup`, `label`, `get`, `isActive`/`isPaused`/`isSuspended`, `getDirection`, `pause`, `resume`, `suspend`, `stop`, `reverseNext`, `onComplete`, `onLoopEnd`                                 |
|                               |                                                                                                                                      | sync: `play`, `playFrom`, `playReverse`, `playFromReverse`, `reverse`, `pause`, `resume`, `stop`, `setDuration`, `getTime`, `onUpdate`, `onComplete`, `onLoopEnd`                                                                                                              |
| `scroller.js` (`MobScroll`)   | `createParallax`, `createScrollTrigger`                                                                                              | DOM: browser                                                                                                                                                                                                                                                                   |
| `core.js` (`MobMotionCore`)   | `setDefault`, `printDefault`, `getDefault`, `mq`, `useVelocity`, `clamp`                                                             | `mq` e `useVelocity` sono DOM                                                                                                                                                                                                                                                  |

Easing: `animation/tween/tween-config.js`. Config delle spring: `animation/spring/spring-config.js`.

Fonti della specifica: `docs/data/mob-motion/*.json` (`tween-spring-lerp`, `sequencer`, `stagger`,
`create-stagger`, `async-timeline`, `sync-timeline`, `parallax`, `scroll-trigger`, `defaults`, `utils`) e
`docs/data/plugin/*.json`.

## 2. Clock finto (`fake-browser`)

Riferimento eseguibile: `test/infra/fake-browser.js`, `test/node/mob-motion/clock/helpers.js` (`setupClock`, `track`,
`flush`), `test/node/mob-motion/clock/time-tween.shared.js`.

**Cosa sostituisce**

- `requestAnimationFrame` / `cancelAnimationFrame`: una coda che avanza **solo** quando il test chiama `advance`.
- `performance.now()`: via `Object.defineProperty(globalThis.performance, 'now', …)`. Il loop usa
  `getTime()` (`mob-core/events/raf-utils/time.js`) che legge `globalThis.performance.now()`.
- `addEventListener`/`removeEventListener` su `globalThis` (un `EventTarget`) e un `document` minimo
  (`visibilityState: 'visible'`): servono perché `handle-frame.js` **all'import** registra `visibilitychange` e
  `catchAnimationReject`.

**Ordine di import**: `fake-browser` va caricato **prima** di qualunque modulo che importi `handle-frame.js`
(tutto MobMotion, il barrel `@mobCore`). Nel POC: `import { advance } from './fake-browser.mjs'` e poi
`await import(...mob-motion/index.js)`. Nell'infrastruttura definitiva si può aggiungere con un secondo `--import`
solo per `test/node/mob-motion/**`.

**`advance(ms, hz)`**: per ogni frame avanza il tempo di `1000/hz`, esegue i callback in coda, poi attende un
`setTimeout(0)`.

- **Usare `setTimeout(0)`, non `setImmediate`.** Con `deferredNextTick` il loop rimanda il next tick con
  `useNextLoop` (`setTimeout(0)`, `handle-frame.js` ~480) e solo dopo richiede il frame successivo. Con
  `setImmediate` il next tick può arrivare dopo il frame successivo e il loop si ferma: nel primo POC uscivano solo
  4 frame.
- `hz` parametrico: **60** (Linux) e **120** (Mac ProMotion). I bug "solo su Mac" del loop dipendono dagli fps:
  testare sempre entrambe le frequenze quando il comportamento è legato al tempo.

**Warm-up degli fps**: il primo `goTo` di un time tween attende `MobCore.useFps()` (`mob-time-tween.js:394`).
`loadFps` (`load-fps.js`) consuma frame di warm-up più una finestra di misura, **una volta per processo**
(`isFpsReady`). Conseguenze:

- il primo test del file deve avanzare molto più della durata dell'animazione (il POC usa 3000ms per un tween di
  500ms);
- i test successivi no → ordine-dipendente. Soluzione per l'infrastruttura: `warmup(hz)` nel setup del file, che
  chiama `MobCore.useFps()` e fa `advance` finché si risolve. Da quel momento ogni test parte "a regime".
- `useFps` misura gli fps dai delta del clock finto: a 120Hz `instantFps` sarà ~120. Un file che vuole testare
  entrambe le frequenze deve farlo in **processi diversi** (due file, o un file parametrizzato via variabile
  d'ambiente), perché la misura resta quella del primo warm-up.

**Regole per i test con il clock**

- `setupClock(hz)` nel `before`: warmup degli fps e loop tenuto acceso oltre i 2000ms del primo avvio
  (`firstRunDuration`, in cui `fps` vale `instantFps`). Il primo avvio in sé è testato in `test/node/mob-core/raf/`
  (INCOERENZE §8, corretta).
- `guardLoopStop(hz)` accanto al `before`: dopo ogni test richiede loop fermo e cache vuota. Un'animazione va quindi
  fatta finire, fermata o distrutta. In pausa il loop resta acceso per il time tween e per lo stagger in cache; per
  spring e lerp senza stagger in cache si ferma (`loop-stop.shared.js`).
- Ogni Promise che può essere rifiutata va passata a `track()`: in Node una rejection `animationStop` non gestita fa
  fallire il test in corso.
- I subscriber ricevono i valori con `useFrame`: un frame dopo il calcolo. `unsubscribe` e `stop` lasciano passare
  il valore del frame già in coda.
- Stagger: `MobCore.store.set('instantFps', hz)` dopo `setupClock`, altrimenti `each` resta scalato a 60.
- Spring e lerp integrano per frame: l'invarianza si verifica contro traiettorie di riferimento con tolleranza, non
  per uguaglianza.
- `pendingFrames()` (`fake-browser.js`) dice se il loop è fermo.

**Risultati del POC** (tween lineare 0→100, 500ms): 32 valori a 60Hz, 62 a 120Hz, ultimo valore esattamente 100,
sequenza monotona, Promise di `goTo` risolta.

## 3. File puri vs DOM

Classificazione per uso **diretto** di `window`, `document`, `getComputedStyle`, `HTMLElement`, `matchMedia`,
`getBoundingClientRect`, `offsetWidth`, `style.` (grep, 2026-12-09). "Puro" = testabile in Node con `fake-browser`.

**Puri (Node)**

- `animation/tween/*`, `animation/spring/*`, `animation/lerp/*`
- `animation/sequencer/*` (sequencer, master sequencer, create-stagger, insert/merge/order rows, sync-actions…)
- `animation/async-timeline/*`, `animation/sync-timeline/*`
- `animation/utils/**`, compreso `tween-action/tween-validation.js`: le sue due funzioni DOM
  (`domNodeIsValidAndReturnElOrWin`, `domNodeIsValidAndReturnNull`, ~riga 715) usano `document.querySelector` ma
  sono importate solo da `mob-scroller.js`. Il resto del file è validazione pura (con lo shim di
  `STRUTTURA.md` §3 per `Element`).
- `animation/scroller/`: `mob-scroller-tween.js`, `mob-scroller-utils.js`, `mob-scroller-pin-utils.js`,
  `mob-scroller-emitter.js`, `mob-scroller-constant.js`, `get-constant-from-regex.js`, `warning.js`
- `utils/functions-utils.js`, `utils/merge-deep.js`
- `core.js` (tranne `mq`, `useVelocity`), `setup.js`

**DOM (browser)**

- `animation/scroller/mob-scroller.js`, `mob-scroller-pin.js`, `mob-scroller-marker.js`
- `event/velocity-utils/handle-velocity.js` (`useVelocity`)
- `utils/media-manager.js` (`mq`)
- tutti i plugin: `body-scroll`, `horizontal-scroller`, `mouse-parallax`, `page-scroll`, `slide`,
  `smooth-scroller`. Attenzione: `plugin/page-scroll/page-scroller.js` legge `window.innerHeight`/`scrollY`
  **all'import** (top-level `let`): non importare `plugin/index.js` in Node.

Stato a livello di modulo: `plugin/slide/slide.js` (`slideItems`), `handle-velocity.js` (molti `let`),
`page-scroller.js`, `body-scroll.js`. Più il loop rAF di MobCore (`handle-frame.js`: `callback`, `fps`,
`isFrameRunning`, `isStopped`, `realFps`…, `handle-cache.js`, `handle-frame-index.js`, `load-fps.js`).

## 4. Cosa asserire

- **Valore finale esatto** (`===`) e Promise risolta.
- **Valori intermedi con tolleranza**: per un easing noto, valore al tempo `t` ≈ `ease(t/duration)` entro `eps`.
- **Monotonìa** per easing monotoni; overshoot atteso per `easeOutBack`/spring.
- **Numero di frame** ≈ `duration * hz / 1000` (± qualche frame di avvio): rileva frame persi/doppi.
- **Invarianza rispetto agli Hz**: a 60 e 120Hz il valore allo stesso tempo deve coincidere entro tolleranza; la
  durata reale non deve dipendere dagli fps.
- **Interruzioni**: `stop` rigetta/risolve la Promise come documentato; `pause`/`resume` riprendono dal punto
  giusto; un nuovo `goTo` durante un'animazione riparte dal valore corrente.
- **Callback**: ordine di `subscribe`, `onComplete`, `onStop`; `subscribeCache` con stagger.
- **Valori come funzioni** (`{ x: () => target }`), due comportamenti distinti:
    - time tween, spring, lerp: funzione letta **una volta alla chiamata** (`set`/`goTo`/`goFrom`/`goFromTo`); cambiare
      la variabile in corsa non sposta la destinazione, la chiamata successiva la rilegge. `getToNativeType`/
      `getFromNativeType` restituiscono la funzione, `getTo`/`getFrom` il numero.
    - async timeline: il passo conserva la funzione, rivalutata a ogni esecuzione del passo (ogni `play()`, ogni giro).
    - sequencer: funzione riletta **a ogni `draw`**, anche fuori dal segmento (valore fermo a `fromValue`/`toValue`),
      per `goTo`, `goFrom`, `goFromTo`.
- **Determinismo**: stessa sequenza → stessi valori a ogni esecuzione.

## 5. Checklist

**Calcolo puro (nessun clock)**

- [x] easing di `tween-config.js`: estremi `f(0)=0`, `f(1)=1`, alcuni valori intermedi noti.
- [x] `clamp` e utility di `animation-utils.js`.
- [x] `merge-deep.js`, `functions-utils.js`.
- [x] stagger (`stagger-constant.js`): `get-default-stagger`, `get-radial-stagger`, `type` (`equal`, `start`,
      `end`, `center`), `each`, `waitComplete`, griglia (`col`, `row`, `direction`: `col`/`row`/`radial`), `from`
      (`start`, `end`, `center`, `edges`, `random`, indice, `{x,y}`) → ordine/ritardi attesi. `random` va
      testato per proprietà (permutazione valida), non per valori.
- [x] spring config: preset di `spring-config.js`.
- [x] sequencer: `draw` a progressi noti (0, 0.5, 1) senza rAF; `add`, `label`, `setStretchFactor`; valori come
      funzioni riletti a ogni `draw` (`goTo`, `goFrom`, `goFromTo`, anche fuori dal segmento); getter `getType`,
      `getDuration`, `getLabels` (ordine, duplicati, scala con `setDuration` e `syncTimeline.add`), validazione di
      `duration` e `label`, scala ripetuta e inserimenti dopo `syncTimeline.add` (INCOERENZE 34–38, corrette).
- [x] `setDefault`/`getDefault`/`printDefault`. Sezione `syncTimeline` (`duration`, default 1000ms) usata
      dalla sync timeline senza `duration` valida; scroller tween senza `duration` usa `parallaxTween.duration`.
      Validazione delle durate: `sequencer`, `syncTimeline`, `parallaxTween` > 0, `tween` >= 0 (warning, resta il
      valore corrente) (nota della INCOERENZA 36, corretta).

**Con clock finto (60 e 120Hz)**

- [x] time tween: `goTo`, `goFrom`, `goFromTo`, `set`, `setImmediate`, `stop`, `pause`/`resume`, `updateEase`,
      cambio di destinazione in corsa, `destroy`; valori come funzioni letti alla chiamata (non in corsa),
      `getToNativeType`/`getFromNativeType`; `duration` negativa (costruttore o `goTo`) → warning e default,
      `duration: 0` → tween istantaneo (INCOERENZA 39, corretta).
- [x] spring: arrivo a riposo, `updateConfig`, `updateConfigProp`, stop; valori come funzioni letti alla chiamata;
      `config`/`configProps` cambiati in corsa, con la velocità che continua (INCOERENZA 110, corretta).
- [x] time tween, spring e lerp prima del primo frame (dopo `flush`, prima di `advance`): `pause`, `resume`, `stop`,
      `immediate`, `setImmediate`, nuova corsa; con stagger in attesa degli fps
      (`spring-lerp-resume-before-fps.test.js`) (INCOERENZA 111, corretta).
- [x] spring e lerp con stagger, tra l'ultimo frame e l'`onComplete`: `stop` + `goTo` (INCOERENZA 111, corretta), `goTo`
      (INCOERENZA 112, corretta).
- [x] async timeline in pausa tra la partenza del passo e il primo frame del tween: time tween, spring, lerp
      (INCOERENZA 111, corretta); in pausa tra `play*()` e il primo passo, anche in attesa degli fps
      (`async-timeline-before-fps.test.js`) (INCOERENZA 113, corretta).
- [x] async timeline, in pausa nessun passo parte fino a `resume()`: `addAsync` risolto in pausa, ultimi frame dello
      stagger, `reverseNext` durante un ritardo (INCOERENZE 29 e 114, corrette).
- [x] async timeline, `stop` e un nuovo `play*()` tra `play*()` e il primo passo, a ogni microtask e in attesa degli
      fps (INCOERENZA 118, corretta); `stop` a ogni microtask dei primi 8 frame (INCOERENZA 122, corretta).
- [x] async timeline, chiamate dentro una callback: `destroy` dentro `add`, `addAsync` e `suspend` (INCOERENZA 119,
      corretta); `playReverse` e `stop` dentro `onLoopEnd` (INCOERENZA 123, corretta).
- [x] lerp: convergenza, `stop`; valori come funzioni letti alla chiamata.
- [x] getter di stato comuni a time tween, spring, lerp (`tween-getters.test.js`, solo 60Hz: non dipendono dagli fps):
      `get`, `getInitialData`, `getFrom`, `getTo`, `get*NativeType`, `getType`, `getId`, `getRelative` (valore del
      costruttore), `isActive`, `resetData`; stato alla chiamata, in corsa, all'arrivo, dopo `stop`, `set`/`setImmediate`, `goFrom`/`goFromTo`, `reverse`,
      pausa; copie restituite; `relative` (spostamento dal valore corrente per tutti i metodi, solo chiavi passate,
      from/to assoluti) (INCOERENZE 30–33, corrette). Metodi pubblici solo per uso interno (`clearCurrentPromise`,
      `validateInitialization`, `setData`, `freezeStagger`/`unFreezeStagger`): coperti indirettamente da timeline e
      scroller, non testati come API.
- [x] stagger su tween/spring: `subscribeCache`, ordine e ritardi; nessun subscriber (INCOERENZA 116, corretta); griglia
      per righe incompleta, anche sul sequencer (INCOERENZA 117, corretta).
- [x] sync timeline: `play`, `playReverse`, `reverse`, `pause`, `resume`, `getTime`, loop/yoyo, `onLoopEnd`;
      `playFrom` con label inesistente (INCOERENZA 38, corretta); senza `duration` o con `duration` non valida
      dura il default `syncTimeline.duration` (1000ms), non i 10 del sequencer.
- [x] async timeline: `add`, `addAsync`, gruppi, `label`, `reverseNext`, `suspend`, `stop`, loop; valori come
      funzioni rivalutati a ogni `play()` e a ogni giro; passo con `duration: 0` (salto alla destinazione senza
      valori intermedi, INCOERENZA 39); `relative` ignorato nella timeline (costruttore, passo singolo con warning,
      `inheritProps`, `forceFromTo`, yoyo, `playReverse`, valori funzione; INCOERENZE 42 e 44); ultimo passo
      `addAsync` risolto a loop fermo, anche con un nuovo `play()` dopo (INCOERENZA 115, corretta); callback di
      `suspend` chiamata solo quando il passo è raggiunto (INCOERENZA 120, corretta); `playFrom` e `playFromReverse` con
      label inesistente, da ferma e a corsa in atto (INCOERENZA 124, corretta).
- [x] async timeline, opzioni del costruttore (time tween lineare, 60 e 120Hz): un test per opzione che la distingue
      dal suo opposto (`repeat` di default e `-1` con `stop`, `autoSet`, `freeMode` × `autoSet` su secondo `play()` e
      su tween spostato prima di `play()`, `inheritProps`, `forceFromTo` dopo uno spostamento esterno) e le interazioni
      dichiarate dalla doc: `freeMode` visibile solo con `autoSet: false`, `forceFromTo` attiva `inheritProps`,
      `forceFromTo` con gruppo `waitComplete: false`, yoyo con `autoSet` / `freeMode` / `forceFromTo`, `goFrom`
      all'indietro (warning e stop; con `forceFromTo` si inverte, INCOERENZA 47). Definire la timeline (o
      aggiungere passi) riporta il tween ai dati iniziali e ferma un tween in corsa: voluto, prima si definisce poi si
      anima (INCOERENZA 46). Con `inheritProps: false` nessun passo tocca il tween (INCOERENZA 121, corretta).
- [x] master sequencer pilotato a mano (`draw`) e in sync timeline. Scroller tween: coperto nel browser
      (`scroll-trigger.test.js`, `parallax.test.js`); in Node pilotato a mano solo in `stagger-double-draw.test.js`.
- [x] MobCore raf-utils: `useFrame`, `useNextTick`, `useNextFrame`, `useFrameIndex`, `useCache`, stop del loop
      quando la coda è vuota, `deferredNextTick`. Cache (code degli stagger): update/fire, `fireObject`, freeze/unFreeze
      (anche con il frame della entry passato durante il freeze), `clean`, `remove`, `unsubscribe`, `update({ frame: 0 })`
      da un callback della cache (segnalibro `firedFrame`). Limite del contatore dei frame (10M): `frame-limit.test.js`,
      con i moduli interni pilotati nell'ordine di `handle-frame.js`. Errore in una funzione di ogni coda:
      `callback-error.test.js` (INCOERENZA 100). Subscriber della cache che si ferma da solo (INCOERENZA 101).
      `delta`, la durata reale del frame: `frame-delta.test.js`; spring e lerp con fps non misurati, in ritardo o frame
      persi: `spring-lerp-before-fps.test.js`, `spring-lerp-frame-duration.test.js` (INCOERENZA 102).
      Segnali di calo (`shouldMakeSomething`, `mustMakeSomething`): `slowdown-signals.shared.js`,
      `display-change.test.js` (INCOERENZA 103).
      Chiavi dei frame futuri (`useFrameIndex`, `useCache` in pausa, distanze non intere): `future-frame-key.test.js`
      (INCOERENZE 104, 105); `resume()` dal `subscribeCache` di un altro tween:
      `mob-motion/clock/stagger-resume-from-cache.test.js`. Due `draw` nello stesso frame:
      `mob-motion/clock/stagger-double-draw.test.js` (INCOERENZA 106).

**Browser**

- [x] `createScrollTrigger`, `createParallax` (viewport fissata, scroll programmatico) (INCOERENZE 17, 18).
- [x] `start`/`end` e `dynamicStart`/`dynamicEnd`: `scroll-trigger-start-end.test.js`, 23 casi con valori attesi ricavati
      dalla doc (verticale e orizzontale, start da bottom/right e da top/left, px/vh/vw con segno, tutte le aggiunte,
      posizione di default, `dynamic*` con ogni posizione). Lettura delle stringhe e warning in Node:
      `test/node/mob-motion/pure/scroller-start-end.test.js`.
- [x] pin, marker.
- [x] `mq`, `useVelocity`.
- [x] plugin (`test/browser/mob-motion/plugin/`; senza doc, comportamento atteso dall'intento dei moduli, decisione
      dell'utente 2026-12-10): slide, body-scroll, page-scroll, mouse-parallax, smooth-scroller (rotella, drag, frecce,
      snap, figli), horizontal-scroller (INCOERENZE 23–26). Body scroll con `duration: 0` (anchor): passa la durata
      al tween senza `Math.max(1, …)` (INCOERENZA 39); una `duration` negativa dà il warning del tween e usa il
      default globale dei tween (decisione dell'utente).

## 6. Trappole

- `fake-browser` prima di tutto (import-time side effects di `handle-frame.js`).
- `setTimeout(0)` tra i frame, non `setImmediate`.
- Warm-up fps: una volta per processo, misurato sulla frequenza del primo `advance`.
- Non importare `plugin/index.js` in Node (`page-scroller.js` legge `window` all'import).
- Un `goTo` non awaited che resta pendente a fine file tiene vivo il processo solo se ci sono timer reali: con il
  clock finto no, ma chiamare comunque `destroy()`.
- La sync timeline non ha `getDuration`: per verificarne la durata senza clock si legge una label di un sequencer
  aggiunto (`getLabels()` restituisce i tempi scalati sulla timeline; la `duration` del sequencer è un'unità astratta).
- Async timeline: `play()` riporta i tween ai valori iniziali e ha qualche frame di avvio; per vedere un salto di valore
  (es. `duration: 0`) il tween deve partire da un valore diverso da quello che produrrebbe il difetto (non 0).
