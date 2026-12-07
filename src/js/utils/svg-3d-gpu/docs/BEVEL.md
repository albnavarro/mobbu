# Bevel: scelte di progetto

Note per chi rimette mano al bevel. Il **come si usa** è nel README di Move3DGPU (§9); qui c'è il **perché**: le scelte, gli
approcci scartati, i limiti noti e come verificare una modifica. Il codice dice cosa fa, non cosa è già stato provato
e perché non funzionava.

Stato: il risultato è buono su mob-01 e rdp, non perfetto al 100%. I casi aperti sono elencati in fondo.

**Mappa del codice.** `gpu/bevel.js` contiene solo il flusso (`computeGroupBevel`: misura → transizione → validazione)
e i tipi. Ogni passo ha il suo modulo (`bevel-measure.js`, `bevel-flat-sides.js`, `bevel-slope.js`, `bevel-validate.js`);
le **correzioni**, cioè le modifiche nate da un caso preciso, sono moduli a parte chiamati con una riga dal flusso e
marcati `// Correction:` in `gpu/bevel-corrections/` (`cut.js`, `facing.js`, `smooth-measure.js`), ognuno acceso o
spento da una chiave di `bevel.corrections` (default: accese). L'elenco delle correzioni sta in un posto solo, il
registro `gpu/bevel-corrections/index.js`: da lì vengono i default, la risoluzione di `bevel.corrections`, la chiave
della cache e le correzioni della misura (`MEASURE_CORRECTIONS`: `facing`, `smoothMeasure`), che il flusso esegue in
ordine con lo stesso contesto della misura (`MeasureContext` in `bevel-measure.js`: miter, lunghezze dei lati, griglia e
raggi, calcolati una volta per anello). `cut` resta una riga del flusso: cambia l'anello, non solo la misura. Con la regola unica degli angoli (§3.9) `remeasure` e `cleanup` sono state tolte
e `flatSides` è diventata un passo del flusso (§5). In testa a ogni correzione: problema,
caso guida, rimedio, come toglierlo. La tabella completa dei file è nel README di Move3DGPU (§9). Il refactor in moduli è stato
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

| Scelta                                                                                                                                 | Motivo                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Il raggio è un **massimo**, ridotto localmente dove la forma è sottile                                                                 | Un raggio fisso non entra nelle parti sottili; spegnere il bevel su tutta la forma era peggio.                                                                                                                                                                                                                  |
| **Profondità costante** su tutto il layer (`min(radius, extrude/2)`); nelle parti sottili il bevel si **stringe e diventa più ripido** | Ridurre anche la profondità (45° sempre) faceva "collassare" il bevel nelle parti sottili: lo spigolo bevel/parete scendeva e risaliva. Con la profondità costante quella linea resta alla stessa quota su tutto il contorno.                                                                                   |
| Se `radius` supera la profondità disponibile il profilo **si appiattisce** (si allarga sulla faccia, non scende di più)                | Con `extrude: 20` (la maggior parte dei layer di mob-01) un raggio oltre 10 px non cambiava nulla: l'utente si aspettava che crescesse.                                                                                                                                                                         |
| **Angoli a raggio pieno**: il contorno ridotto è un vero offset, i lati si incontrano sulla bisettrice (come una cornice)              | La prima versione riduceva il raggio sugli angoli (vincolo sui lati corti): il bevel si chiudeva a punta, con un "triangolo vuoto" sull'angolo.                                                                                                                                                                 |
| **Attacchi con giunzione secca**: dove una parte sottile si stacca dal corpo, i due lati sono bevel indipendenti                       | Idea dell'utente: "due bevel idealmente separati". Il corpo tiene il raggio fino all'angolo, la parte sottile ha il suo, nessuna rampa che trascina il corpo.                                                                                                                                                   |
| Nessuna soluzione "stile CAD" (straight skeleton completo, parti sottili mangiate in un dorso)                                         | Richiede di gestire il contorno che si spezza (split event): lavoro lungo e rischioso. Scartata due volte.                                                                                                                                                                                                      |
| **Spigoli a cornice, archi no** (`cornerTolerance`, prop, default 0.25 × raggio)                                                       | Regola dell'utente (dicembre 2026), al posto di `FILLET_LENGTH` + `FILLET_SIDE_RATIO`: un angolo concavo vivo o un arco con raggio di curvatura entro la tolleranza è un angolo a cornice, qualunque sia lo spessore dei lati; un arco più ampio resta un arco e il bevel si stringe con gradualità. Vedi §3.9. |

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
   del disegno (`letter_r_fill`, curva rientrante in alto a destra). Poi un raccordo era un attacco solo se i suoi due
   lati avevano spessori diversi (`FILLET_SIDE_RATIO`); ora conta il raggio di curvatura (§3.9).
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
9. **Raccordo-attacco deciso da lunghezza e spessore dei lati** (`FILLET_LENGTH = 2` × raggio di lunghezza,
   `FILLET_SIDE_RATIO = 0.75`), sostituito da `cornerTolerance`. Problemi misurati: (a) la soglia non era un raggio di
   curvatura (a 90° un arco fino a 1.27 × raggio era un "raccordo", a 45° fino a 2.5 ×); (b) le curve concave lunghe
   venivano spezzate in pezzi da 2 × raggio e ogni pezzo con ≥ 30° di svolta poteva diventare un attacco, con spigoli
   nel cap in mezzo a una curva (braccio sottile con raccordo r = 20, raggio 6: due spigoli da 36°); (c) un raccordo
   minuscolo tra lati di spessore simile non era una cornice (L con raccordo 0.3: angolo del cap arrotondato di 6.3
   invece che vivo); (d) lo stesso raccordo dava risultati diversi secondo i segmenti del flatten (1 segmento: due
   attacchi vivi da 45°, angolo smussato). Ora: le serie di vertici concavi vicine (`ARC_GROUP_FACTOR`) si misurano
   intere, `lunghezza / svolta ≤ cornerTolerance × raggio` ⇒ un angolo; una serie che non lo è, o che svolta più di
   `MAX_ARC_TURN = 120°` (il fondo di una fessura: lati quasi paralleli, la loro intersezione andrebbe lontanissimo e
   la validazione la scioglierebbe trascinandosi gli angoli vivi), lascia angoli i suoi vertici vivi.
10. **Bevel frastagliato con raggi grandi: filtrare la misura** (dicembre 2026, caso `letter_r`, vedi "Spessore dal lato
    di fronte" in §5). Provati sulla misura, prima della pendenza: (a) **minimo su una finestra** (raggio a tratti
    costanti, "come una parte più stretta"): peggio, i tratti sono puliti ma si raccordano con rampe a pendenza `SLOPE`
    e ogni rampa aggiunge due pieghe (~26°); (b) **apertura** (togliere i picchi verso l'alto senza superare la misura):
    meglio, ma cura il sintomo. La causa era la misura stessa: corretta lì (`facing`).
11. **Lato di fronte da 120° di differenza tra le normali** (prima versione di `facing`): su forme compatte (pentagoni,
    `Mstone_1_block`) il lato dopo l'angolo successivo, a ~144°, contava come lato di fronte; il suo punto più vicino,
    accanto all'angolo, toglieva il 15% del bevel (raggio 20 px) e lo rendeva ondulato. Ora solo lati quasi opposti
    (145°–165°, con un peso graduale). Senza il test reciproco (il vertice dentro il lato di fronte) contava anche la
    parete opposta di una fessura curva, che sta fuori dalla forma (`letter_p`, denti nuovi a 6 px).
12. **"Di fronte" dal cerchio inscritto** (dicembre 2026, variante di `facing`, per un criterio meno euristico). Per ogni
    vertice il cerchio più grande dentro la forma tangente al contorno nel vertice (esclusi i suoi due lati); se il
    suo secondo contatto è lontano sul cerchio (separation angle, come nel θ-medial axis di Foskey, Lin, Manocha 2003:
    l'angolo tra le normali nei due contatti), il bevel è limitato a `2 × THICKNESS_FRACTION` del raggio del cerchio,
    altrimenti nessun limite. Una sola soglia, niente test sulle fessure (il cerchio dentro la forma tocca prima la
    propria parete). Peggio proprio su rdp: il cerchio fermato dal proprio lato che curva spegne il limite anche dove il
    lato di fronte è vicino (poco oltre la fine di una parte di fronte, il caso di `facing`), il bevel risale e la
    validazione ripara di nuovo. Con `smoothMeasure`, rdp 30 px: onde / denti / riduzioni della validazione
    89 / 3 / 245 con `facing`, 122 / 5 / 427 con il cerchio (150°), 110 / 5 / 408 con un passaggio graduale da 130° a
    150°; rdp 20 px 120 / 21 / 175 contro 143–149 / 23–25 / 268–281; soglie 135° e 120° peggio ancora (fino a 200 onde).
    Su mob-01 il cerchio con il passaggio graduale dava meno denti (30 px: 27 → 16) ma più riduzioni (402 → 594), e
    servivano di nuovo due numeri. Tolta: il criterio di `facing` (differenza tra le normali del vertice e del lato)
    è lo stesso separation angle, applicato al punto più vicino invece che al contatto del cerchio.

## 4. Perché certe costanti hanno quel valore

In testa al modulo del passo o della correzione che le usa (`bevel-measure.js`, `bevel-slope.js`, `bevel-flat-sides.js`,
`bevel-validate.js`, `bevel-junctions.js`, `bevel-corrections/cut.js`, `bevel-corrections/facing.js`,
`bevel-corrections/smooth-measure.js`). Valori tarati su mob-01 e rdp:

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
- `cornerTolerance = 0.25` (× raggio, prop, `DEFAULT_CORNER_TOLERANCE`): raggio di curvatura massimo di un arco concavo
  trattato come angolo. Copre i raccordi di Inkscape (r ≈ 1 con raggio 6) e lascia arco ciò che si vede come curva.
- `ARC_GROUP_FACTOR = 2`: due vertici concavi consecutivi stanno nella stessa serie se il lato tra loro curva entro 2 ×
  la tolleranza (lunghezza / svolta media dei suoi estremi). Più largo della tolleranza perché il primo e l'ultimo passo
  di un arco, e un raccordo in uno o due segmenti, sembrano più ampi di quanto sono; la serie intera si misura poi
  esatta (lunghezza / svolta totale).
- `MAX_ARC_TURN = 120°`: oltre, un arco stretto non è un angolo (vedi §3.9).
- `FACING_FROM = 145°`, `FACING_FULL = 165°` (`facing`): differenza tra le normali da cui un lato comincia a contare
  come lato di fronte e da cui conta per intero (in mezzo un peso graduale, nessun gradino nella misura). Con 120° su
  una forma compatta contava anche il lato dopo l'angolo successivo (§3.11).
- `SIGMA = 1` (× raggio, `smoothMeasure`): deviazione della media gaussiana lungo il contorno, finestra a 3σ e al
  massimo metà del contorno per parte. 0.5 leviga meno, 2 toglie il 4% del bevel per poco in più (§5).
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

**Rimisura senza gli attacchi sciolti: tolta** (era la correzione `remeasure`). Quando la validazione scioglieva un
attacco, rimisurava da capo il gruppo senza di lui, per non lasciare i dimezzamenti fatti mentre esisteva (bevel a
gradini). Caso guida: `letter_p_fill` (rdp), `radius: 20`, la curva della pancia della P presa come raccordo-attacco.
Con la regola unica degli angoli (§3.9) quella curva non è più un attacco e nessun arco viene più sciolto; restano
sciolti solo alcuni angoli vivi (`letter_r_fill`, `sign`, `B4_block`, `M1_block`). Misurato prima di toglierla: senza,
1–5 gruppi cambiano, al massimo di 0.25 × raggio (`M1_block`, raggio 6), altrove ≤ 0.07; nessun gruppo perde il bevel;
e spariscono gli incroci tra livelli di `sign` (34 con raggio 6), che erano proprio della rimisura (c'erano anche
prima della regola unica). Un solo tentativo, ~10–15% più veloce.

**Dipendenza dalla scala (risolta).** Con `radius` in px a schermo le soglie dell'algoritmo (allora `FILLET_LENGTH`, portata
dei raggi, `cellSize`, multipli del raggio in unità svg) cambiavano col resize: un raccordo diventava attacco (o smetteva
di esserlo) di colpo, il salto visibile intorno a una certa larghezza (rdp, viewport ~2340–2440px). Ora il raggio è
proporzionale al disegno (§1): il raggio in unità svg non cambia, niente salti.

**Facce ripiegate: tratto piatto e taglio della punta** (caso guida: il centro di `letter_r_fill`). Ogni segmento si
sposta con il raggio dei suoi due estremi: se sono diversi la copia è inclinata, e l'inclinazione cresce con la frazione
del profilo. Lungo una curva non conta (le copie vicine si incontrano accanto al vertice), ma la punta di un attacco
prolunga i lati molto oltre i loro segmenti: le copie dei livelli si aprono a ventaglio e si incrociano, le facce del
bevel si ripiegano. Due rimedi:

- **Tratto piatto** (passo del flusso, `bevel-flat-sides.js`, nel passo di transizione e dopo ogni riduzione; prima
  era la correzione `corrections.flatSides`, ma senza di lui i livelli si incrociano su tutti i disegni, ~480–650
  incroci): su ogni lato di un attacco, per `FLAT_SIDE_LENGTH` ×
  raggio, il raggio è costante (il minimo del tratto, lato dell'attacco compreso; se il tratto arriva a un altro
  attacco anche il suo lato). Copie parallele: i livelli scalano dalla punta e restano annidati.
- **Taglio della punta** (correzione `bevel-corrections/cut.js`, `corrections.cut`: `measureCuts`, `cutRing`): se la punta di un attacco netto va oltre `MITER_LIMIT` × il
  raggio più grande o oltre `CORNER_FRACTION` della distanza dal lato opposto, il vertice viene sdoppiato e il
  segmento di lunghezza zero tra le due copie (normale contraria alla direzione della punta, raggio = il limite) taglia
  la punta. Con la regola unica (§3.9) i livelli restano annidati soprattutto grazie al tratto piatto, ma il taglio
  serve ancora: spento, la validazione riduce i lati e il cap si sposta fino a ~1 × raggio (`U1_block`,
  `letter_r_fill`), 1–4% di bevel in meno, e in `letter_r_fill` con raggio 20 tornano 12 incroci tra livelli (finché
  c'era la rimisura li nascondeva lei). È l'offset esistente a fare il resto: se la punta è più corta del taglio il segmento viene consumato e torna
  l'angolo vivo. La mesh usa il contorno sdoppiato (`GroupBevel.rings`, `getBevelWallRing` in `bevel-mesh.js`): la faccia
  del taglio è una banda del bevel come le altre, gli spigoli verticali del wireframe vengono dal contorno originale
  (su entrambe le copie).

Solo gli attacchi netti vengono tagliati: un raccordo assorbito ha la punta nell'intersezione dei suoi lati, non su un
vertice.

**Spessore dal lato di fronte** (correzione `bevel-corrections/facing.js`, `corrections.facing`; caso guida: il corpo di
`letter_r`, raggio da 15 px in su). La misura lancia un raggio per vertice lungo la bisettrice. Dove il raggio sfila
oltre la fine di una parte che sta di fronte lo spessore salta (3.6 → 13.5 da un vertice al successivo, mentre la distanza
vera cresce da 3.9 a 4.7): il bevel sale verso il raggio pieno, incrocia il bevel della parte di fronte e la validazione
dimezza i vertici che si incrociano, uno per uno. Il risultato sono denti e scalini nei livelli. Crescono col raggio
perché più vertici sono limitati dallo spessore: su `letter_r` la validazione abbassava 13 vertici con 6 px, 73 con
30 px. Il rimedio è un secondo limite, continuo lungo il contorno: `THICKNESS_FRACTION` della distanza dal punto più
vicino di un lato di fronte. Di fronte vuol dire normali quasi opposte (peso da 0 a 145° a 1 a 165°), il punto davanti al
vertice e il vertice dentro il lato. Abbassa soltanto. Misurato su rdp e mob-01 con 6, 20 e 30 px:

- vertici abbassati dalla validazione 2809 → 1387;
- denti nel raggio (vertici che si staccano di oltre 0.05 × raggio da entrambi i vicini) 380 → 265;
- `letter_r` a 30 px: 73 → 29 abbassati, `letter_r_fill`: 250 → 94;
- raggio medio invariato (±0.3%), nessun gruppo senza bevel, 0 incroci tra livelli.

Tre layer guadagnano un dente o due vertici abbassati (`letter_d` 20 px, `Bstone_1_block` 6 px, `U1_block` 20 px).

**Pulizia del contorno: tolta** (era la correzione opzionale `cleanup`, spenta di default ma accesa nella pagina rdp).
Prima del bevel univa i micro-segmenti (più corti di 0.2 × raggio e di 1/4 di entrambi i vicini) nell'angolo che
tagliano, o nel loro punto medio se i vicini erano quasi paralleli. Con la regola unica (§3.9) la sua parte utile è
coperta: sugli angoli concavi il micro-segmento entra nell'arco stretto e diventa parte dell'angolo, su quelli convessi
lo assorbe l'offset (le 21 unioni "nell'angolo" su rdp e mob-01 spostavano il contorno di ≤ 0.05). Restava un difetto:
il ripiego sul punto medio scattava anche sull'estremità di una striscia più stretta di 0.2 × raggio (lati vicini
quasi opposti, 171–180°), che diventava una punta: 9 casi su rdp e mob-01 (`O_block`, `M1_block`, `M3_block`,
`B5_block`, `letter_r_pieces`, `letter_p_fill`, `letter_d_fill`...). Su `O_block` (raggio 6) la striscia 24.4 × 0.86
perdeva metà dell'area e, sulla punta nuova, il bevel misurato era 23 volte lo spessore (vedi "Punte acute" qui sotto):
faccia piana ridotta a un punto, spostamento del cap 3.9 × raggio. Il ripiego verso una forma in `prepare` non vale la
pena: la regola unica non ne ha bisogno.

**Punte acute: miter esatto nella misura** (`getMiters`, `bevel-measure.js`). Il raggio di un vertice si misura
sulla bisettrice: lo spostamento dell'angolo (`miter × raggio`) non deve superare `THICKNESS_FRACTION` della distanza
dal lato opposto. Prima il denominatore del miter era limitato (`1 + cos(svolta) ≥ 0.02`, per evitare un miter
infinito): sotto ~11.5° di angolo interno il miter risultava troppo corto e il raggio di una punta troppo grande (punta
di 2.4° lunga 24: 4.61 invece di 0.20). Il limite non serviva: con il miter esatto il raggio misurato è piccolo e tende
a 0 con l'angolo, mai infinito. Sui disegni la transizione graduale conteneva quasi sempre l'errore (i vicini lungo la
punta hanno raggi piccoli); cambiano solo 3 gruppi, al massimo di 0.04 × raggio (`O_block`, `M2_block`,
`letter_p_pieces`, raggio 6). L'errore diventava grande solo su una punta fatta da due lati lunghi e dritti, come
quella che creava la pulizia del contorno.

**Levigatura della misura** (correzione `bevel-corrections/smooth-measure.js`, `corrections.smoothMeasure`; caso guida:
`letter_r_fill`, raggio 30 px). Dove il raggio è limitato dallo spessore e il lato di fronte è inclinato o curvo, i raggi
di misura di vertici vicini lo colpiscono a distanze un po' diverse: il raggio ondeggia lungo il contorno e con lui tutti
i livelli (onde larghe, non denti). Rimedio: media gaussiana lungo il contorno (`SIGMA` = 1 × raggio di lunghezza,
finestra a 3σ, al massimo metà del contorno per parte: su un anello più corto della finestra nessun vertice conta due
volte), interrotta dagli attacchi, **mai sopra la misura**: le creste scendono alla media, le valli restano.
Alzare le valli (fino a 1.25 × la misura, e anche solo 1.1 ×) riportava incroci tra livelli (2–6) e più riduzioni della
validazione (rdp 30 px: 311 → 981): una valle può essere un vero punto stretto. `SIGMA` 0.5 leviga meno, 2 toglie il 4%
del bevel per poco in più. Misurato su rdp e mob-01 (inversioni del raggio lungo il contorno, fuori dagli attacchi):

- rdp 20 / 30 px: 161 → 120, 133 → 89; mob-01 20 / 30 px: 162 → 121, 133 → 100;
- riduzioni della validazione rdp 30 px 311 → 245; bevel medio −0.2…−1.7%; 0 incroci, nessun gruppo senza bevel.

Le valli rimaste in basso a sinistra di `letter_r_fill` non vengono dalla misura: sono la zona di due attacchi vicini
(una fessura), con il raggio a tratti costanti (tratto piatto) e un tratto intero dimezzato dalla validazione
(0.48 → 0.24). Vedi "Prossimi passi".

**Limite safe: provato e tolto** (dicembre 2026, opzione `bevel.limit: 'safe'`). Ogni gruppo si fermava al raggio più
grande, fino a `radius`, per cui la validazione non doveva ridurre niente (bisezione, 7 passi), con larghezza e
profondità di quel raggio. Funzionava (nessun gruppo da riparare, nessun incrocio), ma il raggio sicuro di una forma lo
decide il suo punto peggiore: con `radius: 30` px `letter_r` scendeva a 6.8, `letter_r_fill` a 5.9, `letter_d` a 8.0
(bevel medio di rdp 0.458 → 0.312 × raggio), accanto a forme a 30 px. La disparità tra le forme era troppo evidente.

Scartato (dicembre 2026): **riduzione graduale nella validazione** (passi da 0.8 invece di dimezzare, con i vicini
abbassati a pendenza 0.2). Con `facing` acceso i denti dovuti alla validazione erano già 16 su 265 (scesi a 9), nessuna
differenza visibile su `letter_r` e `letter_r_fill` a 30 px: tolta.

## 6. Limiti noti

- **Ponti più stretti di circa 2 × raggio** tra due parti (es. due tagli che si fronteggiano, `letter_r_fill`): i bevel
  pieni si sovrappongono dentro il ponte e qualcosa va ridotto per forza. Si risolve **nell'SVG** (allargare il ponte,
  è quello che è stato fatto) o con un `radius` più piccolo sul layer. La soluzione nel codice sarebbe lo straight
  skeleton (§2).
- **Assottigliamento lungo una curva ampia** (senza angolo): non c'è un punto dove "tagliare", il bevel si stringe con
  gradualità.
- **Raccordo ampio dove si stacca una parte sottile** (raggio di curvatura oltre `cornerTolerance`): voluto, è un arco e
  non una cornice. Il bevel passa dal raggio del braccio a quello del corpo lungo l'arco (`SLOPE`), e il bordo interno
  del bevel sale in diagonale lungo il braccio (l'effetto di §3.3). Nel braccio largo 4 con raccordo r = 20 e raggio 6:
  da 1.6 a 6 lungo l'arco, uno spigolo di ~26° nel cap dove la rampa arriva al raggio pieno. Se lì serve la cornice:
  `cornerTolerance` più alto sul layer, o un raccordo più piccolo nell'SVG.
- **Geometria**: con `segments: 3` circa 3.6× i vertici della scena senza bevel; costruzione della mesh ~200–250 ms in
  Node (solo al resize). Se pesa, il passo successivo è un index buffer nel renderer.
- **Costo** (solo calcolo del bevel): solo alla prima costruzione, al resize il bevel viene dalla cache (rdp con
  `radius: 20`, mesh intera: ~475 ms la prima volta, ~110 ms ai resize). Tempi presi prima di togliere la rimisura
  (~10–15% in meno, §5) e prima di `facing` e `smoothMeasure`: da rimisurare.

### Prossimi passi

- **Attacchi vicini** (`letter_r_fill`, fessura in basso a sinistra, 30 px): tratti piatti a raggio diverso uno dopo
  l'altro e un tratto intero dimezzato dalla validazione: gradini nei livelli. Né `facing` né la levigatura li toccano
  (gli attacchi hanno la loro misura). Da guardare: come la validazione riduce un lato d'attacco (oggi ×0.5 su tutto il
  tratto).
- **Preparazione dei path, punto 2: fatta** (micro-libreria `gpu/polygon/`, senza dipendenze). È un passo
  **indipendente dal bevel**, prima di esso, con la sua prop `prepare: { normalize, close, open }`, spenta di default:
    - **normalizzazione**: ricostruisce i path che si autointersecano secondo la `fillRule`;
    - **chiusura**: arrotonda gli angoli concavi con un raccordo di raggio `s` e chiude le fessure più strette di `2s`;
    - **apertura**: toglie le parti e i ponti più sottili di `2s` (i ponti sottili di questa sezione) e arrotonda gli
      angoli convessi.

    Il bevel riceve la geometria preparata. L'unico legame: gli archi della chiusura non sono attacchi
    (`findJunctions`, `CLOSE_ARC_RATIO`): con `close` attivo gli attacchi di mob-01 e rdp scendono a 0. Uso: README di Move3DGPU §10.
    Scelte, verifica e limiti: **`PREPARE.md`** §7.

## 7. Consigli per chi disegna l'SVG

- Le curve vanno bene: i nodi di raccordo di Inkscape sono gestiti.
- Una parte sottile che si stacca dal corpo ha bisogno di un minimo di larghezza: sotto ~2 × raggio il bevel si
  stringe.
- Due tagli o due parti molto vicini creano un ponte sottile: distanziarli di almeno ~2 × raggio.

## 8. Come verificare una modifica

Senza browser, in Node (vedi anche la memoria `move-3d-gpu-headless-render`):

1. **Impronta della geometria** prima e dopo: bundle con esbuild (`--tsconfig` del progetto) di `parseSvgLayers` +
   `flattenShape` + `buildSceneMesh` (`scene/nodes.js`, `scene/mesh.js`; i layer arrivano da `parsedSvg.getLayer(id, detail)`, con il loro
   `segmentLength`), `DOMParser` da linkedom, poi l'hash (sha1) di `vertices` e
   `lines` per più configurazioni (raggi, `side`, `shading`, wireframe, `extrude`, scale diverse, ogni correzione
   accesa e spenta) su
   `docs/asset/svg/lettering_mob_no_shadow.svg` e `rdp_no_shadow.svg`. Un riordino del codice deve dare un'impronta
   **identica**. È così che sono stati verificati il refactor in più file e quello in passi e correzioni. Da quel refactor
   il wireframe non emette più le linee di lunghezza zero (lati consumati, tagli sulla parete): l'impronta delle linee
   di una scena con bevel è cambiata lì, quella dei vertici no.
2. **Controlli su tutte le forme**: ogni gruppo deve avere il bevel (`computeGroupBevel` non `null`) e nessun vertice
   del contorno ridotto (`getInsetRing` a frazione 1) deve uscire dalla forma originale. Usare `rings` del risultato
   (il contorno con i tagli), non quelli in ingresso.
3. **Livelli annidati**: i contorni ai livelli del profilo (frazioni `1 - cos θ`, la parete a frazione 0) non devono
   incrociarsi tra loro (incroci tra segmenti di livelli diversi, anche tra anelli diversi del gruppo). Oggi: 0 su
   tutte le forme di rdp e mob-01 con raggio 6 e 20, anche contando 7 livelli (prima del tratto piatto e dei tagli:
   188 e 114). Un incrocio è una
   faccia del bevel ripiegata, visibile come artefatto.
4. **Casi sintetici** che hanno guidato le scelte:
    - quadrato 100×100 con micro-smussi da 1 e con angoli arrotondati r=3, raggio 6: il contorno ridotto deve stare a
      6.000 da tutti i lati (angoli a raggio pieno);
    - T: corpo 100×60 con un braccio largo 4 (`[0,0, 40,0, 40,-40, 44,-40, 44,0, 100,0, 100,60, 0,60]`), raggio 6:
      corpo 6.00 fino all'attacco, braccio 1.60, giunzione in (41.6, 6) e (42.4, 6);
    - lo stesso T con raccordi curvi (r=1, 8 passi, e anche in 1 solo segmento) agli attacchi: stesso risultato del T
      con angoli netti; con raccordi r=3 (sopra la tolleranza) il bevel del braccio sale con gradualità lungo l'arco;
    - L con bracci spessi e angolo concavo arrotondato, raggio 6: con raccordo fino a 1.5 il cap ha l'angolo vivo in
      (34, 34) (cornice), da 3 in su è un arco di raggio ρ + 6.
5. **Render headless** in PNG per l'occhio, ingrandendo una zona: per uno zoom scalare **anche** `radius` ed `extrude`
   con la larghezza del disegno, altrimenti il bevel (in px) diventa minuscolo.

Layer utili come banco di prova: `B2_block` e `sign` (mob-01), `letter_r_fill`, `letter_r`, `letter_p` (rdp).
