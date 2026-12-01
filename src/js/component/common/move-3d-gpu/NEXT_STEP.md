# Step 1
Abbiamo isolato vari trick applicati al bevel per migliorare il bevel basandosi sugli svg reali.
Lo scopo di questo isolamanto é avere uno script di bevel pulito e lineare senza forzature a cui applicare vari trick personalizzati.

Quello che potrebbe essere interessante fare ( in attesa del punto 6/prossimi passi dal documento ) e abilitare questi tricks tramite una props.
Cosi facendo potremmo decidere di applicare questi`trick` oppure la nuova libreria style `Clipper2` o entrambe.

Se questo passo a senso possiamo isolare i `tricks` in una folder dedicata e aggiungere la props che li abilita.
Oltre che piu pulito l'abilitazione/disabilitazine dei `tricks` permette anche un livello di debug migliore.
Teniamo conto che i `tricks` sono personalizzati sullo stile di disegno attualmente presenti, potrebbero cambiare in futuro.

# Step 2
Ripartire da BEVEL.md per l'implementazione della microlibreria stile `Clipper2`.
