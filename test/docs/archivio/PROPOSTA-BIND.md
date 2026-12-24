# Archivio — proposta: aggiornamento dei bind

Storico chiuso (2026-12-22 – 2026-12-24): proposta **applicata e confermata**, con i quattro passi, i test, la correzione
di `snippet.js` e i documenti (§8). Non si aggiorna. Descrive il cambiamento di `bindText`, `bindObject` e `bindEffect`.

Il documento è autosufficiente: contiene il ragionamento, l'architettura, il codice di riferimento completo e i test di
accettazione. Il codice in appendice è quello applicato; "oggi" indica il comportamento al commit `f75bf3bc8`. I
percorsi sono relativi a `src/js/mob/mob-js/`, salvo dove indicato.

Il comportamento della libreria dopo il cambiamento è descritto in `doc/ARCHITETTURA.md`, §6 e invariante I14: se i due
documenti non coincidono vale quello.

**Termini usati**

- **lista**: un `repeat` o un `invalidate`;
- **scope**: il componente che dichiara il bind. Il suo store contiene gli observer;
- **observer**: la funzione registrata con `watchById` su una prop dello scope;
- **nodo semplice**: un nodo del DOM che non è la radice di un componente.

## In breve

Oggi un bind si ridisegna ogni volta che cambia **una qualunque lista** del suo componente, e riscrive il DOM anche se il
risultato è identico. Con 4000 righe, aggiungerne una provoca 4005 riscritture. Chi stava scrivendo in un campo dentro un
bind perde focus e testo.

La proposta è in quattro passi, applicabili uno alla volta:

1. un solo meccanismo per i tre bind, che oggi lo ripetono in tre file;
2. riscrivere il contenuto solo se il risultato è cambiato;
3. rilevare le dipendenze a ogni disegno, non solo alla nascita;
4. osservare solo le liste che contengono il nodo, non tutte quelle del componente.

Il passo 4 richiede il 3: da solo farebbe smettere di aggiornarsi alcuni bind che oggi funzionano.

| Decisione                                                | Stato                         |
| -------------------------------------------------------- | ----------------------------- |
| A. `bindEffect` senza letture applicato sempre una volta | accettata il 22 dicembre 2026 |
| B. pulizia ritardata per i nodi tolti a mano             | accettata il 22 dicembre 2026 |
| C. tutti e quattro i passi                               | accettata il 22 dicembre 2026 |

## 1. Cosa succede oggi

Ogni bind osserva le proprie dipendenze **e** le prop di tutte le liste dello scope. Quelle prop in più servono a due
cose:

- **pulizia**: un nodo semplice non ha un ciclo di vita che scolleghi i suoi observer. Bisogna forzarlo: quando una lista
  toglie una riga, la stessa notifica raggiunge i bind della riga, che trovano il nodo staccato e si scollegano. Serve
  anche se il bind non legge mai la lista;
- **aggiornamento**: un bind con `observe` esplicito che legge `current` si aggiorna anche quando cambia la lista.

Da qui nascono quattro effetti indesiderati.

**Ridisegni inutili.** Se un componente ha due liste, cambiare la seconda ridisegna tutti i bind della prima.

**DOM riscritto a parità di risultato.** `bindText` e `bindObject` svuotano il nodo e reinseriscono l'HTML senza
confrontarlo con il precedente. I nodi interni sono sempre nuovi: si perdono focus, testo digitato, selezione e
animazioni in corso.

**Dipendenze mancanti nascoste.** `bindObject` rileva solo la prima prop letta in ogni `${}`, `bindEffect` solo quelle
lette alla prima esecuzione. Le altre funzionano se, per caso, una lista del componente osserva la stessa prop:

```js
bindObject`${() => `${proxi.label}-${proxi.rows.length}`}`;
```

| Quando cambia `rows`                       | Oggi            |
| ------------------------------------------ | --------------- |
| il componente ha un `repeat` su `rows`     | si aggiorna     |
| il componente non ha un `repeat` su `rows` | non si aggiorna |

**`bindEffect` senza letture.** Il primo disegno è dentro il ciclo sulle prop osservate. La prop della lista, forzata per
la pulizia, fa quindi partire anche il primo disegno. Se le funzioni non leggono nessun proxi e il componente non ha
liste, il ciclo è vuoto e l'effetto non viene mai applicato. Con tre prop, al contrario, parte tre volte.

## 2. I quattro passi

### Passo 1: un solo meccanismo

Attesa delle code, deduplica, `useNextLoop` → `useFrame`, controllo del nodo e pulizia sono scritti tre volte. Diventano
una funzione sola, `createBindWatcher`, usata dai tre moduli. Ogni modulo tiene solo la propria parte: come produrre il
risultato e come scriverlo sul nodo.

Le 858 righe dei tre file diventano 741, compresi i due file nuovi.

`bindProps` resta fuori: scrive nello stato di un figlio, usa la coda `tick` e ha già una pulizia esplicita.

### Passo 2: scrivere solo se è cambiato

Il bind ricorda l'ultima stringa prodotta e tocca il DOM solo se la nuova è diversa. Il confronto è tra stringhe, non con
il DOM. La regola del README resta valida: quando il contenuto cambia, si rimpiazza tutto il nodo.

### Passo 3: dipendenze a ogni disegno

I proxi registrano già ogni prop letta. Basta ascoltarli a ogni disegno e osservare le prop nuove.

- Vale per `bindObject` e `bindEffect` senza `observe`. `bindText` dichiara le prop come stringhe.
- Con `observe` esplicito non si rileva nulla: resta una scelta di chi scrive. In `bindObject` la scelta vale per il
  singolo `${}`.
- Le prop si aggiungono e non si tolgono. Un ramo non più letto può causare un ridisegno in più, mai uno in meno.
- Sparisce la rilevazione separata alla nascita: i disegni di un `bindObject` alla creazione passano da tre a due.

### Passo 4: solo le liste che contengono il nodo

La prop forzata per la pulizia **resta**: si restringe alle sole liste che possono togliere il nodo. Anche `observe`
esplicito con lettura di `current` continua ad aggiornarsi. È la risposta al `TODO` nel codice dei tre moduli: _enable
only for module inside repeater or invalidate?_

Il caso da proteggere è un bind su un nodo semplice che non legge la lista. Provato con un `bindEffect` su uno `<span>`
che legge solo `flag`, contando gli observer nello store del componente:

| Lista svuotata                               | Prima                            | Dopo                |
| -------------------------------------------- | -------------------------------- | ------------------- |
| `repeat` con `key`, senza `key`, con `clean` | `rows` 6, `flag` 5               | `rows` 1            |
| `invalidate`                                 | `show` 2, `flag` 1               | `show` 1            |
| `repeat` annidati, si svuota l'esterno       | `rows` 11, `inner` 15, `flag` 10 | `rows` 1            |
| `repeat` annidati, si svuota l'interno       | `rows` 11, `inner` 15, `flag` 10 | `rows` 1, `inner` 5 |
| `repeat` con `key`, effetto senza letture    | `rows` 6                         | `rows` 1            |

I numeri sono identici oggi e con la proposta; quelli che restano sono gli observer delle liste stesse. Cambia solo il
bind **fuori** dalla lista: oggi osserva anche `rows`, con la proposta no. Nessuna lista può toglierlo, quindi si scollega
alla distruzione del componente.

## 3. Architettura

### 3.1 Chi fa cosa

```text
 bindText          bindObject             bindEffect
 (stringhe)        (funzioni / observe)   (classi, stili, attributi)
     |                  |                      |
     +------+-----------+                      |
            v                                  |
    createContentBind                          |     confronta la stringa,
            |                                  |     riscrive solo se cambia     (passo 2)
            +----------------+-----------------+
                             v
                     createBindWatcher               quando disegnare, cosa
                      |      |      |                osservare, quando smettere  (passo 1)
          +-----------+      |      +-----------+
          v                  v                  v
        track        getEnclosingObserved   repeaterTick / invalidateTick
  prop lette a ogni   prop delle liste      attese prima di leggere
  disegno (passo 3)   che contengono        (come oggi)
                      il nodo (passo 4)
```

| File                                                 | Cosa cambia                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `modules/bind-watcher/index.js`                      | nuovo: `createBindWatcher`, `createContentBind`                          |
| `modules/module-containers/index.js`                 | nuovo: contenitore DOM → liste, `getEnclosingObserved`                   |
| `modules/bind-text/index.js`                         | perde `createBindTextWatcher`, chiama `createContentBind`                |
| `modules/bind-object/index.js`                       | come sopra; `getBindObjectKeys` restituisce solo gli `observe` espliciti |
| `modules/bind-effect/index.js`                       | perde `getAutoBind`; primo disegno separato dall'osservazione            |
| `set-parent-repeater.js`, `set-parent-invalidate.js` | registrano il contenitore                                                |
| `parse/steps/get-params-for-component.js`            | `render` di `bindObject` riceve `track`                                  |

Le mappe di passaggio, i custom element segnaposto e il momento in cui i bind nascono (fine del parse) non cambiano.

### 3.2 Quali liste osserva un bind

Il bind risale dal proprio nodo alla radice dello scope e raccoglie le prop delle liste che incontra:

```text
 componente (scope)                   osservate a forza da X
 +- div    <- repeat  'rows'          sì: togliendo la riga toglie X
 |   +- riga
 |       +- div  <- invalidate 'show' sì: ricostruendosi toglie X
 |       |   +- span X  (bindEffect che legge solo 'flag')
 |       +- div  <- repeat 'tags'     no: è accanto a X, non lo contiene
 +- div    <- repeat  'other'         no: non può toccare X

 X oggi:         flag + rows, show, tags, other
 X con proposta: flag + rows, show
```

Il contenitore di una lista è noto quando il suo segnaposto entra nel DOM (`setParentRepeater`, `setParentInvalidate`).
In quel momento si registra in una `WeakMap` contenitore → id delle liste. Alla nascita del bind i contenitori ci sono
già, perché i bind si inizializzano a fine parse.

La risalita parte dal nodo stesso: un `bindEffect` messo sul contenitore di una lista osserva anche quella. È un'aggiunta
innocua.

### 3.3 Vita di un bind

```text
 NASCITA (fine del parse)
   osserva: observe espliciti + liste che contengono il nodo
   disegna con track            -> osserva anche le prop lette
   bindText/bindObject: se il risultato è diverso dal primo render, lo stato è
   cambiato nel frattempo       -> avvia un aggiornamento

 NOTIFICA (cambia una prop osservata)
   attende repeaterTick, poi invalidateTick
   nodo staccato o raccolto dal GC?  -> scollega tutto, fine
   aggiornamento già in attesa?      -> esce (deduplica)
   useNextLoop -> useFrame
   nodo ancora collegato?            -> no: scollega tutto, fine
   disegna con track                 -> osserva le eventuali prop nuove
   bindText/bindObject: risultato uguale al precedente -> non tocca il DOM

 FINE
   la lista toglie il nodo           -> la sua notifica porta al ramo "staccato"
   il componente viene distrutto     -> state.destroy() elimina ogni observer
   il nodo è tolto a mano            -> si scollega alla prossima notifica
```

### 3.4 Regole da rispettare

1. Un bind osserva sempre le liste che contengono il suo nodo, **anche se non le legge**. È ciò che lo scollega.
2. Il primo disegno non dipende da quante prop sono osservate.
3. Le attese delle code vengono prima di qualunque lettura: una riga può sparire per lo stesso cambiamento.
4. `isConnected` si controlla due volte: dopo le attese e dentro `useFrame`.
5. Con `observe` esplicito le letture non si tracciano.
6. `track` avvolge solo codice sincrono: la rilevazione usa una variabile globale.
7. Un bind scollegato è finito: non disegna e non osserva più. Il primo disegno di `bindEffect` aspetta un frame, e una
   lista può togliere il nodo prima (scheda in background, frame lungo): senza questa regola il disegno in ritardo
   ricollegherebbe gli observer a un nodo già tolto.

## 4. Misure

Chrome headless, tempo di CPU, 4000 righe con un `bindObject` ciascuna salvo dove indicato. Gli intervalli raccolgono più
esecuzioni.

| Operazione                                          | Oggi       | Passi 1–2  | Passi 1–4      |
| --------------------------------------------------- | ---------- | ---------- | -------------- |
| Cambia un'altra lista: ridisegni dei bind           | 4016       | 4016       | **0**          |
| Cambia un'altra lista: tempo                        | 62–64 ms   | 21 ms      | **7–12 ms**    |
| Aggiunge una riga: scritture nel DOM                | 4005       | **1**      | **1**          |
| Aggiunge una riga, primi inserimenti: tempo         | 75–84 ms   | 69–70 ms   | 97–104 ms      |
| Aggiunge una riga, a regime: tempo                  | 64–66 ms   | 58–59 ms   | 57–63 ms       |
| Crea 2000 righe con bind e `invalidate`: tempo      | 267–283 ms | 299–309 ms | **103–123 ms** |
| Stesso caso: observer sulla prop degli `invalidate` | 4000       | 4000       | **2000**       |

Come leggerle:

- Il guadagno grande è quando cambia qualcosa che **non riguarda** il bind.
- Aggiungere una riga alla propria lista migliora poco: la prop osservata è la lista intera, quindi tutti i suoi bind
  ricalcolano comunque il risultato.
- **C'è un peggioramento**: con il passo 3 i primi inserimenti dopo la creazione costano circa 20 ms in più su 4000 bind.
  Si ripete a ogni prova e scompare a regime. Non è un costo della proposta: il tempo è nella ricerca lineare della riga
  per `key` dentro `current` (§10), lenta finché V8 non la ottimizza. La versione attuale ci arriva prima perché fa più
  letture. A freddo il primo inserimento costa 95 ms oggi e 77 con la proposta, e con l'ottimizzatore spento la proposta
  è più veloce in quasi tutti gli inserimenti.

Focus e testo digitato in un `<input>` dentro un bind:

| Operazione                     | Oggi  | Passi 1–4                                |
| ------------------------------ | ----- | ---------------------------------------- |
| Cambia un'altra lista          | persi | conservati                               |
| Aggiunge una riga, senza `key` | persi | conservati                               |
| Aggiunge una riga, con `key`   | persi | nodo e testo conservati, **focus perso** |

L'ultimo caso non dipende dai bind: `addWithKey` stacca e riattacca tutte le righe, e il browser toglie il focus a un nodo
staccato.

**Come rifarle.** Disegni: un contatore dentro la funzione del bind. Scritture: un contatore su
`Element.prototype.insertAdjacentHTML`. Observer: dimensione di `watcherByProp` nello store, come in
`test/browser/mob-js/bind-cleanup.test.js`. Tempo: differenza di `TaskDuration` (`Performance.getMetrics` del protocollo
di Chrome) tra prima del `setState` e due frame dopo lo svuotamento delle code; mediana di 5–11 ripetizioni.

## 5. Cosa cambia per chi usa la libreria

- **Aggiornamenti che oggi mancano arrivano.** Vale per la seconda lettura in un `${}` e per le letture condizionali.
- **`observe` esplicito diventa davvero esplicito.** Fuori da una lista, il bind non si ridisegna più quando cambia una
  lista qualsiasi del componente.
- **Un nodo modificato da codice esterno non viene più ripristinato per caso.** Oggi basta che cambi una lista. Dopo,
  serve che cambi il valore del bind.
- **Un nodo tolto a mano** (`element.remove()`, o `removeDOM`) lascia i suoi observer attivi finché non cambia una sua
  dipendenza o non viene distrutto il componente. Oggi succede già nei componenti senza liste.

Nell'app il confronto tra le due versioni non mostra differenze nei pannelli provati (ricerca, debug, accessibilità,
menu) né messaggi in console su 24 pagine. L'unica differenza trovata è la classe `open` degli snippet, che si
risolve con la correzione della decisione A.

## 6. Decisioni

**A. `bindEffect` senza letture applicato sempre una volta: accettata.** Si tratta di separare due cose oggi legate: il
primo disegno parte sempre, la prop forzata della lista resta per la pulizia.

Richiede una correzione nell'app. In `src/js/component/common/snippet/snippet.js` gli snippet fino a 15 righe nascono con
la classe `open`, ma il loro `bindEffect` vale `false` e oggi non parte mai. Applicandolo, la classe sparirebbe:

```js
// oggi
open: () => shouldUseExpand && proxi.isExpanded,
// corretto
open: () => !shouldUseExpand || proxi.isExpanded,
```

Provata sulla copia: classi e altezze degli snippet sono identiche a oggi nelle tre pagine controllate.

**B. Pulizia ritardata per i nodi tolti a mano: accettata.** Un nodo tolto senza passare da una lista dello scope può
scollegarsi più tardi. Vale anche per un bind passato in uno slot, se a toglierlo è una lista **del figlio**: oggi è già
così. L'alternativa era un registro dei bind con pulizia in ogni percorso di rimozione (§11.1 di `ARCHITETTURA.md`): più
codice e più punti da tenere allineati.

**C. Tutti e quattro i passi: accettata.** I passi 1 e 2 starebbero in piedi anche da soli.

## 7. Alternative scartate

- **Togliere le liste dall'osservazione e basta.** I bind delle righe rimosse resterebbero collegati fino alla
  distruzione del componente, e `observe` esplicito con `current` smetterebbe di aggiornarsi.
- **Passo 4 senza passo 3.** Provato: la suite passa, ma i due casi di dipendenza nascosta smettono di aggiornarsi. Nessun
  test li copre oggi.
- **Passo 4 senza la nuova `WeakMap`.** Si potrebbe controllare ogni lista dello scope con `contenitore.contains(nodo)`,
  usando le mappe esistenti. Con una lista per riga il costo sarebbe righe × righe. La risalita dal nodo costa quanto la
  profondità del DOM.
- **Confronto fine del DOM.** Contrario alla scelta di semplicità del README, e non necessario per questi problemi.

## 8. Lavoro da fare

Tutto fatto. L'ordine seguito, con la suite completa (`npm test`) dopo ogni punto:

1. Aggiungere i test di accettazione (appendice 5), segnati `todo`: oggi falliscono tutti e quattro.
2. Applicare i passi in ordine, partendo dal codice in appendice:

    | Passo | Parte del codice                                                                                             |
    | ----- | ------------------------------------------------------------------------------------------------------------ |
    | 1     | `createBindWatcher` e i tre moduli che lo usano, con le prop di tutte le liste (`get*ObservedByComponentid`) |
    | 2     | in `createContentBind`, il confronto con `lastRender`                                                        |
    | 3     | `track` e la rimozione di `getAutoBind`                                                                      |
    | 4     | `module-containers`, i due `set-parent-*`, `getEnclosingObserved` al posto di `get*ObservedByComponentid`    |

3. Altri test da scrivere: `bindEffect` senza letture su un nodo semplice in una lista (observer scollegati quando la riga
   viene tolta); `observe` esplicito in un `repeat` con lettura di `current`; `bindObject` con `${}` misti; bind in uno
   slot; nodo tolto a mano.
4. `ARCHITETTURA.md`: §2.1 (nuova `WeakMap`), §6, §9 (nuove primitive), I14. README: la frase sul "singolo file di
   codice" per modulo, perché i tre bind condividerebbero il meccanismo. Commento iniziale di `bind-cleanup.test.js`, che
   descrive l'osservazione di tutte le liste.
5. Pagine `bindObject` e `bindEffect` della documentazione pubblica: come vengono rilevate le dipendenze.
6. Correggere `snippet.js` insieme al passo 1, che introduce il primo disegno separato (decisione A).

I test esistenti da tenere d'occhio sono `bind-cleanup`, `bind-gc`, `bind`, `repeat-bind-missed-update` e
`invalidate-bind-missed-update`.

## 9. Cosa è stato verificato e cosa no

**Prova del 24 dicembre 2026**, sul codice in appendice: `tsc` ed ESLint senza errori; suite browser delle tre librerie 1281
su 1281 e Node 1243 su 1243, senza modificare test esistenti; stadi intermedi (passi 1 e 3, poi 2, poi 4) provati uno alla
volta; app identica a prima su 98 rotte, usando fino a 6 pulsanti per pagina, senza messaggi in console.

La prova ha corretto due punti del codice di riferimento: la regola 7 di §3.4, coperta da
`test/browser/mob-js/bind-watcher.test.js`, e `track` opzionale nel `render` di `bindObject`, che `tsc` rifiutava.

Verificato in precedenza, sulla prima versione del codice: `tsc` ed ESLint senza errori; suite MobJs 1116 su 1116 senza
modificare test esistenti; test di accettazione 0 su 4 oggi e 4 su 4 con la proposta; bind in uno slot dentro una riga e `bindObject`
misti uguali a oggi.

La modifica è stata anche ricostruita da zero usando solo questo documento, sul commit di partenza: `tsc` ed ESLint senza
errori, test dei bind e di accettazione 49 su 49.

Non verificato:

- Firefox e Safari: le misure sono solo su Chrome headless.
- Rilevazioni annidate: se durante un disegno ne partisse un'altra, la prima perderebbe le sue prop. La suite non mostra
  casi simili, ma non sono stati cercati apposta.
- Il passo 1 da solo, senza il 3.

## 10. Fuori da questa proposta

- **HTML non filtrato**: `bindText` e `bindObject` inseriscono i valori dello stato come HTML. Va trattato a parte.
- **Focus perso con `key`**: riguarda `addWithKey`.
- **Ricerca della riga per `key`**: `current.value` scorre la lista a ogni lettura. Una mappa per chiave porta
  l'inserimento a regime da circa 59 a 53 ms: guadagno piccolo.

## Appendici: codice di riferimento

È il risultato finale con tutti e quattro i passi. Se nel frattempo la libreria è cambiata, valgono le regole di §3.4 più
del codice.

### Appendice 1. `modules/bind-watcher/index.js` (nuovo)

```js
import { MobCore, MobDetectBindKey } from '../../../mob-core';
import { watchById } from '../../component/action/watch';
import { invalidateTick } from '../../queue/tick-invalidate';
import { repeaterTick } from '../../queue/tick-repeater';
import { getEnclosingObserved } from '../module-containers';

/**
 * Shared by bindText, bindObject and bindEffect: when to draw, what to observe, when to stop.
 *
 * @param {object} params
 * @param {string} params.id - Scope: the component that declares the bind.
 * @param {HTMLElement} params.element
 * @param {string[]} params.observe - Explicit dependencies.
 * @param {import('./type').BindDraw} params.draw
 * @returns {{ update: () => Promise<void>; firstDraw: () => void; track: import('./type').Track }}
 */
export const createBindWatcher = ({ id, element, observe, draw }) => {
    const ref = new WeakRef(element);
    let isRunning = false;

    /**
     * False after the unsubscribe: the bind is over, a draw still waiting for its frame must not observe again.
     */
    let isActive = true;

    /**
     * @type {Map<string, () => void>}
     */
    const watchers = new Map();

    /**
     * Undefined if the bind is over or the node is garbage collected.
     *
     * @returns {HTMLElement | undefined}
     */
    const getNode = () => (isActive ? ref.deref() : undefined);

    /**
     * As above, or if the node is detached.
     *
     * @returns {HTMLElement | undefined}
     */
    const getConnected = () => {
        const node = getNode();
        return node?.isConnected ? node : undefined;
    };

    const unsubscribe = () => {
        isActive = false;
        for (const unwatch of watchers.values()) unwatch();
        watchers.clear();
    };

    /**
     * Repeat and invalidate first: the node can be removed by the same change.
     */
    const update = async () => {
        await repeaterTick();
        await invalidateTick();

        if (!getConnected()) {
            unsubscribe();
            return;
        }

        /**
         * Wait for all props is settled.
         */
        if (isRunning) return;
        isRunning = true;

        MobCore.useNextLoop(() => {
            MobCore.useFrame(() => {
                isRunning = false;
                const node = getConnected();

                if (node) draw(node, track);
                else unsubscribe();
            });
        });
    };

    /**
     * For the binds that do not draw in the first render ( bindEffect ): once, even if nothing is observed.
     */
    const firstDraw = () => {
        MobCore.useFrame(() => {
            const node = getNode();
            if (node) draw(node, track);
        });
    };

    /**
     * @param {string[]} props
     * @returns {void}
     */
    const watch = (props) => {
        for (const prop of props) {
            if (watchers.has(prop)) continue;
            watchers.set(prop, watchById(id, prop, update));
        }
    };

    /**
     * Synchronous code only: the detection uses a global variable.
     *
     * @type {import('./type').Track}
     */
    const track = (fn) => {
        MobDetectBindKey.initializeCurrentDependencies();
        const result = fn();
        watch(MobDetectBindKey.getCurrentDependencies());
        return result;
    };

    /**
     * The props of the enclosing modules are always observed, even if the bind never reads them: a plain DOM node has no
     * life cycle, the notification that removes it is the only one that can unsubscribe it.
     */
    watch([...observe, ...getEnclosingObserved({ id, node: element })]);

    return { update, firstDraw, track };
};

/**
 * Bind that renders a string ( bindText, bindObject ): replace the content only if the output is changed.
 *
 * @param {object} params
 * @param {string} params.id
 * @param {HTMLElement} params.element
 * @param {string[]} params.observe
 * @param {(track: import('./type').Track) => string} params.render
 * @param {string} params.initialRender
 * @returns {void}
 */
export const createContentBind = ({
    id,
    element,
    observe,
    render,
    initialRender,
}) => {
    let lastRender = initialRender;

    const { update, track } = createBindWatcher({
        id,
        element,
        observe,
        draw: (node, trackReads) => {
            const content = render(trackReads);
            if (content === lastRender) return;

            lastRender = content;
            node.textContent = '';
            node.insertAdjacentHTML('afterbegin', content);
        },
    });

    /**
     * First tracked read. Different output: the state is changed between the first render and this initialization ( the
     * watchers did not exist yet, e.g. bind inside a repeater item rendered while the parse was running ): run the
     * missed update.
     */
    if (render(track) !== initialRender) update();
};
```

`modules/bind-watcher/type.d.ts`:

```ts
/**
 * Run the function and observe the props it reads.
 */
export type Track = <T>(fn: () => T) => T;

export type BindDraw = (element: HTMLElement, track: Track) => void;
```

### Appendice 2. `modules/module-containers/index.js` (nuovo)

```js
import { componentMap } from '../../component/component-map';
import { invalidateInstancesMap } from '../invalidate/invalidate-id-instances-map';
import { repeatInstancesMap } from '../repeater/repeat-id-instances-map';

/**
 * Container DOM node → ids of the repeat/invalidate that render inside it.
 *
 * @type {WeakMap<Node, Set<string>>}
 */
const moduleContainers = new WeakMap();

/**
 * Called by setParentRepeater / setParentInvalidate, when the container of the module is known.
 *
 * @param {object} params
 * @param {string} params.moduleId
 * @param {HTMLElement} params.container
 * @param {HTMLElement | undefined} params.previous - Container already saved in the instance, if any.
 * @returns {void}
 */
export const setModuleContainer = ({ moduleId, container, previous }) => {
    if (previous) moduleContainers.get(previous)?.delete(moduleId);

    const ids = moduleContainers.get(container) ?? new Set();
    ids.add(moduleId);
    moduleContainers.set(container, ids);
};

/**
 * @param {object} params
 * @param {string} params.id - Scope id.
 * @param {string} params.moduleId
 * @returns {string[]}
 */
const getObservedByModuleId = ({ id, moduleId }) => {
    const instance =
        repeatInstancesMap.get(moduleId) ??
        invalidateInstancesMap.get(moduleId);

    return instance?.scopeId === id ? [instance.observed].flat() : [];
};

/**
 * Props observed by the modules of the scope that contain the node.
 *
 * - Walk from the node up to the root of the scope.
 * - Only these modules can remove the node: their props keep the bind clean.
 *
 * @param {object} params
 * @param {string} params.id - Scope id.
 * @param {Node | null} params.node
 * @returns {string[]}
 */
export const getEnclosingObserved = ({ id, node }) => {
    if (!node) return [];

    const observed = [...(moduleContainers.get(node) ?? [])].flatMap(
        (moduleId) => getObservedByModuleId({ id, moduleId })
    );

    return node === componentMap.get(id)?.element
        ? observed
        : [...observed, ...getEnclosingObserved({ id, node: node.parentNode })];
};
```

In `set-parent-repeater.js`, subito dopo aver letto `parent` (`set-parent-invalidate.js` è uguale, con `invalidateId`):

```js
import { setModuleContainer } from '../../../module-containers';

setModuleContainer({
    moduleId: repeatId,
    container: parent,
    previous: item.element,
});
```

### Appendice 3. `bindText` e `bindObject`

In `switchBindTextMap`, al posto di `createBindTextWatcher`:

```js
createContentBind({
    id: item.id,
    element: parentElement,
    observe: item.props.map((prop) =>
        splitPropUntilSquare(prop.split('.', 1)[0])
    ),
    render: item.render,
    initialRender: item.initialRender,
});
```

In `switchBindObjectMap` è identico, con `observe: item.keys`. In `bind-object/index.js` cambiano queste due funzioni:

```js
/**
 * Explicit dependencies only: the reads of the other values are tracked on every draw.
 *
 * @param {import('./type').BindObjectValue[]} values
 * @returns {string[]}
 */
export const getBindObjectKeys = (values) =>
    values
        .map((item) => ('observe' in item ? item.observe : undefined))
        .filter((observe) => observe !== undefined)
        .map((observe) => MobDetectBindKey.extractkeyFromProp(observe));

/**
 * Return the rendered content.
 *
 * - `${() => proxi.label}`: the reads are tracked.
 * - `${{ value: () => proxi.label }}`: same as above.
 * - `${{ observe: 'label', value: () => proxi.label }}`: explicit, the reads are not tracked.
 *
 * @param {TemplateStringsArray} strings
 * @param {import('./type').BindObjectValue[]} values
 * @param {import('../bind-watcher/type').Track} [track]
 * @returns {string}
 */
export const renderBindObject = (strings, values, track = (fn) => fn()) =>
    strings.raw.reduce((accumulator, currentText, i) => {
        const item = values[i];
        if (!item) return accumulator + currentText;

        const read = 'value' in item ? item.value : item;
        const value = 'observe' in item ? read() : track(read);
        return accumulator + currentText + (value ?? '');
    }, '');
```

In `bind-object/type.d.ts` si aggiunge il tipo qui sotto e `BindObjectToInitialize.render` diventa
`(track?: Track) => string`:

```ts
export type BindObjectValue =
    (() => any) | { observe?: string | (() => any); value: () => any };
```

I due file importano `createContentBind` da `../bind-watcher`; `createBindTextWatcher` e `createBindObjectWatcher` si
cancellano, con i loro tipi e gli import rimasti inutilizzati.

In `get-params-for-component.js` il primo render non traccia nulla, quelli successivi ricevono `track`:

```js
const keys = getBindObjectKeys(values);

/**
 * @param {import('../../modules/bind-watcher/type').Track} [track]
 * @returns {string}
 */
const render = (track) => renderBindObject(strings, values, track);

const initialRender = render();
```

### Appendice 4. `bindEffect`

`setBindEffect` salva `observe: observe ? getExplicitBind(observe) : undefined` per ogni elemento; `getAutoBind` sparisce.
`applyClass`, `applyStyle` e `applyAttribute` ricevono `element` (il nodo) invece di `ref`: spariscono i `deref()`. In
`BindEffectMapValue`, `observe` diventa `string[] | undefined` e i tre `toggle*` non sono più opzionali.

```js
const watchBindEffect = ({ data, element }) => {
    const { parentId: id, items } = data;

    for (const item of items) {
        const { observe, toggleClass, toggleStyle, toggleAttribute } = item;

        /**
         * @param {HTMLElement} node
         * @returns {void}
         */
        const apply = (node) => {
            applyClass({ element: node, data: toggleClass });
            applyStyle({ element: node, data: toggleStyle });
            applyAttribute({ element: node, data: toggleAttribute });
        };

        /**
         * @type {import('../bind-watcher/type').BindDraw}
         */
        const draw = (node, track) => {
            if (observe) apply(node);
            else track(() => apply(node));
        };

        const { firstDraw } = createBindWatcher({
            id,
            element,
            observe: observe ?? [],
            draw,
        });

        firstDraw();
    }
};
```

### Appendice 5. Test di accettazione: `test/browser/mob-js/bind-update.test.js`

Si lancia con `node test/infra/browser-runner.js test/browser/mob-js/bind-update.test.js`. L'ultimo test copre la
decisione A.

```js
/**
 * Criteri di accettazione della proposta sui bind (PROPOSTA-BIND.md). Gira NEL BROWSER.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, eq, frames, ok, test } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';

/** @type {Record<string, any>} */
const api = {};
let draws = 0;

const state = () => ({
    rows: { __value: [{ id: 1 }, { id: 2 }], __type: Array },
    other: { __value: [{ id: 1 }], __type: Array },
    label: { __value: 'a', __type: String },
    flag: { __value: false, __type: Boolean },
});

/** Due liste: solo `rows` contiene il bind. */
const TwoLists = MobJs.createComponent({
    tag: 'two-lists',
    state: state(),
    component: (params) => {
        api.lists = params;
        const { bindObject, repeat } = params;

        return htmlObject({
            content: [
                {
                    content: repeat({
                        observe: 'rows',
                        key: 'id',
                        render: ({ current }) =>
                            htmlObject({
                                className: 'row',
                                content: bindObject`<input value="${() => {
                                    draws++;
                                    return current.value.id;
                                }}">`,
                            }),
                    }),
                },
                {
                    content: repeat({
                        observe: 'other',
                        key: 'id',
                        render: () => htmlObject({ className: 'other' }),
                    }),
                },
            ],
        });
    },
});

/** Nessuna lista: le dipendenze non hanno una rete di sicurezza. */
const NoLists = MobJs.createComponent({
    tag: 'no-lists',
    state: state(),
    component: (params) => {
        api.plain = params;
        const { bindEffect, bindObject, getProxi } = params;
        const proxi = getProxi();

        return htmlObject({
            content: [
                {
                    className: 'second',
                    content: bindObject`${() => `${proxi.label}-${proxi.rows.length}`}`,
                },
                {
                    className: 'conditional',
                    modules: bindEffect({
                        toggleClass: {
                            on: () => proxi.flag && proxi.rows.length > 2,
                        },
                    }),
                },
                {
                    className: 'static',
                    modules: bindEffect({ toggleClass: { on: () => true } }),
                },
            ],
        });
    },
});

const settle = async () => {
    await settleQueues();
    await frames(3);
};

/** @param {string} selector */
const find = (selector) =>
    /** @type {HTMLElement} */ (document.querySelector(selector));

await mountApp({
    components: [TwoLists, NoLists],
    layout: () =>
        htmlObject({
            content: [{ component: TwoLists }, { component: NoLists }],
        }),
});
await settle();

await test('cambia un’altra lista: nessun ridisegno, focus conservato', async () => {
    const input = find('.row input');
    input.focus();
    draws = 0;
    api.lists.setState('other', [{ id: 1 }, { id: 2 }]);
    await settle();

    eq(draws, 0);
    ok(document.activeElement === input, 'focus perso');
});

await test('cambia la propria lista, risultato uguale: stesso nodo', async () => {
    const input = find('.row input');
    api.lists.setState('rows', [{ id: 1 }, { id: 2 }, { id: 3 }]);
    await settle();

    ok(find('.row input') === input, 'nodo ricreato');
});

await test('dipendenze: seconda lettura e lettura condizionale', async () => {
    api.plain.setState('flag', true);
    await settle();
    api.plain.setState('rows', [{ id: 1 }, { id: 2 }, { id: 3 }]);
    await settle();

    eq(find('.second').textContent, 'a-3');
    ok(find('.conditional').classList.contains('on'));
});

await test('bindEffect senza letture: applicato', () => {
    ok(find('.static').classList.contains('on'));
});

done();
```
