# Incoerenze aperte

Comportamenti del codice che sembrano bug o incoerenze, trovati scrivendo i test o usando le librerie. Qui stanno solo
le voci **aperte**.

**Voci aperte: 108.** Prossimo numero: **110**.

Le voci 1–107 e 109 sono chiuse: `archivio/INCOERENZE.md`. "INCOERENZA n" nel codice e nei test rimanda lì.

## Voci aperte

### 108. `getRefs` conserva il vecchio ordine se un repeat riordina i nodi senza aggiungerne

- **Dove**: `src/js/mob/mob-js/modules/bind-refs/index.js`: i ref si ordinano in `addBindRefsToComponent`, cioè solo
  quando il parse trova ref nuovi con quel nome.
- **Cosa**: un repeat con key che riordina i suoi item non crea ref nuovi, quindi l'elenco salvato non cambia ordine.
- **Effetto**: con `setRef('item')` negli item, lista `1,2,3` → `3,1,2`: `getRefs().item` resta `1,2,3` e `getRef().item`
  non è il primo nodo nel documento. Si riallinea alla prima aggiunta di un item.
- **Test**: `test/browser/mob-js/refs-order.test.js` → "riordino senza ref nuovi: ordine di documento" (`todo`).
- **Correzione candidata**: ordinare alla lettura (`getBindRefsById`) invece che all'aggiunta. L'ordine è sempre giusto,
  ma ogni `getRef`/`getRefs` costa un ordinamento: con pochi ref non si nota, su liste lunghe lette spesso va misurato.

## Come si usa

1. Si scrive il test con il comportamento atteso, marcato `todo`: fallisce, ma non fa fallire la suite. Il messaggio
   inizia con `INCOERENZA <n> (test/docs/INCOERENZE.md):`. Per vedere i `todo` aperti:
   `npm test 2>&1 | grep '# INCOERENZA'` (Node e browser).
2. Si aggiunge qui la voce `<n>`: dove, cosa succede, effetto, test, correzione candidata.
3. Si decide con l'utente:
    - **bug** → si corregge la libreria e si toglie `todo` dal test, che deve passare;
    - **voluto** → il test fissa il comportamento attuale; si aggiorna la documentazione e, se riguarda un modulo con un
      `ARCHITETTURA.md`, la sua sezione "Comportamenti voluti".
4. Voce chiusa: si sposta in `archivio/INCOERENZE.md` con esito e data, e si aggiorna qui il prossimo numero. In
   `ARCHITETTURA.md` si scrive solo com'è il codice adesso, senza la storia.
