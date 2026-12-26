# Incoerenze aperte

Comportamenti del codice che sembrano bug o incoerenze, trovati scrivendo i test o usando le librerie. Qui stanno solo
le voci **aperte**.

**Nessuna voce aperta**. Prossimo numero: **125**.

Le voci 1–124 sono chiuse: `archivio/INCOERENZE.md`. "INCOERENZA n" nel codice e nei test rimanda lì.

## MobMotion

Nessuna.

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
