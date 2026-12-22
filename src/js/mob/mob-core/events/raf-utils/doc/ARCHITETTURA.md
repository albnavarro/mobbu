# Raf-utils — architettura e invarianti

Documento interno. Descrive il loop di `requestAnimationFrame` di MobCore: chi lo accende e chi lo ferma, in che ordine
girano le code dentro un frame, come si calcolano tempo e fps, quali regole devono valere sempre. Serve a due cose:

- decidere **dove** va una correzione, usando i meccanismi che esistono già (§13);
- rileggere il codice per trovare comportamenti incoerenti (§14).

Se documento e codice non coincidono vale il codice: si aggiorna il documento. I riferimenti sono a funzioni e file
(percorsi relativi a `src/js/mob/mob-core/events/raf-utils/`), non a numeri di riga. Stato del codice: 2026-12-22 (dopo
`23f838acf`, con le correzioni 100–106 di `INCOERENZE.md`).

Documenti collegati:

- `docs/data/mob-core/events.json`: uso, metodo per metodo (sito);
- `test/docs/MOB-MOTION.md` §2: il clock finto con cui si testa il loop in Node;
- `test/node/mob-core/raf/`: i test che fissano i comportamenti descritti qui;
- `test/docs/INCOERENZE.md`, voci 8 (tempo e lag), 22 (`unFreeze`), 57 (`currentFrame` fuori dallo store), 100 (errori nelle
  funzioni), 101 (contatore della cache), 102 (`delta`), 103 (segnali di calo), 104 (chiavi dopo una pausa),
  105 (distanze non intere), 106 (due valori sullo stesso frame);
- `src/js/mob/mob-core/store/doc/ARCHITETTURA.md` §2.4: la coda di `useNextLoop`, usata anche dal next tick.

Diagrammi (rimandano alle sezioni con §, alle invarianti con I, alle osservazioni con O). Sono generati da
`doc/diagrams/` con `node src/js/mob/mob-core/events/raf-utils/doc/diagrams/build.js`: quando questo documento cambia,
si aggiornano lì e si rigenerano.

- `doc/architettura-panoramica.svg`: ingressi, giro del loop, condizione di arresto, stato, cache;
- `doc/architettura-frame.svg`: due frame nel tempo e la tabella "da dove chiamo, quando gira";
- `doc/architettura-tempo.svg`: come un timestamp diventa `time`, `delta`, `fps` e segnali di calo.

![Panoramica](./architettura-panoramica.svg)

![Un frame nel tempo](./architettura-frame.svg)

![Tempo e fps](./architettura-tempo.svg)

---

## 1. Il modello in breve

1. **Un solo loop per tutta la pagina.** Ogni modulo mette funzioni in una coda; `handle-frame.js` chiede un solo
   `requestAnimationFrame` alla volta ed esegue tutte le code in quel frame.
2. **Un frame ha due tempi.** `render` gira dentro il rAF: è il momento per scrivere nel DOM. `nextTickFn` gira dopo: è
   il momento per leggere e per calcolare i valori del frame successivo. Con `deferredNextTick` (default `true`) il
   secondo tempo è in un `setTimeout(0)`, quindi fuori dal rAF.
3. **Ogni funzione gira una volta sola.** Nessuna coda è permanente: chi vuole un'animazione si rimette in coda a ogni
   frame.
4. **Il loop si ferma da solo.** Alla fine di ogni giro `nextTickFn` controlla se c'è altro lavoro. Se non c'è, non
   chiede un altro frame.
5. **Il futuro si indirizza con un numero.** `useFrameIndex` e `useCache` non usano timer: calcolano la chiave
   `frame corrente + n` e aspettano che il contatore ci arrivi.
6. **Il tempo è quello del loop, non dell'orologio.** `time` avanza solo mentre il loop gira. Il tempo perso in pause e
   blocchi non si recupera (INCOERENZA 8).
7. **Nessun try/catch**, come nel resto di MobCore. Un errore resta non gestito, ma il giro interrotto riprende e il
   loop continua (§4.4).

---

## 2. Lo stato

Tutto lo stato è a livello di modulo, quindi unico per la pagina.

### 2.1 Le code

| Coda               | File                    | Contenuto                                            | Si svuota                                                           |
| ------------------ | ----------------------- | ---------------------------------------------------- | ------------------------------------------------------------------- |
| `callback`         | `handle-frame.js`       | funzioni del prossimo frame (`useFrame`)             | subito dopo il suo ciclo, prima di `handleFrameIndex` e della cache |
| `indexCallbackMap` | `handle-frame-index.js` | chiave del frame → funzioni (`useFrameIndex`)        | una chiave alla volta, dopo averla eseguita                         |
| `subscriberMap`    | `handle-cache.js`       | id → `{ fn, data, freeze }`; `data`: chiave → valore | una voce alla volta; `clean`, `remove`, `unsubscribe`               |
| `callbacks`        | `handle-next-tick.js`   | `{ cb, priority }` (`useNextTick`)                   | dopo averle eseguite tutte                                          |
| `callbacks`        | `handle-next-frame.js`  | funzioni per il frame dopo (`useNextFrame`)          | `get()`: passano in `callback` alla fine del next tick              |

### 2.2 Lo stato del loop (`handle-frame.js`)

| Variabile                                                | Significato                                                                                           |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `isFrameRuning`                                          | un giro è in corso: dal `requestAnimationFrame` fino alla fine di `nextTickFn`                        |
| `isStopped`                                              | il prossimo frame è una **ripartenza**. Vero all'inizio, a loop fermo, con la tab nascosta            |
| `currentStep`                                            | prossima coda di `runFrame` da eseguire: diverso da 0 solo in un frame interrotto da un errore (§4.4) |
| `rawTime`, `loopTime`, `time`                            | ultimo timestamp del browser; somma dei delta accettati; la stessa somma arrotondata                  |
| `currentFrame`                                           | numero del frame. La copia letta dagli altri moduli è in `frame-state.js`                             |
| `frameDelta`                                             | durata del frame corrente, passata alle funzioni come `delta` (§7.1)                                  |
| `fps`, `maxFps`, `frames`, `fpsPrevTime`                 | media su un secondo, fps di riferimento, contatori della media                                        |
| `realFps`, `frameDurations` e i suoi due indici          | media mobile delle durate reali degli ultimi 10 frame                                                 |
| `requiresMakeSomethingState`, `shouldMakeSomethingState` | segnali di calo, alzati per 4 secondi                                                                 |

### 2.3 Altrove

| Dove                               | Cosa                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `frame-state.js`                   | `currentFrame`. Modulo separato per evitare un import circolare (INCOERENZA 57)                     |
| `firedFrame`, uno per modulo       | "segnalibro" di `handle-frame-index.js` e `handle-cache.js`: ultima chiave già eseguita (§9.2)      |
| `cacheCoutner` (`handle-cache.js`) | quante voci restano da consegnare in tutta la cache: tiene acceso il loop                           |
| `eventStore`                       | `instantFps` (misura), `deferredNextTick` (opzione), `requestFrame` (segnale per accendere il loop) |
| `load-fps.js`                      | `isFpsReady`, `pendingPromise`: stato della misura                                                  |

---

## 3. Accendere e fermare il loop

### 3.1 Chi lo accende

`initFrame` chiede il rAF solo se `isFrameRuning` è falso. Non tutti gli ingressi la chiamano:

| Ingresso                                         | Accende il loop | Come                                                                     |
| ------------------------------------------------ | --------------- | ------------------------------------------------------------------------ |
| `useFrame`                                       | sì              | `initFrame`                                                              |
| `useFrameIndex`                                  | sì              | `eventStore.emit('requestFrame')`: l'evento evita un import circolare    |
| `useNextTick`, `useNextFrame`, `useCache.update` | **no**          | la funzione resta in coda finché qualcun altro non accende il loop (O10) |

L'uso previsto dei tre che non lo accendono è **dentro** un giro: `useFrame(() => useNextTick(...))`. Lì il loop è già
acceso e `nextTickFn` vede il lavoro in coda.

### 3.2 Chi lo ferma

Alla fine di `nextTickFn` il loop continua se almeno una condizione è vera:

1. `callback` non è vuota (comprende le funzioni di `useNextFrame` appena spostate);
2. `indexCallbackMap` non è vuota;
3. `cacheCoutner > 0`;
4. `time < 2000` (`firstRunDuration`): all'inizio il loop gira comunque due secondi, per avere fps stabili.

Altrimenti si ferma: `isStopped = true`, `currentFrame` torna a 0 e i due segnalibri a -1. Si può azzerare senza
spostare chiavi proprio perché le code sono vuote (I7).

Le condizioni 2 e 3 sono conteggi, non verifiche: una voce che nessuno raggiungerà mai tiene acceso il loop per sempre,
un conteggio troppo basso lo ferma troppo presto. Quasi tutti i difetti di §14 sono di questo tipo.

### 3.3 Tab nascosta

`handleVisibilityChange` imposta `isStopped = visibilityState !== 'visible'`. Il browser sospende i rAF da solo: qui si
segna soltanto che il prossimo frame è una ripartenza. Se però `visible` arriva prima del primo frame, il segno è già
stato tolto e quel frame è trattato come un'interruzione (§7): il risultato è lo stesso.

---

## 4. Un giro del loop

Diagramma: `architettura-frame.svg`.

### 4.1 `render`, dentro il rAF

Il punto 1 è in `render`, gli altri in `runFrame`.

1. **tempo** (§7) e **fps** (§8); `isStopped = false`;
2. `callback`: le funzioni di `useFrame`, più quelle di `useNextFrame` del giro prima. Poi la lista si svuota;
3. `handleFrameIndex.fire(N)`: le funzioni con chiave `N`;
4. `handleCache.fire(N)`: per ogni subscriber non congelato, il valore con chiave `N`;
5. `currentFrame` passa a `N + 1`;
6. `nextTickFn`: subito, oppure con `useNextLoop` se `deferredNextTick` è attivo.

La lista si svuota al punto 2 e non alla fine: una `useFrame` chiamata ai punti 3 e 4 (per esempio un tween avviato da
un elemento dello stagger) deve restare per il frame dopo.

### 4.2 `nextTickFn`

1. se il contatore ha raggiunto il limite, lo riporta a 0 (§9.3);
2. `handleNextTick.fire`: ordina per priorità ed esegue;
3. sposta le funzioni di `useNextFrame` in `callback`;
4. `isFrameRuning = false`, poi decide se continuare (§3.2).

`isFrameRuning` resta vero per **tutto** il giro. Una `useFrame` chiamata tra il rAF e il next tick si mette solo in
coda: non parte un secondo rAF e il next tick di `N` precede sempre il frame `N + 1` (I1).

### 4.3 `deferredNextTick`

| Valore           | Quando gira il next tick                                 | Rispetto ai microtask |
| ---------------- | -------------------------------------------------------- | --------------------- |
| `true` (default) | nella coda di `useNextLoop`, un `setTimeout(0)` dopo rAF | dopo                  |
| `false`          | in fondo a `render`, nello stesso rAF                    | prima                 |

Con `true` il next tick condivide la coda con `computed` e `wait` di MobStore, in ordine di prenotazione. Ciò che
disegna su un canvas va quindi in `useFrame`: nel next tick arriverebbe fuori dal rAF.

### 4.4 Errore in una funzione

`isFrameRuning` si abbassa solo alla fine di `nextTickFn`: un giro lasciato a metà bloccherebbe il loop per tutta la
pagina. Quindi il giro va sempre finito (INCOERENZA 100). Lo schema è quello di `useNextLoop` (store, §2.4):
`try/finally`, l'errore **non** è intercettato.

1. La coda toglie la funzione che ha lanciato e conserva quelle dopo di lei. La cache toglie la voce **prima** di
   chiamare la funzione.
2. `runFrame` o `nextTickFn` si riprenota con `useNextLoop`. `runFrame` riparte dalla coda interrotta (`currentStep`), non
   dalla prima: una `useFrame` chiamata da `useFrameIndex` resta per il frame dopo.
3. `isFrameRuning`, `currentFrame`, `time`, `fps` e `delta` non cambiano: per le funzioni è ancora lo stesso frame.

Conseguenze:

- si perde solo il lavoro della funzione che ha lanciato;
- le funzioni rimaste girano fuori dal rAF: ciò che scrivono nel DOM può comparire un frame dopo;
- ogni errore costa un `setTimeout`. La ripresa non aspetta il rAF successivo perché una funzione che lancia a ogni frame
  dimezzerebbe la velocità di tutte le animazioni. In Chrome, con 5 tween che lanciano a ogni frame una spring non
  rallenta; con 20 sì (metà corsa in 1190ms invece di 298), perché il browser distanzia i `setTimeout` annidati.

---

## 5. Le code

### 5.1 Quale usare

| Metodo                 | Per                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `useFrame(fn)`         | scrivere nel DOM nel primo frame disponibile                                                                   |
| `useNextTick(fn)`      | leggere dal DOM, calcolare, prenotare la scrittura successiva                                                  |
| `useNextFrame(fn)`     | un ciclo: gira sempre nel frame dopo, mai in quello corrente                                                   |
| `useFrameIndex(fn, n)` | una funzione tra `n` frame. Non si può annullare né congelare                                                  |
| `useCache`             | valori futuri per un subscriber che si deve poter fermare o mettere in pausa: è lo stagger di `subscribeCache` |

La distanza `n` di `useFrameIndex` e `frame` di `useCache.update` passano da `sanitizeFrame` (`frame-state.js`): le code
cercano la chiave esatta, quindi serve un intero. I decimali sono arrotondati, i negativi valgono 0, `NaN` e `Infinity`
valgono 0 con un `console.warn` (INCOERENZA 105).

### 5.2 Da dove chiamo, quando gira

`N` è il frame in corso; per le ultime due righe è l'ultimo frame eseguito. Verificata eseguendo il codice.

| Chiamata fatta da           | `useFrame` | `useFrameIndex(fn, 0)` | cache, `frame: 0` | `useNextTick` | `useNextFrame` |
| --------------------------- | ---------- | ---------------------- | ----------------- | ------------- | -------------- |
| callback di `useFrame`      | `N`        | `N`                    | `N`               | tick di `N`   | `N + 1`        |
| callback di `useFrameIndex` | `N + 1`    | `N + 1`                | `N`               | tick di `N`   | `N + 1`        |
| callback della cache        | `N + 1`    | `N + 1`                | `N + 1`           | tick di `N`   | `N + 1`        |
| tra il rAF e il next tick   | `N + 1`    | `N + 1`                | `N + 1`           | tick di `N`   | `N + 1`        |
| callback di `useNextTick`   | `N + 1`    | `N + 1`                | `N + 1`           | tick di `N`   | `N + 1`        |
| fuori dal giro, loop acceso | `N + 1`    | `N + 1`                | `N + 1`           | tick `N + 1`  | **`N + 2`**    |
| loop fermo                  | `N + 1`    | `N + 1`                | aspetta (§3.1)    | aspetta       | aspetta        |

Come leggerla:

- dentro un ciclo in corso la lista cresce mentre viene percorsa. Una `useFrame` in `useFrame` e un `useNextTick` in
  `useNextTick` girano **subito**, in fondo alla stessa lista: chi si richiama da solo così blocca la pagina. Per un
  ciclo servono `useNextFrame`, oppure `useFrame` e `useNextTick` alternati (O11);
- con `n > 0` la chiave è `currentFrame + n`. `currentFrame` cambia alla fine di `render`: `useFrameIndex(fn, 2)` arriva
  a `N + 2` se chiamata durante `render`, a `N + 3` se chiamata nel next tick;
- `useNextFrame` da fuori arriva un frame più tardi, perché entra in `callback` solo alla fine del prossimo next tick.

### 5.3 Priorità del next tick

`handleNextTick.add(fn, priority)`: numero più basso, prima. Il default è 100. `MobCore.useNextTick` non espone la
priorità; la usano gli eventi di scroll con 0, così le misure dello scroll precedono i calcoli delle animazioni. Una
funzione aggiunta durante l'esecuzione va in fondo, qualunque priorità abbia.

---

## 6. `useCache` (`handle-cache.js`)

Un subscriber è un id con la sua funzione e una mappa `data`: chiave del frame → valore. Serve allo stagger: a ogni
frame il tween calcola **un** valore e ogni elemento lo riceve con il suo ritardo.

| Metodo                                  | Effetto                                                                                       |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `add(fn)`                               | crea il subscriber, restituisce `{ id, unsubscribe }`                                         |
| `update({ id, callbackObject, frame })` | valore da consegnare tra `frame` frame. Se la chiave è già occupata **vince l'ultimo** valore |
| `fireObject({ id, obj })`               | chiama subito la funzione, senza passare dalle chiavi. Fermo se il subscriber è congelato     |
| `freeze(id)`, `unFreeze({ id })`        | pausa e ripresa (§6.1)                                                                        |
| `clean(id)`                             | toglie i valori in attesa, tiene il subscriber                                                |
| `remove(id)`, `unsubscribe()`           | toglie il subscriber e i valori in attesa                                                     |

`cacheCoutner` conta i valori in attesa di **tutti** i subscriber. Lo aumenta solo `update`; lo diminuiscono `fire`,
`clean`, `remove` e `unsubscribe`. `fire` toglie la voce prima di chiamare la funzione, che può quindi fermare il proprio
subscriber (INCOERENZA 101). Deve sempre valere quanto la somma delle dimensioni di `data` (I8). Lo stesso conto
è scritto in quattro punti: §12.

### 6.1 Pausa

- `freeze` segna il frame corrente in `atFrame`. Le voci restano dove sono, `fire` le salta e il contatore non cambia:
  il loop resta acceso per tutta la pausa.
- `unFreeze` sposta **tutte** le voci in avanti dei frame trascorsi (`chiave + corrente - atFrame`): ognuna conserva la
  distanza che aveva (INCOERENZA 22).
- `unFreeze` chiamato da una funzione eseguita da `handleCache.fire(N)`, per esempio `tween.resume()` nel
  `subscribeCache` di un altro tween: il frame `N` è già eseguito (§9.2), quindi **tutte** le voci avanzano di un frame
  in più. Spostare solo quella a distanza 0 cambierebbe le distanze tra gli elementi dello stagger (INCOERENZA 104).
- `update` su un subscriber in pausa conta da `atFrame`, come le voci già in attesa: il valore arriva `frame` frame dopo
  la ripresa, anche se nel frattempo il loop si è fermato e il contatore è ripartito da 0. In pausa il tempo è fermo:
  due `update` con lo stesso `frame` hanno la stessa chiave, vince l'ultimo.

---

## 7. Il tempo

Diagramma: `architettura-tempo.svg`. A ogni frame `render` calcola `timeElapsed`, la durata reale dal frame precedente,
e decide quanto far avanzare `loopTime`:

| Caso                               | Delta                                  | Perché                                                              |
| ---------------------------------- | -------------------------------------- | ------------------------------------------------------------------- |
| ripartenza (`isStopped`)           | 0                                      | il tempo a loop fermo non conta                                     |
| frame oltre 100ms (`lagThreshold`) | un frame nominale, `round(1000 / fps)` | blocco del main thread o cambio di workspace: assorbito in un frame |
| altrimenti                         | `timeElapsed`                          | tempo reale, a qualunque frequenza                                  |

- Un frame oltre 100ms è un'**interruzione**, non un frame lento. La regola non dipende dalla causa né da un evento:
  copre il blocco del main thread, il cambio di workspace del sistema operativo (nessun `visibilitychange`) e il
  ritorno alla tab. Vale anche per i segnali di calo (§8.3).
- Il tempo perso non si recupera, né subito né gradualmente. È una decisione (INCOERENZA 8): non va reintrodotta una
  rincorsa verso l'orologio.
- `time` è un intero e parte da 0. Serve per le **differenze** tra frame; per un tempo assoluto si usa
  `MobCore.getTime()`.
- Il primo frame di ogni accensione vale 0. Sei `useFrame` isolate, con il loop che si ferma tra una e l'altra,
  ricevono tutte lo stesso `time`.
- Tutte le funzioni dello stesso giro, next tick compreso, ricevono gli stessi `time`, `fps` e `delta` (I6).

### 7.1 `delta`

È la durata del frame corrente in millisecondi, il passo di chi avanza per frame: **spring e lerp**. Segue la tabella
qui sopra, tranne alla ripartenza: `time` non avanza, `delta` vale un frame nominale (`1000 / fps`). Con 0 il primo passo
non muoverebbe nulla.

- Non serve nessuna misura: il valore è giusto dal secondo frame, a qualunque frequenza.
- `1000 / fps` non è un sostituto: `fps` è una media dell'ultimo secondo (§8.2). Dopo un calo di prestazioni resta basso,
  e il passo troppo lungo faceva correre le animazioni (INCOERENZA 102).
- **Spring**: un frame lungo è diviso in passi da circa 16ms, altrimenti con molla o attrito alti il calcolo diverge.
- **Lerp**: `velocity` è la quota di distanza percorsa in un frame a 60fps; per un'altra durata si usa l'esponente
  (`1 - (1 - velocity) ** (delta / 16.67)`).
- Con frame persi spring e lerp restano a tempo, come il time tween: non rallentano, il singolo frame lungo fa uno
  spostamento più grande. Oltre i 100ms il tempo è assorbito, come per `time`.

---

## 8. Gli fps

Ci sono quattro valori diversi, ognuno con un compito.

| Valore       | Da dove                                                              | Quando cambia                   | Chi lo usa                                                  |
| ------------ | -------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------- |
| `instantFps` | `loadFps`, con una catena di rAF propria                             | una volta; di nuovo con `force` | stagger (`each`), valore iniziale di `fps`                  |
| `fps`        | frame contati in un secondo di `time`                                | ogni secondo; a ogni ripartenza | frame nominale, mezzo frame della sync timeline, `getFps()` |
| `realFps`    | media delle durate reali degli ultimi 10 frame, interruzioni escluse | ogni frame, a finestra piena    | solo i segnali di calo                                      |
| `maxFps`     | riferimento: il valore più alto raggiunto da `fps`, mai sotto 60     | sale soltanto (O5)              | soglie dei segnali di calo                                  |

### 8.1 `loadFps`

Parte all'import di `handle-frame.js`, indipendente dal loop. Scarta 10 frame, poi raccoglie almeno 400ms e almeno
`duration` campioni (default 20, minimo 10). Prende la mediana, tiene i campioni entro il 25% e ne fa la media. Il
risultato non scende mai sotto 60. Chiamate contemporanee ricevono la stessa Promise; dopo la prima misura la risposta
è immediata.

### 8.2 `fps`

- A ogni ripartenza vale `instantFps`.
- Dopo ogni secondo di `time` diventa la media di quel secondo. Nei primi 2 secondi di vita del loop resta invece
  `instantFps`: il caricamento della pagina falserebbe la media.
- Finché la misura non è finita `instantFps` vale 60.
- È quindi un valore in ritardo: per far avanzare qualcosa a ogni frame si usa `delta` (§7.1).

### 8.3 Segnali di calo

- `shouldMakeSomething()`: `realFps` sotto i 4/5 di `maxFps`. Lo scroller arrotonda i valori, lo smooth scroller mette
  `will-change`.
- `mustMakeSomething()`: `realFps` sotto i 3/5 di `maxFps`. Lo scroller mette `will-change`.

Il segnale resta alzato 4 secondi, poi si rialza al primo frame se il calo continua. La finestra di `realFps` si svuota
a ogni ripartenza e nei primi 2 secondi: finché non ha 10 campioni non c'è nessun calo.

Un segnale deve indicare un calo vero (INCOERENZA 103). Quindi:

- **le interruzioni non contano**: un frame oltre 100ms non entra nella finestra, per la stessa regola di `time` (§7);
- **un frame lungo isolato non basta**: il più lungo della finestra conta quanto il secondo. Due frame lunghi vicini
  contano interi;
- **il riferimento non scende**: `maxFps` è il valore più alto raggiunto da `fps`. Un calo resta segnalato finché dura,
  anche se è regolare (O5).

Limiti accettati:

- sotto i 10fps fissi (tutti i frame oltre 100ms) nessun segnale: per il loop sono tutte interruzioni;
- passando a uno schermo più lento, per esempio da 120 a 60Hz, i segnali restano alzati fino al ricaricamento della
  pagina (O5);
- con i rAF a 30 al secondo i segnali restano alzati, perché il riferimento non scende sotto 60.

---

## 9. Il contatore dei frame

### 9.1 Chi lo scrive

Solo `handle-frame.js`: `+1` alla fine di `render`, 0 quando il loop si ferma o raggiunge il limite. A ogni scrittura
aggiorna la copia in `frame-state.js`.

### 9.2 Il segnalibro `firedFrame`

Durante `fire(N)` il contatore vale ancora `N`. Una voce aggiunta lì con `frame: 0` avrebbe la chiave `N`, già eseguita:
nessuno la raggiungerebbe più e il loop resterebbe acceso per sempre. Quindi `fire` segna la chiave **prima** di
eseguire, e chi aggiunge confronta: se `currentFrame === firedFrame` il minimo diventa 1.

I segnalibri sono due perché le due code girano in momenti diversi dello stesso frame: durante
`handleFrameIndex.fire(N)` la cache di `N` deve ancora girare, e una voce con `frame: 0` arriva in tempo.

### 9.3 Il limite

A 10 milioni di frame il contatore torna a 0. `updateKeys` e `updateFrameId` spostano indietro tutte le chiavi, e
`atFrame` dei subscriber congelati, dello stesso numero: ogni voce arriva allo stesso frame reale. Succede all'inizio
di `nextTickFn`, dopo `fire` e prima di qualunque funzione dell'utente (`frame-limit.test.js`).

---

## 10. Chi usa il loop

| Chi                                       | Schema                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| time tween, spring, lerp                  | `useFrame` → `useNextTick`: calcola il valore, prenota la scrittura e il giro successivo |
| subscriber senza stagger                  | `useFrame`: il valore calcolato nel tick di `N` arriva al frame `N + 1`                  |
| stagger con `subscribe`                   | `useFrameIndex`: `stop` e pausa non fermano i valori già prenotati                       |
| stagger con `subscribeCache`              | `useCache.update`: `stop` li toglie (`clean`), la pausa li congela                       |
| sync timeline, async timeline             | `useNextFrame` per ripetizioni e fine corsa                                              |
| sequencer (`draw`), scroller, `MobSlide`  | `useNextTick`, dando per scontato un loop acceso (O10)                                   |
| eventi di scroll                          | `useFrame` → next tick con priorità 0                                                    |
| MobJs (`bindText`, `bindObject`, effetti) | `useFrame` per scrivere nel DOM                                                          |

---

## 11. Invarianti

- **I1 — Un solo giro alla volta.** Tra la richiesta del rAF e la fine del next tick non parte un altro rAF. Il next
  tick di `N` precede sempre il frame `N + 1`.
- **I2 — Ordine fisso.** `useFrame`, `useFrameIndex`, cache, `currentFrame + 1`, next tick, `useNextFrame` in coda per
  il frame dopo. Dentro ogni coda vale l'ordine di registrazione; nel next tick prima la priorità.
- **I3 — Una volta sola.** Ogni funzione e ogni valore della cache esce dalla coda quando gira. Le ripetizioni sono
  sempre una nuova prenotazione.
- **I4 — Il loop gira se e solo se c'è lavoro**, a parte i primi 2 secondi. Una voce in coda viene sempre raggiunta; a
  code vuote il loop si ferma (`raf-utils.test.js`, controlli su `pendingFrames()`).
- **I5 — Nessuna chiave nel passato.** Una voce ha sempre una chiave che il contatore deve ancora eseguire: lo
  garantiscono `sanitizeFrame` (§5.1), i segnalibri (§9.2) e lo spostamento di `unFreeze` (§6.1).
- **I6 — Un solo `{ time, fps, delta }` per giro**, uguale in `render` e nel next tick.
- **I7 — Il contatore torna a 0 solo a code vuote, o spostando tutte le chiavi.** Ogni punto che azzera `currentFrame`
  azzera anche i due segnalibri.
- **I8 — `cacheCoutner` è la somma delle voci in attesa.** Mai negativo, anche se un subscriber si ferma dal
  proprio callback (`raf-utils.test.js`, `loop-stop.shared.js`).
- **I9 — Il tempo avanza e non rincorre.** `time` non diminuisce; un frame oltre 100ms vale un frame nominale;
  nessun recupero (`lag.shared.js`, `first-run.shared.js`).
- **I10 — La pausa conserva le distanze.** Dopo `unFreeze` ogni voce manca degli stessi frame che mancavano al `freeze`,
  anche a cavallo del limite. Se `unFreeze` è chiamato da `handleCache.fire` si conta dal frame dopo: quello corrente è
  già eseguito (§6.1).
- **I11 — Un giro iniziato finisce sempre.** Un errore rimanda le funzioni rimaste, non le cancella, e non cambia frame né
  `time`. Chi lancia esce dalla coda e non viene richiamato (§4.4, `callback-error.test.js`). È l'equivalente di I14
  dello store.

---

## 12. Percorsi paralleli

La stessa operazione è scritta in più punti. Una correzione in uno va verificata negli altri.

| Operazione                                     | Dove                                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- |
| calcolare una chiave ancora da eseguire        | `add` (`handle-frame-index.js`), `update` e `unFreeze` (`handle-cache.js`)         |
| diminuire `cacheCoutner`                       | `fire`, `clean`, `remove`, `unsubscribe`                                           |
| segnare la chiave eseguita                     | `fire` dei due moduli; `resetFiredFrame` dei due moduli                            |
| riportare `currentFrame` a 0                   | `performFrameCounterReset`, ramo di arresto di `nextTickFn`                        |
| spostare le chiavi al limite                   | `updateKeys`, `updateFrameId`                                                      |
| riconoscere una ripartenza (`isStopped`)       | in `render`: delta, contatori di `fps`, finestra di `realFps`                      |
| aggiungere a `callback`                        | `add`, `nextTickFn` (`useNextFrame`)                                               |
| eseguire una coda e poi svuotarla              | `fireCallback`, `handleNextTick.fire`, `handleFrameIndex.fire`, `handleCache.fire` |
| sequenza di un frame, ripetuta a mano nei test | `runFrame` in `frame-limit.test.js`                                                |

---

## 13. Dove va una correzione — checklist

1. **Quale invariante è violata?** Se nessuna, prima va capito se il comportamento è voluto: lo storico è in
   `INCOERENZE.md`.
2. **Il loop non si ferma mai?** → una voce che nessuno raggiungerà. Guardare `getAmountOfFrameToFire()` e
   `getCacheCounter()`, poi le chiavi rispetto a `getCurrentFrame()` (I5).
3. **Il loop si ferma troppo presto, o non parte?** → `getCacheCounter()` è negativo (I8)? L'ingresso accende il loop
   (§3.1)? Il giro è rimasto a metà (I11)?
4. **Una funzione gira un frame prima o dopo il previsto?** → la tabella di §5.2.
5. **Un'animazione ha la velocità sbagliata?** → a tempo (time tween, sync timeline): §7. Per frame (spring, lerp):
   `delta`, §7.1. Provare sempre a 60 e a 120Hz: molti difetti si vedono a una sola frequenza.
6. **Nuova coda, o nuova condizione per restare acceso?** → va aggiunta alla condizione di `nextTickFn`, all'arresto, al
   limite (§9.3) e a `runFrame` di `frame-limit.test.js`.
7. **Nuovo punto che esegue funzioni dell'utente?** → deve togliere la funzione dalla coda anche se lancia, e stare dentro
   il `try/finally` di `runFrame` o `nextTickFn` (§4.4).
8. **Verifica**: con il clock finto (`fake-browser.js`). Alla fine di ogni test `pendingFrames()` e
   `getCacheCounter()` devono valere 0. Una frequenza per file, perché la misura degli fps vale per tutto il processo.

---

## 14. Osservazioni dalla lettura

Emerse scrivendo questo documento e **riprodotte eseguendo il codice** con il clock finto (2026-12-22). O1–O4,
O6–O9 e O12 sono corrette e restano come storico; O5, O10, O11 e O13 sono comportamenti voluti. Nessuna osservazione aperta.

### Difetti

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

### Comportamenti voluti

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
