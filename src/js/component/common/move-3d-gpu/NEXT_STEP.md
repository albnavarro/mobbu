# Step 1 (fatto)
Capire quali funzionalità applicare alla mini-libreria stile `Clipper2` in base alle esigenze emerse, stendere un piano
su come svilupparla ed esporre cosa succederà a livello puramente visuale.

Risultato: `PREPARE.md`. Decisioni prese:
- **preparazione indipendente dal bevel**: prop propria `prepare: { normalize, close, open }`, valida anche sui layer
  senza bevel; `close` e `open` sono in px con il disegno a `maxWidth`;
- **generale**: la normalizzazione (path che si autointersecano, sottopath sovrapposti) serve a qualunque SVG, anche se
  oggi mob-01 e rdp non ne hanno; si verifica anche con un SVG di test sintetico;
- **completamente opzionale**: `normalize`, `close` e `open` spente di default; senza `prepare` la geometria è identica
  a oggi;
- **arco ovunque**: gli archi della chiusura non diventano mai attacchi, il bevel li segue come un ventaglio;
- **chiusura e apertura** si scelgono layer per layer.

Decisione aperta: spostare `bevel.corrections.cleanup` in `prepare` (`PREPARE.md` §3).

# Step 2 (fatto)
Implementare la micro-libreria (`gpu/polygon/`) e la preparazione dei path, ripartendo da `PREPARE.md` §5.

Risultato: `gpu/polygon/`, `gpu/prepare.js`, prop `prepare` (README §10). Verifica in Node (`PREPARE.md` §7): impronta
identica alla baseline con `prepare` spento e con `normalize: 'auto'`; con `close` / `open` ogni gruppo ha il bevel,
0 incroci tra i livelli, attacchi in calo (0 con `close`); render PNG headless coerenti.
Esempio (spento) in `src/js/pages/svg/rdp-gpu/data-bevel.js`.

# Step 3
- Controllo nel browser sulle pagine mob-01-gpu e rdp-gpu, provando `close` / `open` layer per layer in
  `rdp-gpu/data-bevel.js` (`prepareByLayer`).
- Decidere se spostare `bevel.corrections.cleanup` in `prepare` (`PREPARE.md` §3).
- Se il costo della prima costruzione pesa: ottimizzare la ricerca delle coppie di segmenti e il winding dell'unione
  (`PREPARE.md` §7, _Tempi_).
