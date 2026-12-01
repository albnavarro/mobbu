# Bevel: scelte di progetto

Note per chi rimette mano al bevel. Il **come si usa** è nel `README.md` (§9); qui c'è il **perché**: le scelte, gli
approcci scartati, i limiti noti e come verificare una modifica. Il codice dice cosa fa, non cosa è già stato provato
e perché non funzionava.

Stato: il risultato è buono su mob-01 e rdp, non perfetto al 100%. I casi aperti sono elencati in fondo.

**Mappa del codice.** `gpu/bevel.js` contiene solo il flusso (`computeGroupBevel`: misura → transizione → validazione)
e i tipi. Ogni passo ha il suo modulo (`bevel-measure.js`, `bevel-slope.js`, `bevel-validate.js`); le **correzioni**,
cioè le modifiche nate da un caso preciso, sono moduli a parte chiamati con una riga dal flusso e marcati `// Correction:`
in `gpu/bevel-corrections/` (`remeasure.js`, `cut.js`, `flat-sides.js`, `cleanup.js`), ognuno acceso o spento da una chiave di
`bevel.corrections` (default: accese, tranne `cleanup`). In testa a ogni correzione: problema,
caso guida, rimedio, come toglierlo. La tabella completa dei file è nel `README.md` (§9). Il refactor in moduli è stato
verificato con l'impronta della geometria (§8): identica.

---

## 1. L'obiettivo (dalla richiesta originale)

Un bevel **coerente con il modulo**, non un bevel qualsiasi. Un primo tentativo (mai committato) aveva troppi
poligoni, artefatti con il materiale ed estremità non raccordate. Da lì le scelte di base:

- **Profilo a facce piane**: quarto di cerchio diviso in `segments` facce uguali (1 = 45°, 3 = 15°/45°/75°). Facce
  nette di default (`shading: 'flat'`), `smooth` per chi vuole il raccordo morbido in luce.
- **`radius` proporzionale al disegno**: px con il disegno a `maxWidth`, quindi una misura fissa in unità svg
  (`radius / bevelScale`, `bevelScale = maxWidth / viewBox.width`). Prima era in px a schermo, come `extrude`: il raggio
  in unità svg cambiava col resize e con lui le scelte dell'algoritmo (vedi §5, dipendenza dalla scala). Ora il
  contorno ridotto è lo stesso a ogni dimensione ed è in cache (`bevel-mesh.js`, per forma e raggio). Profondità e normali
  restano in px (la profondità è il raggio a schermo, limitata da `extrude`): la mesh si ricostruisce ancora al resize
  oltre lo 0.5%, ma senza ricalcolare il bevel.
- **Spento di default**, attivabile globalmente o per layer (il `bevel` di un nodo **sostituisce** quello globale, non
  si unisce: per le varianti usare `withBevel`, che unisce `byLayer` al bevel condiviso).

## 2. Scelte decise con l'utente

Ognuna è nata da un problema visto sui layer reali. Prima di cambiarle, rileggere il motivo.

| Scelta                                                                                                                                 | Motivo                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Il raggio è un **massimo**, ridotto localmente dove la forma è sottile                                                                 | Un raggio fisso non entra nelle parti sottili; spegnere il bevel su tutta la forma era peggio.                                                                                                                                |
| **Profondità costante** su tutto il layer (`min(radius, extrude/2)`); nelle parti sottili il bevel si **stringe e diventa più ripido** | Ridurre anche la profondità (45° sempre) faceva "collassare" il bevel nelle parti sottili: lo spigolo bevel/parete scendeva e risaliva. Con la profondità costante quella linea resta alla stessa quota su tutto il contorno. |
| Se `radius` supera la profondità disponibile il profilo **si appiattisce** (si allarga sulla faccia, non scende di più)                | Con `extrude: 20` (la maggior parte dei layer di mob-01) un raggio oltre 10 px non cambiava nulla: l'utente si aspettava che crescesse.                                                                                       |
| **Angoli a raggio pieno**: il contorno ridotto è un vero offset, i lati si incontrano sulla bisettrice (come una cornice)              | La prima versione riduceva il raggio sugli angoli (vincolo sui lati corti): il bevel si chiudeva a punta, con un "triangolo vuoto" sull'angolo.                                                                               |
| **Attacchi con giunzione secca**: dove una parte sottile si stacca dal corpo, i due lati sono bevel indipendenti                       | Idea dell'utente: "due bevel idealmente separati". Il corpo tiene il raggio fino all'angolo, la parte sottile ha il suo, nessuna rampa che trascina il corpo.                                                                 |
| Nessuna soluzione "stile CAD" (straight skeleton completo, parti sottili mangiate in un dorso)                                         | Richiede di gestire il contorno che si spezza (split event): lavoro lungo e rischioso. Scartata due volte.                                                                                                                    |
| `FILLET_SIDE_RATIO` **non** è una prop                                                                                                 | È un dettaglio dell'algoritmo, difficile da spiegare a chi disegna. I casi limite si risolvono meglio nell'SVG o con un `radius` più piccolo per layer. Se un giorno serve, diventa una prop per layer in pochi minuti.       |

## 3. Approcci provati e scartati

Utili per non ripercorrerli.

1. **Numero di vertici fisso, ogni vertice spostato lungo la sua bisettrice di un `d` vincolato dai lati adiacenti.**
   Gli SVG hanno quasi sempre segmenti corti vicino agli angoli (curve suddivise, arrotondamenti): il vincolo portava
   `d` quasi a zero sull'angolo → bevel a punta. Sostituito dall'offset con collasso dei lati (`bevel-offset.js`).
2. **Offset con un solo spostamento per lato (lato parallelo a sé stesso).** Su una curva morbida due segmenti quasi
   allineati spostati di quantità leggermente diverse diventano rette quasi parallele che si incrociano lontanissimo:
   57 vertici di `B2_block` collassavano in un punto 22 unità fuori dalla forma (un triangolo enorme). Ora ogni lato si
   sposta con il raggio dei suoi **due estremi** (copia inclinata): due segmenti consecutivi si incontrano sempre vicino
   al vertice.
3. **Raccordo interpolato linearmente** (raggio che passa dal corpo alla parte sottile lungo il raccordo): il bordo del
   bevel saliva in diagonale lungo il braccio. Ora un raccordo-attacco viene **assorbito** e si comporta come un angolo
   netto.
4. **Ogni tratto concavo corto con ≥ 30° di svolta trattato come attacco.** Trasformava in angolo vivo anche le curve
   del disegno (`letter_r_fill`, curva rientrante in alto a destra). Ora un raccordo è un attacco solo se i suoi due
   lati hanno spessori diversi (`FILLET_SIDE_RATIO`).
5. **Limite di 150° sugli angoli d'attacco.** Escludeva le strisce che si staccano quasi parallele al bordo (svolta
   160–178°), che collassavano ancora. Ora fino a 179°.
6. **Riparazione che annullava un attacco quando il suo lato stretto diventava trascurabile.** Il raggio minuscolo
   tornava a propagarsi sul corpo. Ora: prima si riduce il lato stretto, poi quello largo, e si annulla solo se sono
   trascurabili entrambi. Servono più tentativi locali (`LOCAL_FIX_ITERATIONS = 20`; con 6 alcune forme perdevano il
   bevel).
7. **Punta di un attacco troppo lontana ⇒ scalare entrambi i lati** (`getCornerScale`, sostituito). Riduceva il bevel
   dei due lati per accorciare la punta: in fondo a una tacca stretta i lati restavano quasi senza bevel, e il primo
   segmento del lato (ridotto) contro il vertice dopo (pieno) diventava una copia inclinata. Ora la punta si **taglia**
   (§5) e i lati tengono il loro raggio.
8. **Propagare il raggio di un attacco lungo il suo lato** (con `SLOPE`). Toglieva le pieghe solo in parte (188 → 156
   incroci tra livelli) e, insieme alla riduzione della punta, stringeva le pareti delle tacche. Sostituito dal tratto
   piatto (§5).

## 4. Perché certe costanti hanno quel valore

In testa al modulo del passo o della correzione che le usa (`bevel-measure.js`, `bevel-slope.js`, `bevel-corrections/cut.js`,
`bevel-corrections/flat-sides.js`, `bevel-validate.js`, `bevel-junctions.js`). Valori tarati su mob-01 e rdp:

- `THICKNESS_FRACTION = 0.4`: due bevel affacciati lasciano il 20% di faccia piana in mezzo.
- `SLOPE = 0.5`: la transizione graduale. Più ripida aiuta poco: su `B2_block` la riduzione veniva per il 90% dallo
  spessore reale, non dalla transizione.
- `SIDE_SAMPLES = [0.1, 0.5]`: lo spessore di un lato d'attacco si misura da punti **lungo il lato**, non dal vertice.
  Dal vertice il raggio scivolava oltre l'estremità del lato opposto (due parallelogrammi sfalsati, il ponte di
  `B2_block`) e trovava uno spessore enorme.
- `CORNER_FRACTION = 0.5`: profondità massima del punto d'angolo di un attacco netto, rispetto alla distanza dal lato
  opposto: oltre si taglia. Con 0.4 il corpo veniva ridotto nei tagli stretti, con 0.9 il punto d'angolo incrociava il
  bevel del lato opposto (valori tarati quando la punta veniva scalata, confermati con il taglio).
- `MITER_LIMIT = 1.5` (× il raggio più grande dei due lati): oltre questa distanza la punta si taglia. Sopra √2: un
  angolo retto con lati uguali tiene la sua punta (anche la T di §8).
- `FLAT_SIDE_LENGTH = 1` (× raggio): tratto a raggio costante su ogni lato di un attacco.
- `FILLET_LENGTH = 2` (× raggio): un raccordo più corto di così è un attacco, più lungo è una forma.
- `FILLET_SIDE_RATIO = 0.75`: sotto questo rapporto tra i lati un raccordo è un attacco, sopra resta una curva.
- `MIN_EDGE_FRACTION = 1e-3` (in `extrude.js`, × `segmentLength`): Inkscape chiude spesso un path con l'ultimo punto
  a ~1e-5 dal primo. Quel micro-segmento ha una direzione casuale: normale sbagliata, spigolo spurio nel wireframe,
  offset rotto (tre forme di mob-01 perdevano il bevel). Vale anche senza bevel.

## 5. Validazione: cosa controlla e perché

Il contorno ridotto (a raggio pieno) viene rifiutato se:

- **incrocia sé stesso**, escluse le coppie di segmenti che si incrociavano già nell'SVG (un path che si
  autointerseca non è colpa del bevel);
- **attraversa il contorno originale** (esce dalla forma): rete di sicurezza aggiunta dopo il caso del triangolo di
  `B2_block`.

Se non è valido si riduce **solo dove si rompe** (vedi §3.6 per gli attacchi), poi tutto il gruppo, poi niente bevel.
Gli attacchi **non propagano** il proprio raggio ai vertici vicini: un attacco ridotto dalla validazione non trascina
giù il corpo.

**Attacco sciolto ⇒ si rimisura da capo senza di lui** (correzione `bevel-corrections/remeasure.js`, `corrections.remeasure`). Prima la validazione continuava sui raggi
già dimezzati: un attacco che alla fine veniva sciolto lasciava i dimezzamenti fatti mentre esisteva, sui suoi lati e
sul contorno di fronte alla sua punta (anche quello "colpevole" dell'incrocio). Risultato: bevel a gradini su un
contorno che senza l'attacco era valido. Caso guida: `letter_p_fill` (rdp) con `radius: 20` a viewport ~1400px, la
curva stretta della pancia della P presa come raccordo-attacco, punta dentro il ponte verso il bordo esterno. Se
nessun attacco viene sciolto il risultato è identico a prima (nessun costo in più).

**Dipendenza dalla scala (risolta).** Con `radius` in px a schermo le soglie dell'algoritmo (`FILLET_LENGTH`, portata
dei raggi, `cellSize`, multipli del raggio in unità svg) cambiavano col resize: un raccordo diventava attacco (o smetteva
di esserlo) di colpo, il salto visibile intorno a una certa larghezza (rdp, viewport ~2340–2440px). Ora il raggio è
proporzionale al disegno (§1): il raggio in unità svg non cambia, niente salti.

**Facce ripiegate: tratto piatto e taglio della punta** (caso guida: il centro di `letter_r_fill`). Ogni segmento si
sposta con il raggio dei suoi due estremi: se sono diversi la copia è inclinata, e l'inclinazione cresce con la frazione
del profilo. Lungo una curva non conta (le copie vicine si incontrano accanto al vertice), ma la punta di un attacco
prolunga i lati molto oltre i loro segmenti: le copie dei livelli si aprono a ventaglio e si incrociano, le facce del
bevel si ripiegano. Due rimedi:

- **Tratto piatto** (correzione `bevel-corrections/flat-sides.js`, `corrections.flatSides`, nel passo di transizione e dopo ogni riduzione): su ogni lato di un attacco, per `FLAT_SIDE_LENGTH` ×
  raggio, il raggio è costante (il minimo del tratto, lato dell'attacco compreso; se il tratto arriva a un altro
  attacco anche il suo lato). Copie parallele: i livelli scalano dalla punta e restano annidati.
- **Taglio della punta** (correzione `bevel-corrections/cut.js`, `corrections.cut`: `measureCuts`, `cutRing`): se la punta di un attacco netto va oltre `MITER_LIMIT` × il
  raggio più grande o oltre `CORNER_FRACTION` della distanza dal lato opposto, il vertice viene sdoppiato e il
  segmento di lunghezza zero tra le due copie (normale contraria alla direzione della punta, raggio = il limite) taglia
  la punta. È l'offset esistente a fare il resto: se la punta è più corta del taglio il segmento viene consumato e torna
  l'angolo vivo. La mesh usa il contorno sdoppiato (`GroupBevel.rings`, `getBevelWallRing` in `bevel-mesh.js`): la faccia
  del taglio è una banda del bevel come le altre, gli spigoli verticali del wireframe vengono dal contorno originale
  (su entrambe le copie).

Solo gli attacchi netti vengono tagliati: un raccordo assorbito ha la punta nell'intersezione dei suoi lati, non su un
vertice.

**Pulizia opzionale del contorno** (`bevel.corrections.cleanup`, correzione `bevel-corrections/cleanup.js`). Prima del bevel unisce i micro-segmenti
(più corti di `MAX_LENGTH_FRACTION = 0.2` × raggio **e** di `MAX_NEIGHBOUR_FRACTION = 0.25` × entrambi i vicini: i passi
di una curva hanno vicini simili e non vengono toccati) nell'angolo che tagliano (intersezione dei due lati vicini, o il
punto medio se quasi paralleli). È il punto 1 della preparazione dei path proposta dall'utente. Misurato su rdp e mob-01:
8–31 segmenti uniti, spostamento massimo 0.035 unità svg con raggio 6 e 0.33 con raggio 20; dopo il tratto piatto e il
taglio l'effetto sulle metriche è piccolo (qualche attacco in meno, incroci già a 0). Spenta di default. Il punto 2
(arrotondare gli angoli concavi) è in §6, "Prossimi passi".

## 6. Limiti noti

- **Ponti più stretti di circa 2 × raggio** tra due parti (es. due tagli che si fronteggiano, `letter_r_fill`): i bevel
  pieni si sovrappongono dentro il ponte e qualcosa va ridotto per forza. Si risolve **nell'SVG** (allargare il ponte,
  è quello che è stato fatto) o con un `radius` più piccolo sul layer. La soluzione nel codice sarebbe lo straight
  skeleton (§2).
- **Assottigliamento lungo una curva ampia** (senza angolo): non c'è un punto dove "tagliare", il bevel si stringe con
  gradualità.
- **Geometria**: con `segments: 3` circa 3.6× i vertici della scena senza bevel; costruzione della mesh ~200–250 ms in
  Node (solo al resize). Se pesa, il passo successivo è un index buffer nel renderer.
- **Costo della rimisura** (solo calcolo del bevel, Node): rdp `radius: 6` 48 → 53 ms; rdp `radius: 20` 122 → 256 ms
  (più attacchi sciolti, più passate). Solo alla prima costruzione: al resize il bevel viene dalla cache (rdp con
  `radius: 20`, mesh intera: ~475 ms la prima volta, ~110 ms ai resize).

### Prossimi passi

- **Preparazione dei path, punto 2: micro-libreria dedicata, senza dipendenze** (scelta dell'utente: niente Clipper2
  o altre librerie). Obiettivo: arrotondare gli angoli concavi con un raccordo di raggio `s` (frazione del raggio del
  bevel) e chiudere le fessure più strette di `2s`, prima del bevel, come opzione per layer (es. `bevel.prepare`). È una
  chiusura morfologica: offset verso l'esterno di `s`, poi verso l'interno di `s`. Cosa deve saper fare la libreria (e
  che l'offset del bevel, `bevel-offset.js`, non fa):
    - offset con **angoli arrotondati** (archi suddivisi come le curve dell'SVG, `segmentLength`);
    - **unione** delle parti che si sovrappongono dopo l'offset verso l'esterno (un contorno che si autointerseca va
      ricostruito: punti d'incrocio, scelta dei pezzi esterni);
    - **cambi di topologia**: fessure che si chiudono, buchi che spariscono o si fondono con il contorno esterno;
    - output in anelli orientati (esterno positivo, buchi negativi) da ritriangolare con `triangulateRingGroup`.
      Da sapere: aggiunge materiale solo negli angoli rientranti; dove due layer si incastrano può sporgere di poco. I
      ponti sottili (§6) non si risolvono così: servirebbe togliere materiale (apertura), cioè cambiare il disegno.

## 7. Consigli per chi disegna l'SVG

- Le curve vanno bene: i nodi di raccordo di Inkscape sono gestiti.
- Una parte sottile che si stacca dal corpo ha bisogno di un minimo di larghezza: sotto ~2 × raggio il bevel si
  stringe.
- Due tagli o due parti molto vicini creano un ponte sottile: distanziarli di almeno ~2 × raggio.

## 8. Come verificare una modifica

Senza browser, in Node (vedi anche la memoria `move-3d-gpu-headless-render`):

1. **Impronta della geometria** prima e dopo: bundle con esbuild (`--tsconfig` del progetto) di `parseSvgLayers` +
   `buildMesh` + `resolveBevel` / `resolveWireframe`, `DOMParser` da linkedom, poi l'hash (sha1) di `vertices` e
   `lines` per più configurazioni (raggi, `side`, `shading`, wireframe, `extrude`, scale diverse) su
   `docs/asset/svg/lettering_mob_no_shadow.svg` e `rdp_no_shadow.svg`. Un riordino del codice deve dare un'impronta
   **identica**. È così che sono stati verificati il refactor in più file e quello in passi e correzioni. Da quel refactor
   il wireframe non emette più le linee di lunghezza zero (lati consumati, tagli sulla parete): l'impronta delle linee
   di una scena con bevel è cambiata lì, quella dei vertici no.
2. **Controlli su tutte le forme**: ogni gruppo deve avere il bevel (`computeGroupBevel` non `null`) e nessun vertice
   del contorno ridotto (`getInsetRing` a frazione 1) deve uscire dalla forma originale. Usare `rings` del risultato
   (il contorno con i tagli), non quelli in ingresso.
3. **Livelli annidati**: i contorni ai livelli del profilo (frazioni `1 - cos θ`, la parete a frazione 0) non devono
   incrociarsi tra loro (incroci tra segmenti di livelli diversi, anche tra anelli diversi del gruppo). Oggi: 0 su
   tutte le forme di rdp e mob-01 con raggio 6 e 20 (prima del tratto piatto e dei tagli: 188 e 114). Un incrocio è una
   faccia del bevel ripiegata, visibile come artefatto.
4. **Casi sintetici** che hanno guidato le scelte:
    - quadrato 100×100 con micro-smussi da 1 e con angoli arrotondati r=3, raggio 6: il contorno ridotto deve stare a
      6.000 da tutti i lati (angoli a raggio pieno);
    - T: corpo 100×60 con un braccio largo 4 (`[0,0, 40,0, 40,-40, 44,-40, 44,0, 100,0, 100,60, 0,60]`), raggio 6:
      corpo 6.00 fino all'attacco, braccio 1.60, giunzione in (41.6, 6) e (42.4, 6);
    - lo stesso T con raccordi curvi (r=1, 8 passi) agli attacchi: stesso risultato del T con angoli netti.
5. **Render headless** in PNG per l'occhio, ingrandendo una zona: per uno zoom scalare **anche** `radius` ed `extrude`
   con la larghezza del disegno, altrimenti il bevel (in px) diventa minuscolo.

Layer utili come banco di prova: `B2_block` e `sign` (mob-01), `letter_r_fill`, `letter_r`, `letter_p` (rdp).
