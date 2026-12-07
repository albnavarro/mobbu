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

Risultato: `gpu/polygon/`, `gpu/prepare.js`, prop `prepare` (README di Move3DGPU §10). Verifica in Node (`PREPARE.md` §7): impronta
identica alla baseline con `prepare` spento e con `normalize: 'auto'`; con `close` / `open` ogni gruppo ha il bevel,
0 incroci tra i livelli, attacchi in calo (0 con `close`); render PNG headless coerenti.
Esempio (spento) in `src/js/pages/svg/rdp-gpu/data-bevel.js`.

# Step 3

- Controllo nel browser sulle pagine mob-01-gpu e rdp-gpu, provando `close` / `open` layer per layer in
  `rdp-gpu/data-bevel.js` (`prepareByLayer`).
- Costo della prima costruzione: ricerca delle coppie di segmenti e winding dell'unione ottimizzati (fatto, −40% circa
  a risultato identico, `PREPARE.md` §7, _Ottimizzazioni dell'unione_).

# Step 4 (fatto)

Regola unica degli angoli del bevel e revisione delle correzioni (`BEVEL.md` §3.9, §5).

Risultato: un angolo concavo vivo, o un arco con raggio di curvatura entro `bevel.cornerTolerance × radius` (default
0.25), è una cornice; un arco più ampio resta un arco e il bevel si stringe con gradualità. Tolti `FILLET_LENGTH` e
`FILLET_SIDE_RATIO`. Correzioni: `remeasure` e `cleanup` tolte, `flatSides` diventata un passo del flusso
(`gpu/bevel-flat-sides.js`), restava solo `cut` (poi Step 4b). Misura delle punte acute con il miter esatto (`getMiters`). Verifica in
Node su rdp e mob-01 (radius 6 e 20): nessun gruppo perde il bevel rispetto a prima (i 3 senza bevel di mob-01 con
radius 20 lo erano già), 0 vertici fuori dalla forma, 0 incroci tra i livelli;
moduli del bevel da 1684 a 1518 righe.

# Step 4b (fatto)

Due correzioni della misura per i raggi grandi (`BEVEL.md` §5): `facing` (spessore anche dal lato di fronte più vicino,
bevel frastagliato) e `smoothMeasure` (media gaussiana del raggio misurato, livelli ondulati). Le correzioni sono tre:
`cut`, `facing`, `smoothMeasure`, tutte accese di default.

Riordino senza cambi di geometria (impronta identica, `BEVEL.md` §8): registro delle correzioni in
`gpu/bevel-corrections/index.js` (default, risoluzione di `bevel.corrections`, chiave della cache, ordine delle
correzioni della misura) e contesto di misura condiviso (`MeasureContext` in `gpu/bevel-measure.js`). Il passo 2 del
flusso si chiama ovunque "transizione" (`transition`).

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

# Step 6 (fatto)

Densità della mesh configurabile: prop `detail` (segmenti sulla larghezza del `viewBox`, 60..2400, default 600) sul
componente e per nodo, helper `withDetail` per le varianti (README di Move3DGPU §3, _Densità della mesh_).

Risultato: i layer vengono letti e triangolati alla prima richiesta, una volta per ogni `detail` usato
(`parsedSvg.getLayer(id, detail)` in `gpu/svg-to-shapes.js`); le misure legate alla risoluzione (angoli del wireframe,
soglia del rumore, archi di `prepare`) sono per layer. Impronta identica con il default. Verifica in Node su rdp e
mob-01 con bevel: da 60 a 2400 nessun gruppo perde il bevel; `150` ⇒ ~30% dei triangoli. Nelle pagine rdp-gpu e
mob-01-gpu `detail` (e `detailByLayer`) è applicato con `withDetail` allo schema base (`data.js`), da cui derivano tutte
le varianti.

Controllo nel browser: da 600 a 400 nessuna differenza visibile, il default è confermato. Da fare: cercare il limite
più basso (prima dalla variante Wire, sulle curve strette: pance di `d`, `p`, `O`), incroci tra i livelli del bevel non
ancora misurati.

# Step 6b (fatto)

Colori legati al tema (dark mode): ogni `Move3DGPUColor` (`wireframe.color`, `skyColor`, `groundColor`) può essere una
funzione `({ theme }) => colore`, eseguita quando la configurazione viene letta (`resolveColor` in `flattenShape` e in
`setOptions` di `create-scene.js`). Helper `byTheme({ light, dark })` in `scene/schema.js` (README di Move3DGPU §7, _Colori e tema_).

- Prop `theme` (`'light' | 'dark'`, default `'light'`) su Move3DGPU: quando cambia ricostruisce la scena e ricalcola
  i colori dell'ambiente. Il componente non conosce gli store dell'app.
- Store `themeStore` (`src/js/stores/theme/`), valore iniziale da `<html data-theme>`, aggiornato da `setTheme`
  (`@componentLibs/utils/theme-color`).
- `Move3DGpuVariants` legato a `themeStore` (`bindStore`), passa `theme: boundedProxi.theme` nel `bindProps`. `shape`
  resta lo stesso array: una sola ricostruzione per cambio di tema.
- Pagine rdp-gpu e mob-01-gpu: wireframe `byTheme({ light: '#000000', dark: '#ffffff' })` in `data-wireframe.js` e
  `data-mixed.js`.

Verifica: in Node lo schema Wire di rdp dà `[0, 0, 0]` con `light` e `[1, 1, 1]` con `dark`; nel browser il cambio di
tema funziona. Possibile ottimizzazione, solo se lo switch scatta: con il solo tema cambiato aggiornare il buffer dei
materiali (`buildMaterialBuffer`) invece di rifare mesh e bevel.

# Step 7 (fatto, da provare nel browser)

Deformazione **bend** (`DEFORM.md`, README di Move3DGPU §11): prop `bend` dei nodi, ereditata dai discendenti (versione leggera,
scarto per nodo), nessuna prop del componente: per tutto il disegno va sul nodo di root (`withRootProps`). Taglio della
mesh dopo `buildMesh` (`gpu/deform/`), deformazione nel vertex shader (solidi, wireframe, ombre), gemello JS per
l'ordine del vetro e il volume delle ombre. Impronta identica senza bend.

Il **twist** è stato implementato (per solido, poi ereditato con `length`), provato nel browser e tolto: con questi
disegni risultava una forzatura, il bend invece si integra bene. Cosa si era imparato: `DEFORM.md` §10.

Verifica in Node: taglio senza crepe, formule e normali, shader contro gemello JS (2e-4 px), costi per step 3/5/10
(`DEFORM.md` §7). In rdp-gpu e mob-01-gpu il bend è applicato a tutte le varianti (`*_with_bend` in `data-deform.js`, label
invariate), sul nodo di root. Tolte le varianti _Color_, _Wire_, _Color/Wire_ e _Color/Bevel/Correction_, e la
variante dedicata _Color/Wire/Correction/Bend_ dopo la prova nel browser.

Bend **sferico** (`direction: 'both'`, `DEFORM.md` §11), aggiunto come opzione: formula del cilindro lungo la
direzione radiale, taglio a griglia x / y, nessun float in più per nodo. Verificato in Node (formule, normali, shader
contro gemello, taglio senza crepe, costo ~1.3–1.6× sul root). Provato nel browser: tenuto su mob-01, dove il disegno
è abbastanza alto da far vedere la curvatura verticale; rdp resta `horizontal`.

**Costo misurato** (mob-01 con la config della pagina: `both`, `angle: 30`, `range: 100`, `max: 120`; Node + Dawn/Metal
sul Mac di sviluppo, 1980×1100, 240 frame di orbit animato):

| Variante                   | Vertici      | Memoria GPU | Costruzione | CPU / frame | GPU / frame |
| -------------------------- | ------------ | ----------- | ----------- | ----------- | ----------- |
| Shadow, senza bend         | 102k         | 4 MB        | ~10 ms      | 0.01 ms     | 1.09 ms     |
| Shadow, bend `both`        | 324k (3.2×)  | 13 MB       | ~35 ms      | 0.20 ms     | 1.49 ms     |
| Bevel + wire, senza bend   | 407k         | 16 MB       | ~80 ms      | 0.01 ms     | 0.95 ms     |
| Bevel + wire, `horizontal` | 551k (1.35×) | 22 MB       | ~115 ms     | 0.01 ms     | 1.27 ms     |
| Bevel + wire, `both`       | 748k (1.84×) | 30 MB       | ~150 ms     | 0.01 ms     | 1.45 ms     |

Rimisurato dopo il check del modulo (schema di oggi: `U0_block` figlio di `U1_block` e piegato con il resto, prima era
escluso con `bend: false`; taglio riscritto, `DEFORM.md` §9 _Costo del taglio_). Costruzione: mediana a caldo.

- L'animazione dell'angolo è gratis: 8 float per nodo riscritti a ogni frame (~1 µs), nessuna ricostruzione, nessun
  frame in più (si disegna solo quando l'orbit si muove).
- GPU: +35–50% per frame, in proporzione ai vertici (anche il passaggio delle ombre); ~1.3–1.5 ms contro gli 8.3 ms di
  un frame a 120 Hz.
- CPU: cresce solo con le ombre (+0.2 ms): i nodi piegati sono campionati su 9×9 punti per il volume della luce.
- Costruzione: +25–70 ms una volta (caricamento, cambio variante). Memoria: il taglio scrive in buffer tipizzati con
  un margine, rilasciato alla fine.
- Leve se servisse alleggerire: `max` più basso (la mesh è tagliata per `max`); `step: 4`–`5` (~−20% vertici, ma con
  la sfera lo scarto dall'arco sale da ~0.7 a ~1.8 px a step 5).
- **Variante Shadow**: è la più cara in proporzione (3.2× i vertici): senza bevel i cap sono triangoli lunghi e la griglia
  li moltiplica. Il bend è comunque su tutte le varianti; se pesasse, si toglie da lì (`index.js`).

Da fare:

- Prove nel browser sul bend: valori, `direction`, `origin`, bend su singoli layer; decidere se rifinirlo o lasciarlo
  così.
- Decidere se la versione leggera dell'ereditarietà basta: con le rotazioni dello schema i pezzi finiscono fino a
  ~100 px (60°) / ~200 px (120°) da dove li metterebbe la versione completa, senza strappi (`DEFORM.md` §7). Se si
  vuole la completa: una matrice per nodo al posto dello scarto (`DEFORM.md` §6, fase eventuale).

# Step 8 (fatto, da provare nel browser)

**Taper** (`TAPER.md`, README di Move3DGPU §12): prop `taper` dei layer (fallback alla prop del componente, helper `withTaper`). La
sezione scala lungo la profondità, la faccia frontale resta ferma, ogni forma scala attorno al centro del proprio box.
Due modi a esclusione: `taper` (retro a `scale`, `curve` lineare o a S con flesso in `center`) e `bulge` (fronte e
retro a 1, `scale` in `center` lungo un arco: botte o clessidra). Statico, sulla CPU alla costruzione, prima del bend:
nessuna modifica allo shader.

Verifica in Node: impronta identica senza taper (20 configurazioni, bend compreso), profili e normali esatti, taglio
senza crepe, render coerenti (`TAPER.md` §5). Costo: `linear` nessun vertice in più; le curve moltiplicano le pareti
per `segments` (default 8): ×8 senza bevel, ×2.8 con bevel. Variante di prova: solo rdp-gpu, _Wire/Bevel/Taper_
(`data-taper.js`), taper solo su `letter_d`, `letter_r` e `letter_p` (gli unici layer con un'estrusione profonda).

Prima prova nel browser (rdp, `letter_d` / `letter_r` / `letter_p`): il `taper` con `scale` sotto 1 allunga i solidi
in modo ottico (prospettiva forzata, z identiche: `TAPER.md` §6), il `bulge` è risultato il più coerente.

Da fare:

- Prove nel browser: valori di `scale` e `center`, `segments` necessari per una parete liscia sui layer profondi,
  bulge su tutto il disegno o su layer scelti.
- Se il costo delle curve senza bevel pesasse: fasce adattive alla profondità del layer (meno fasce sui layer sottili).
- Possibile ottimizzazione (non fatta, per tenere il taper isolato): **pareti generate già a fasce**. Oggi `buildMesh`
  fa la parete come un quad e il taper la taglia per triangolo: ogni quad diventa `4·segments − 2` triangoli invece di
  `2·segments` (a `segments: 8` le pareti fanno ×15 invece di ×8; misurato su una scena sintetica senza bevel, 108k →
  1,62M vertici di parete). Solo per le curve, `linear` non cambia; con il bevel il guadagno è minore (non misurato
  sulle scene reali).
    - Come: un parametro generico per item in `buildMesh`, es. `wallCuts: number[]` (profondità normalizzate, vuoto di
      default, stesso concetto di `wireframe.rings`): `pushBand` una volta per fascia. I tagli restano calcolati in
      `taper.js` (`getTaperCuts`), `extrude.js` non conosce il taper. Vuoto ⇒ impronta identica a oggi.
    - Il taglio di `sliceMesh` resta per le fasce del bevel: due meccanismi invece di uno.
    - Punto delicato: i vertici delle fasce e i piani del taglio devono coincidere al bit (float32, stessa
      espressione `zOffset − t × depth`), altrimenti il taglio lascia schegge sui bordi delle fasce.
    - Da fare solo se il costo delle curve pesa nelle scene reali (molti layer con `bulge`, `segments` alti).

# Step 9 (fatto)

**Linee di sagoma** (`wireframe.silhouette`).

Emerso dalle prove del taper in wireframe: con un `bulge` a clessidra, ruotando, un lato del solido restava senza
linea. La sagoma di una parete curva si sposta con la vista e nessuno spigolo della mesh la segue. Soluzione sullo
schermo, nel passaggio delle intersezioni (`SILHOUETTE.md`): una linea dove una superficie ripida finisce su qualcosa
di più lontano. Vale per taper, bend e contorni curvi.

Verifica in Node (Dawn): spento, 8 render (rdp e mob, Wire/Bevel/Correction con e senza bend, due pose) identici byte
per byte a prima; acceso, linee nuove sulle pareti curve, nessuna linea sulle superfici lisce. Variante di prova:
_Wire/Bevel/Taper_ di rdp-gpu, con `silhouette` su tutti i layer.

Prova nel browser (rdp, _Wire/Bevel/Taper_, bulge a clessidra in orbita): tutte le linee presenti, senza sbavature.
Soglie confermate così come sono (`MIN_SILHOUETTE_SLOPE` 1.5, `MIN_SILHOUETTE_GAP` 2 px).
