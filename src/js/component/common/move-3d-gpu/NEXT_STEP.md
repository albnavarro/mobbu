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

`bevel.corrections.cleanup` tolta (`BEVEL.md` §5).

# Step 2 (fatto)
Implementare la micro-libreria (`gpu/polygon/`) e la preparazione dei path, ripartendo da `PREPARE.md` §5.

Risultato: `gpu/polygon/`, `gpu/prepare.js`, prop `prepare` (README §10). Verifica in Node (`PREPARE.md` §7): impronta
identica alla baseline con `prepare` spento e con `normalize: 'auto'`; con `close` / `open` ogni gruppo ha il bevel,
0 incroci tra i livelli, attacchi in calo (0 con `close`); render PNG headless coerenti.
Esempio (spento) in `src/js/pages/svg/rdp-gpu/data-bevel.js`.

# Step 3
- Controllo nel browser sulle pagine mob-01-gpu e rdp-gpu, provando `close` / `open` layer per layer in
  `rdp-gpu/data-bevel.js` (`prepareByLayer`).
- Se il costo della prima costruzione pesa: ottimizzare la ricerca delle coppie di segmenti e il winding dell'unione
  (`PREPARE.md` §7, _Tempi_).

# Step 4 (fatto)
Regola unica degli angoli del bevel e revisione delle correzioni (`BEVEL.md` §3.9, §5).

Risultato: un angolo concavo vivo, o un arco con raggio di curvatura entro `bevel.cornerTolerance × radius` (default
0.25), è una cornice; un arco più ampio resta un arco e il bevel si stringe con gradualità. Tolti `FILLET_LENGTH` e
`FILLET_SIDE_RATIO`. Correzioni: `remeasure` e `cleanup` tolte, `flatSides` diventata un passo del flusso
(`gpu/bevel-flat-sides.js`), resta solo `cut`. Misura delle punte acute con il miter esatto (`getMiters`). Verifica in
Node su rdp e mob-01 (radius 6 e 20): nessun gruppo perde il bevel rispetto a prima (i 3 senza bevel di mob-01 con
radius 20 lo erano già), 0 vertici fuori dalla forma, 0 incroci tra i livelli;
moduli del bevel da 1684 a 1518 righe.

# Step 5 (da valutare)
Possibili semplificazioni ulteriori del bevel, nessuna urgente. Prima: controllo nel browser dello Step 4 (estremità
delle strisce nella pagina rdp, `O_block` e `M2_block` in mob-01) e commit.

- **`shrinkJunction` in `bevel-validate.js`**: riduce prima il lato stretto di un attacco, poi quello largo, poi lo
  scioglie. Con la regola unica forse basta meno: misurarlo come le correzioni (spento / semplificato, incroci tra i
  livelli, vertici fuori, gruppi senza bevel, spostamento del cap).
- **`cut` come passo fisso del flusso** (come il tratto piatto): spenta peggiora sempre (cap spostato fino a ~1 ×
  radius, 1–4% di bevel in meno, 12 incroci in `letter_r_fill` con radius 20). Come opzione serve ormai solo al debug.
- **Da tenere presente**: `gpu/bevel-junctions.js` è il file più delicato. La regola è una sola ma poggia su due paletti
  tecnici: `ARC_GROUP_FACTOR` (serve solo a misurare bene la curvatura) e `MAX_ARC_TURN = 120°` (vera eccezione alla
  regola, nata dal fondo delle fessure strette).
- **Complessità che resta**: offset con raggio variabile per vertice, validazione a dimezzamenti (locale poi globale),
  taglio della punta e tratto piatto. È euristica perché manca uno straight skeleton (scartato, `BEVEL.md` §2); le
  costanti tarate a mano restano (`THICKNESS_FRACTION`, `SLOPE`, `MITER_LIMIT`, `CORNER_FRACTION`, `FLAT_SIDE_LENGTH`).
