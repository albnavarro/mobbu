# Preparazione dei path: micro-libreria poligonale

Analisi dello step 1 (`NEXT_STEP.md`): quali funzionalità servono alla micro-libreria "stile Clipper2", come
svilupparla e cosa cambierà a livello visivo. Lo step 2 (implementazione) è ripartito da §5; com'è andata, le scelte
fatte strada facendo e i risultati della verifica sono in §7.

Nasce da `BEVEL.md` §6 "Prossimi passi" (preparazione dei path, punto 2). Il punto 1 era la correzione `cleanup`, poi
tolta (`BEVEL.md` §5). Vincoli: niente Clipper2 né altre dipendenze, ogni trucco isolato in un modulo con il suo header.

**Decisioni prese con l'utente:**

- **Indipendente dal bevel.** La preparazione è un passo a sé sulla geometria del disegno, con la sua prop `prepare`.
  Vale anche per i layer senza bevel. Il bevel riceve la geometria preparata come se arrivasse dall'SVG.
- **Generale, non tarata sugli esempi.** mob-01 e rdp sono il banco di prova, non il perimetro. La normalizzazione
  serve anche se oggi i due disegni non hanno path che si autointersecano: un SVG futuro può averli.
- **Arco ovunque.** Gli archi creati dalla chiusura non diventano mai attacchi (`bevel-junctions.js`): il bevel li segue
  come un ventaglio, anche dove corpo e braccio hanno spessori diversi.
- **Completamente opzionale.** Tutte e tre le operazioni sono spente di default (`normalize: false`, `close: 0`,
  `open: 0`). Senza `prepare` la geometria è identica a oggi, anche su un SVG con path rotti: si attiva solo su
  richiesta.
- **Chiusura e apertura si scelgono layer per layer.** L'apertura toglie materiale e cambia il disegno, quindi si
  decide caso per caso quando usarla.

Stato: **implementata** (step 2). Uso: README di Move3DGPU §10. Scelte tecniche, verifica e limiti: §7.

---

## 1. Esigenze → cosa risolve la preparazione

Tre operazioni:

- **normalizzazione**: il path ricostruito senza incroci;
- **chiusura**: angoli concavi arrotondati, fessure chiuse;
- **apertura**: parti sottili tolte, angoli convessi arrotondati.

| Esigenza                                                                                    | Oggi                                                                                                                                                                            | Con `prepare`                                                                                           |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Path che si autointersecano, sottopath sovrapposti nella stessa forma (qualunque SVG)       | esterni e buchi decisi da un punto di prova (`triangulateContours`); pareti che si attraversano, linee del wireframe dentro la forma, il bevel tollera gli incroci già presenti | **normalizzazione**: contorno ricostruito secondo la `fillRule`, pareti e wireframe solo sul bordo vero |
| Angoli concavi netti con bevel: punta del miter, facce ripiegate (`BEVEL.md` §5)            | tratto piatto (`bevel-flat-sides.js`) + correzione `cut`                                                                                                                        | **chiusura**: arco di raggio `s`; l'offset interno è un arco di raggio `s + R`, nessuna punta           |
| Tacche e fessure strette (con bevel: lati senza bevel in fondo alla tacca, `BEVEL.md` §3.7) | invariate                                                                                                                                                                       | **chiusura**: riempite se più strette di `2s`                                                           |
| Micro-segmenti concavi (nodi doppi in un angolo rientrante)                                 | assorbiti nell'angolo dalla regola unica del bevel (`BEVEL.md` §3.9; prima `bevel.corrections.cleanup`, tolta)                                                                  | **chiusura**: assorbiti dall'arco                                                                       |
| Ponti sottili (con bevel: < 2R, `BEVEL.md` §6)                                              | il bevel si riduce                                                                                                                                                              | **apertura**: recisi; la forma si spezza in pezzi, ognuno con il bevel pieno                            |
| Assottigliamento lungo una curva ampia                                                      | graduale                                                                                                                                                                        | invariato                                                                                               |

## 2. Funzionalità della libreria

Cartella `gpu/polygon/`. È generica: non sa niente né del bevel né dell'SVG. Un file per primitiva, ognuno con un
header che dice cosa fa e perché. Obiettivo: circa 600–700 righe in tutto.

### Dentro

1. **Quantizzazione su griglia intera** (`quantize.js`). È la scelta di Clipper2 (int64), adattata ai double:
    - le coordinate si scalano in modo che |c| ≤ 2²³;
    - così i prodotti vettoriali restano < 2⁵³ e i predicati di orientamento sono esatti;
    - i punti d'incrocio si arrotondano alla griglia.
2. **Ricerca degli incroci** (`crossings.js`, `hasCrossings(rings)`). Griglia uniforme di segmenti: incroci di un anello
   con sé stesso e tra anelli, contando anche i tratti collineari sovrapposti. La usa l'unione e la usa la
   normalizzazione `auto` (§3) per lasciare intatte le forme già pulite.
3. **Unione con regola di riempimento** (`union.js`, `unionRings(rings, fillRule)`), con `fillRule` uguale a `nonzero`,
   `evenodd` o `positive`:
    - spezza i lati negli incroci; i tratti collineari sovrapposti si spezzano negli estremi l'uno dell'altro;
    - costruisce il grafo planare e calcola il winding a sinistra e a destra di ogni pezzo;
    - tiene i pezzi di confine, quelli pieni da un solo lato secondo la regola;
    - li ricuce in anelli, scegliendo a ogni nodo la svolta estrema.

    Come si usano le regole:
    - `nonzero` ed `evenodd` sono le regole dell'SVG e servono alla normalizzazione;
    - `positive` serve agli offset, per togliere gli anelli spuri.

    L'unione gestisce da sola i cambi di topologia: fessure che si chiudono, buchi che spariscono o si fondono con
    l'esterno, forme che si spezzano. Se l'arrotondamento alla griglia crea nuovi incroci, la ricerca si ripete finché
    il risultato è stabile.

4. **Offset con giunzioni rotonde** (`offset.js`, `offsetRings(rings, delta, arc)`), come ClipperOffset:
    - ogni lato diventa una copia parallela;
    - sui vertici convessi rispetto all'offset si inserisce un arco;
    - sui vertici concavi le due copie si collegano passando per il vertice, poi l'unione `positive` toglie gli anelli
      spuri.

    Passo dell'arco: `min(segmentLength, s · 10°)`. Il limite in angolo serve al bevel: senza, un vertice dell'arco può
    girare ≥ 30° (`SPLIT_ANGLE`) ed essere preso per attacco netto.

5. **Semplificazione** (`simplify.js`): toglie
    - punti doppi;
    - punti collineari (tolleranza in unità di griglia);
    - le micro-punte che l'erosione lascia sugli angoli che l'offset aveva arrotondato.
6. **Normalizzazione, chiusura e apertura** (`index.js`):
    - `normalizeRings(rings, fillRule)`: unione con la regola dell'SVG → semplificazione;
    - `closeRings(rings, s, arc)`: offset `+s` → offset `−s` → semplificazione. Arrotonda gli angoli concavi e chiude
      le fessure;
    - `openRings(rings, s, arc)`: offset `−s` → offset `+s` → semplificazione. Arrotonda gli angoli convessi e toglie le
      parti sottili;
    - **ritorno all'originale** per tutte e tre: un vertice a meno di ε da un vertice dell'SVG riprende le sue
      coordinate esatte. Dove non cambia nulla la forma resta identica.
7. **Output**: anelli orientati, esterni ad area positiva e buchi negativa. Li prende
   `triangulateContours(contours, 'nonzero')` (`gpu/triangulate.js`), che esiste già: su anelli senza incroci la sua
   classificazione di esterni e buchi è affidabile. La geometria preparata è quindi un `TriangulatedShape` come quello
   che arriva dall'SVG.

### Fuori (rispetto a Clipper2)

Nessuna esigenza di §1 li richiede:

- intersezione, differenza e xor tra soggetto e clip;
- percorsi aperti;
- giunzioni miter e square;
- PolyTree (lo fa già `triangulateContours`);
- Minkowski e RectClip;
- unione tra forme diverse dello stesso layer.

## 3. Integrazione nel flusso

### Prop `prepare`

Prop del componente e del nodo, come `bevel`: il nodo sostituisce il valore globale.

```ts
interface Move3DGPUPrepare {
    normalize?: 'auto' | boolean; // solo dal componente, si applica al parsing; false = spenta (default)
    close?: number; // px con il disegno a maxWidth, 0 = spenta (default)
    open?: number; // px con il disegno a maxWidth, 0 = spenta (default)
}
```

**Unità di `close` e `open`.** Px con il disegno a `maxWidth`, la stessa convenzione di `bevel.radius`: in unità svg
`s = valore / scala`, dove la scala è `maxWidth / viewBox.width`. Oggi si chiama `bevelScale` in `move-3d-gpu.js`; da
rinominare in qualcosa come `drawingScale`, visto che non riguarda più solo il bevel. Conseguenze:

- la forma preparata è la stessa a ogni dimensione dello schermo, e si calcola una volta sola;
- con lo stesso valore, un raccordo e un bevel hanno la stessa misura (per esempio `close: 6` con `radius: 6`).

**`normalize`:**

- `false` (default): mai, il parsing è quello di oggi;
- `'auto'`: si normalizzano solo le forme con incroci (`hasCrossings`). Le forme pulite restano intatte e l'impronta
  della geometria non cambia. È il valore consigliato per chi la attiva;
- `true`: si normalizzano sempre.

Il default resta `false` anche dopo la verifica: chi vuole la normalizzazione la chiede. Vale solo a livello di
componente: il parsing (`parseSvgLayers`) avviene una volta per tutto l'SVG, prima delle prop dei layer.

**File:**

- `type.d.ts`: `Move3DGPUPrepare`, prop del componente e del nodo;
- `gpu/materials.js`: `resolvePrepare`, con clamp ≥ 0 e `normalize` validato;
- `utils.js`: `flattenShape` con il default `prepare`, e un helper per le varianti, `withPrepare` sul modello di
  `withBevel` oppure un `withBevel` generalizzato.

### Dove gira ogni operazione

**Normalizzazione: `gpu/svg-to-shapes.js` (`walk`), prima di `triangulateContours`.** È l'unico punto in cui si hanno
ancora i contorni grezzi con la loro `fillRule`. Dopo la triangolazione gli anelli sono già stati classificati con il
punto di prova, e su un path rotto quella classificazione è inaffidabile. L'output normalizzato va a
`triangulateContours(…, 'nonzero')`.

**Chiusura e apertura: `gpu/extrude.js` (`buildMesh`).** È lì che si conoscono le prop dei layer e la scala del disegno.

- Colla in `gpu/prepare.js`: `getPreparedGeometry({ geometry, open, close, arc })` mette in cache il
  `TriangulatedShape` preparato, con `WeakMap(geometry) → Map("open:close")` e valori in unità svg.
- Con la preparazione attiva, `buildMesh` usa `positions`, `indices` e `rings` della geometria preparata per tutto: cap,
  pareti, wireframe, bevel, intersezioni, ombre.
- Con l'apertura una forma può dividersi in più gruppi o sparire del tutto (`indices` vuoti): `buildMesh` la salta.

**Ordine:** normalizzazione (parsing) → apertura → chiusura → bevel.

**Perché l'apertura prima della chiusura.** Prima si tolgono parti sottili e ponti, poi si arrotondano gli angoli
rientranti e si chiudono le fessure. Al contrario, una fessura chiusa ispessirebbe una parte sottile e l'apertura non
la toglierebbe più. Rischio: se `close` è grande rispetto al vuoto lasciato da un ponte reciso, la chiusura lo ricuce.

### Legami rimasti con il bevel

**Cache.** La cache del bevel (`getGroupBevel` in `bevel-mesh.js`) è indicizzata per geometria. Con l'identità stabile
dell'oggetto preparato funziona senza cambiamenti.

**Arco ovunque: `gpu/bevel-junctions.js` (`findJunctions`).** È l'unico punto in cui il bevel deve sapere della
preparazione. Riceve il `close` effettivo del layer, in unità svg.

- Dopo una chiusura nessun tratto concavo ha raggio di curvatura minore di `s`.
- Con `close` attivo, una serie concava con `lunghezza / svolta ≥ k · s` è una forma, non un attacco. `k` ≈ 0.9: una
  costante con il suo commento, da tarare.
- Senza questa regola, un arco di chiusura entro `bevel.cornerTolerance` (raggio di curvatura `s ≤ cornerTolerance × R`)
  verrebbe preso per un angolo quasi vivo e assorbito: bordo esterno del bevel curvo, bordo interno di nuovo a punta.
  (Prima della tolleranza la soglia era `FILLET_LENGTH` × raggio di lunghezza, circa `s < 1.3 R` per un angolo retto.)
- L'apertura arrotonda solo angoli convessi, quindi non tocca gli attacchi.

**`cleanup`: tolta** (era il "punto 1" della preparazione, in `bevel.corrections`). Con la regola unica degli angoli del
bevel non serviva più, e appuntiva le strisce più strette di 0.2 × raggio: motivi e misure in `BEVEL.md` §5.

### Doc

- README di Move3DGPU: una sezione `prepare` accanto a §9;
- `BEVEL.md` §6;
- un esempio commentato in `pages/svg/*-gpu/`.

## 4. Cosa cambia a livello visivo

### Normalizzazione (`normalize`)

- **Path pulito**: nulla. Con `auto` la forma non viene neanche toccata.
- **Path che si autointerseca o sottopath sovrapposti**: si vede solo il bordo vero della zona piena, secondo la
  `fillRule` dell'SVG.
    - Spariscono le pareti che si attraversano dentro la forma.
    - Spariscono le linee del wireframe interne.
    - Spariscono le linee d'intersezione e le ombre generate da pareti interne.
    - Spariscono i buchi classificati male da un punto di prova sfortunato.
    - Il fronte (cap) era già corretto, perché la triangolazione rispettava la `fillRule`: cambia quello che sta intorno.
- **Con bevel**: niente più bevel che segue un lato interno; la validazione non deve più tollerare incroci già presenti.

### Chiusura (`close`)

Un cerchio di raggio `s` che rotola **fuori** dalla forma: si riempie quello che il cerchio non raggiunge.

- **Silhouette.** Gli angoli rientranti di ogni layer diventano raccordi di raggio `s`: cap davanti, cap dietro e
  parete. Gli angoli sporgenti restano vivi e identici. Esempio: `close: 6` è un raccordo di 6 px a `maxWidth`, che
  scala con il disegno. Vale con e senza bevel.
- **Fessure e tacche più strette di `2s` si riempiono.** La lettera perde quella tacca, il disegno cambia. Spariscono
  anche i buchi più stretti di `2s`.
- **Parete.** Negli angoli rientranti c'è una superficie curva al posto dello spigolo, ombreggiata morbida come le altre
  curve dell'SVG (le normali si uniscono sotto i 40°, `SMOOTH_ANGLE_COS` in `extrude.js`).
- **Bevel negli angoli rientranti.**
    - Oggi: punta (miter), oppure la faccetta triangolare del taglio con il tratto piatto.
    - Dopo: un ventaglio continuo, con le bande del profilo che seguono l'arco. Spariscono le facce del taglio e le pieghe
      delle facce del bevel.
    - Il prezzo dell'"arco ovunque": dove corpo e braccio hanno spessori diversi, la larghezza del bevel passa dall'uno
      all'altro **lungo l'arco**, circa `1.57 · s` per un angolo retto. È la rampa di `BEVEL.md` §3.3, ma limitata
      all'arco.
- **Wireframe.**
    - Niente spigolo verticale negli angoli rientranti quando `s ≳ 6 × segmentLength` (con `cornerAngle` a 40° e la
      finestra di 4 segmenti, `CORNER_WINDOW_SEGMENTS`). Con `s` più piccolo resta una sola linea dentro l'arco.
    - Con bevel: le linee del bevel sono curve, e non ci sono più le linee del taglio.
- **Incastri tra layer.** Il materiale aggiunto nell'angolo può sporgere nel layer che vi si incastra: fino a
  `s · (√2 − 1) ≈ 0.41 s` per un angolo retto. Con `intersections` attivo possono comparire nuove linee d'intersezione.

### Apertura (`open`)

Un cerchio di raggio `s` che rotola **dentro** la forma: resta solo la zona che il cerchio riesce a raggiungere.

- **Le parti più sottili di `2s` spariscono del tutto.** Non si stringono: vengono tolte. Esempio: la T di `BEVEL.md`
  §8 (braccio largo 4 unità svg) con `s = 6` perde il braccio; con `s < 2` lo tiene intatto.
- **I ponti più sottili di `2s` si recidono.** La forma si spezza in pezzi separati, ognuno con il suo bevel pieno (con
  bevel è il limite di `BEVEL.md` §6 che si risolve, per esempio il ponte di `letter_r_fill`).
- **Buchi.** Se la parete tra un buco e l'esterno è più sottile di `2s`, viene tolta e il buco diventa una tacca.
- **Dettagli piccoli** in cui il cerchio non entra (puntini, serif, piccoli elementi) spariscono, a volte con la forma
  intera.
- **Gli angoli sporgenti si arrotondano con raggio `s`**, quelli rientranti restano vivi. È il cambio visivo più forte:
  la silhouette perde gli spigoli netti, quindi il look squadrato del modulo. Nel wireframe spariscono anche gli
  spigoli verticali sugli angoli sporgenti (stessa regola della chiusura).
- **Bevel sugli angoli sporgenti arrotondati.** Con `s > R` le bande seguono un arco di raggio `s − R`. Con `s ≤ R`
  l'arco interno si chiude in un angolo, e l'offset del bevel lo gestisce già.
- **Il compromesso, layer per layer.**
    - Con `s` abbastanza grande da recidere i ponti si perdono anche le parti sottili e gli spigoli.
    - Con `s` piccolo si salvano i dettagli, ma i ponti restano e l'unico effetto sono gli angoli arrotondati.
    - L'apertura non è selettiva: non sa tagliare "solo quel ponte". Per farlo servirebbe lo straight skeleton, scartato
      (`BEVEL.md` §2). Dove basta, correggere l'SVG resta la via più precisa.

### In generale

- **Apertura + chiusura insieme:** si arrotondano sia gli angoli concavi (raggio `close`) sia quelli convessi (raggio
  `open`).
- **Resize:** nessun salto. Tutto è in unità svg e si calcola una volta sola (cache).
- **Geometria:** ogni angolo arrotondato diventa un arco di qualche vertice. Con bevel va moltiplicato per i livelli del
  profilo e per i due lati. L'aumento è piccolo e va misurato.
- **`prepare` assente (il default):** l'impronta della geometria è identica a oggi. Lo è anche con
  `normalize: 'auto'` su path puliti e `close` e `open` a 0.

## 5. Piano di sviluppo (step 2)

Ogni fase si chiude con una verifica in Node, senza browser (`BEVEL.md` §8, memoria `move-3d-gpu-headless-render`).
mob-01 e rdp sono il banco di prova per i disegni reali. Per i casi che oggi non contengono (path che si
autointersecano, sottopath sovrapposti) serve un **SVG di test sintetico**.

0. **Baseline.** Impronta sha1 di `vertices` e `lines` su mob-01 e rdp, con più configurazioni: con e senza bevel, con
   e senza wireframe.
1. **`quantize.js`, `crossings.js`, `union.js`, `simplify.js`.** Casi sintetici:
    - due quadrati sovrapposti (area attesa);
    - un otto che si autointerseca;
    - due quadrati con un lato in comune (il lato sparisce);
    - un buco che tocca l'esterno;
    - anelli annidati;
    - stella a cinque punte disegnata con un solo path: con `evenodd` il pentagono centrale è un buco, con `nonzero` è
      pieno.

    Per ognuno si controllano area, orientamento, zero autoincroci, e che `hasCrossings` sia vero solo sui casi rotti.

2. **`offset.js`.**
    - Quadrato dilatato: area `a² + 4as + πs²`, entro la tolleranza dell'arco.
    - Quadrato eroso: lato `a − 2s`.
    - Un buco che sparisce.
    - Due forme che si fondono.
3. **`normalizeRings`, `closeRings`, `openRings` e il ritorno all'originale.**
    - Normalizzazione:
        - un path pulito torna identico (coordinate esatte);
        - i casi rotti della fase 1, passati per `triangulateContours`, danno gli stessi esterni e buchi attesi.
    - Chiusura:
        - L: l'angolo concavo diventa un arco di raggio `s`, i convessi restano invariati entro ε;
        - fessura `< 2s` chiusa, fessura `> 2s` intatta;
        - la T di `BEVEL.md` §8.
    - Apertura:
        - T con il braccio largo 4: tolto con `s = 6`, intatto entro ε con `s = 1.5`;
        - due blocchi uniti da un ponte: due anelli esterni quando `s` supera metà del ponte;
        - quadrato: gli angoli convessi diventano archi di raggio `s`, area `a² − (4 − π)s²`;
        - buco con la parete sottile che diventa una tacca;
        - forma intera che sparisce (output vuoto).
    - Apertura → chiusura sulla stessa forma.
4. **Integrazione** (§3):
    - prop e resolver;
    - normalizzazione in `svg-to-shapes.js`;
    - colla e `buildMesh`, anche per forme sparite o spezzate;
    - regola "arco ovunque" in `findJunctions`;
    - rinomina della scala del disegno;
    - doc.
5. **Verifica.**
    - **SVG di test sintetico** con path che si autointersecano, sottopath sovrapposti, `evenodd` e `nonzero`, con e senza
      bevel. Si controllano: pareti solo sul bordo vero, zero linee di wireframe interne, gli stessi esterni e buchi
      attesi.
    - **mob-01 e rdp** con `normalize: 'auto'`: impronta identica alla baseline se non ci sono incroci. Se ce ne sono,
      l'elenco delle forme normalizzate.
    - **mob-01 e rdp** con `close` 6 / 12, `open` 3 / 6 e `radius` 0 / 6 / 20:
        - con bevel: ogni gruppo ha il bevel, nessun vertice del contorno ridotto esce dalla forma, i livelli annidati
          hanno 0 incroci, attacchi e tagli contati prima e dopo (attesi in calo);
        - tempi di calcolo, al parsing e alla prima costruzione;
        - **report per layer**: per la chiusura fessure chiuse, buchi spariti e area aggiunta; per l'apertura area tolta,
          pezzi spezzati e forme sparite. Serve per scegliere dove attivarle.
    - Con `prepare` spento l'impronta è identica alla baseline.
6. **Render PNG headless** prima/dopo, ingranditi su `B2_block`, `sign`, `letter_r_fill`, `letter_p` e sull'SVG di
   test. Poi controllo nel browser sulle pagine mob-01-gpu e rdp-gpu.

## 6. Rischi

- **Robustezza dell'unione.** Lo snap rounding e i tratti collineari sovrapposti si gestiscono ripetendo la ricerca
  degli incroci. Con bevel, la sua validazione resta come rete di sicurezza.
- **Normalizzazione al parsing.** Quando è attiva tocca tutti gli SVG, non solo quelli con bevel. Per questo è spenta di
  default, e il valore consigliato per chi la attiva è `'auto'`: agisce solo dove `hasCrossings` trova incroci.
- **Passo dell'arco.** Senza il limite in angolo (§2.4) i vertici dell'arco diventano attacchi netti per il bevel.
- **Ponte reciso e poi ricucito.** Se `close` è grande rispetto al vuoto lasciato dall'apertura, la chiusura lo ricuce
  (§3, ordine).
- **Costo.** La normalizzazione costa una ricerca di incroci per forma, al parsing. Chiusura e apertura costano solo
  alla prima costruzione, poi vengono dalla cache insieme al bevel.

---

## 7. Implementazione (step 2)

Il piano di §5 è stato seguito per intero. Codice: `gpu/polygon/` (circa 1300 righe con i commenti, contro le 600–700
stimate: snap rounding e giunti concavi hanno chiesto più del previsto), `gpu/prepare.js`, le modifiche in
`svg-to-shapes.js`, `extrude.js`, `bevel-junctions.js`. La scala del disegno (`bevelScale`) ora si chiama
`drawingScale`.

### Scelte fatte strada facendo

- **Snap rounding con hot pixel** (`crossings.js`, `union.js`). Ripetere la ricerca degli incroci dopo l'arrotondamento
  (§2.3) non converge vicino a più rette quasi concorrenti: ogni arrotondamento crea un nuovo incrocio. Ogni punto di
  contatto è un _hot pixel_ (semi-aperto, `[h − ½, h + ½)`, coerente con `Math.round`) e ogni segmento che lo attraversa
  si spezza lì. Solo nelle celle intorno ai contatti, con chiavi numeriche: circa 3× più veloce. Al massimo 10 passate.
- **Archi tangenti** (`offset.js`). I vertici dell'arco stanno a `s / cos(passo / 2)`: ogni segmento dell'arco è tangente
  al cerchio. Tornando indietro di `s` ogni segmento ripassa per il vertice d'origine, quindi un offset andata e ritorno
  ridà l'angolo esatto, non uno smusso.
- **Giunti concavi: per il vertice e con il punto di miter** (`offset.js`). Solo il miter è veloce, ma lascia pezzi
  spuri quando una parte si riduce oltre il suo spessore (`U0_block`, isole erose; `U1_block` −9% di area con
  `open: 3`). Solo per il vertice (Clipper) lascia micro-zigzag: due copie quasi parallele si incrociano in un punto che
  l'arrotondamento sposta di `unità / svolta` lungo di esse. Si fanno entrambe le cose: il percorso passa per il
  vertice, e il punto di miter calcolato si aggiunge su tutte e due le copie, se ci cade sopra.
- **Ritorno all'originale** (`index.js`): un vertice a meno di `max(64 unità di griglia, 0.01 · s)` da un vertice
  d'origine ne riprende le coordinate esatte, e la semplificazione non lo toglie più. Dopo lo snap possono comparire
  punte a larghezza zero (`a → b → a`): si tolgono anche se protette.
- **Micro-lati scartati prima degli offset** (`dropShortEdges`, soglia `segmentLength · 10⁻³`, la stessa di
  `getWallRing`). Inkscape chiude spesso un path a un pelo dal punto di partenza: quel micro-lato ha una direzione
  casuale, e su una punta stretta diventa un piccolo anello letto come angolo concavo. `M2_block` con `close: 3`
  perdeva area per questo.
- **Arco ovunque** (`bevel-junctions.js`): una serie concava è un arco della chiusura, e non un attacco, se
  `lunghezza / svolta_interna ≥ 0.9 · close` (`CLOSE_ARC_RATIO`). `svolta_interna` è la svolta totale meno metà di quella
  del primo e dell'ultimo vertice, che appartiene ai lati fuori dall'arco.

### Verifica (§5, fasi 5–6)

Tutte in Node, con lo stesso harness di `BEVEL.md` §8.

- **Impronta**: con `prepare` spento identica alla baseline (mob-01 e rdp, bevel 0 / 6 / 20, con e senza wireframe).
  Identica anche con `normalize: 'auto'`: nessuna forma di mob-01 o rdp ha incroci.
- **SVG di test sintetico** (stella `evenodd` e `nonzero`, due quadrati sovrapposti, un otto, un anello `evenodd`, un
  buco attraversato da un terzo sottopath). Senza normalizzazione: cap su tutta la stella, pareti e bevel sui lati
  interni, due quadrati con le pareti incrociate, l'otto sparito, il terzo sottopath perso. Con `'auto'`: le forme che
  l'SVG disegna davvero (stella `evenodd` in 5 punte separate, stella `nonzero` piena, un solo contorno per i quadrati,
  l'otto in due triangoli); bevel su ogni gruppo. L'anello pulito resta identico.
- **mob-01 e rdp** con `close` 6 / 12, `open` 3 / 6, `close 3 + open 6`, `radius` 6 / 20 (bevel 0: impronta e mesh):
    - ogni gruppo ha il bevel, nessun vertice del contorno ridotto esce dalla forma, 0 incroci tra i livelli del profilo;
    - attacchi attivi: senza preparazione 180 (mob-01) e 169–183 (rdp); con `close` 0 (gli angoli concavi sono tutti
      archi); con `open` 3 / 6 in calo (138 / 71 e 93 / 60 con `radius: 6`). Tagli in calo allo stesso modo;
    - senza la regola "arco ovunque", con `close: 6` gli archi diventerebbero 40–70 attacchi;
    - nessun incrocio nei risultati di chiusura e apertura.
- **Tempi** (Node, tutto l'SVG, solo `openRings` / `closeRings`): una chiusura o un'apertura 0.12–0.17 s, entrambe
  0.25–0.32 s, solo alla prima costruzione. Vertici della scena +5–20%.
- **Ottimizzazioni dell'unione** (dicembre 2026): −40% circa sul tempo, risultato identico vertice per vertice (impronta
  degli anelli su rdp e mob-01 con cinque coppie `open` / `close` e con `normalize`). In ordine di peso:
    - **winding per propagazione** (`getWindings` in `union.js`): un raggio per parte connessa del grafo invece di uno
      per lato, poi il winding passa da un nodo all'altro girando attorno ai lati in ordine angolare. Ogni lato è
      scritto da un nodo e controllato dall'altro: se non tornano (grafo non planare, un incrocio rimasto dopo
      `MAX_PASSES`) si torna a un raggio per lato. Su rdp e mob-01 non succede mai; forzato, dà lo stesso risultato;
    - **chiavi numeriche** al posto delle stringhe per nodi e lati del grafo (`mergeEdges`) e per le celle dello snap
      (`index.js`); i nodi del grafo si calcolano una volta sola;
    - **ricerca delle coppie** (`forEachCandidatePair`): dal secondo passaggio solo le coppie con un segmento nato
      dal passaggio prima, e solo le celle che ne contengono uno; nelle celle affollate (più di 16 segmenti: i passi
      corti degli archi, l'80% dei confronti) uno sweep lungo x al posto del confronto tutti contro tutti;
    - meno allocazioni negli hot pixel (`isThroughPixel`, `getHotPixelSplits`).

    Dal profilo, dopo: ricerca delle coppie ~25%, hot pixel ~15%, grafo ~12%.

- **Semplificazione tra i due offset** (dicembre 2026, `simplifyGridRings` in `polygon/index.js`): un altro −15% circa
  (apertura o chiusura da sole 0–17%, entrambe 12–21%). L'unione lascia sul contorno ogni punto di taglio, anche quelli
  allineati, e il secondo offset ne faceva una copia ciascuno. Questa **cambia il risultato**, di poco. Rispetto a
  prima, su rdp e mob-01 con sei coppie `open` / `close`: nessun cambio nel numero di anelli, scarto massimo tra i due
  contorni 0.05 px, area invariata, vertici −4…−13%. I vertici dell'SVG ripresi esatti crescono quasi ovunque (+1…7%),
  calano dell'1–2% con la sola chiusura: spariscono vertici allineati dell'originale (entro 2 unità di griglia dalla
  retta dei vicini), invisibile. Bevel sulle forme preparate: stessi gruppi, nessuno senza bevel, 0 incroci tra livelli.
- **Provato e scartato: unire le due dilatazioni** quando `open` e `close` sono entrambe attive (`−a`, `+(a + c)`, `−c`:
  tre unioni invece di quattro). La forma è la stessa (scarto ≤ 0.1 px, nessun cambio di topologia) ma non è più
  veloce: da sola è più lenta del 5–15%, perché l'offset più grande si sovrappone di più a sé stesso e l'unione ha
  più incroci da risolvere; con la semplificazione in mezzo arriva a −9%, contro il −18% dei due passi separati con la
  stessa semplificazione.
- **Report per layer** (variazione d'area, pezzi, buchi; px a `maxWidth`): serve a scegliere dove attivarle.
    - `close: 6`: quasi ovunque < 1% (fessure e buchi stretti riempiti: `M3_block` 4 → 2 buchi, `letter_r_fill`
      8 → 3). Eccezione: `sign` (testo minuto) +17%, quasi tutto riempito.
    - `open: 3`: perlopiù −0…−2%, le parti sottili si staccano (`B2_block` 1 → 4 pezzi), i buchi piccoli si aprono.
    - `open: 6`: distruttivo sui tratti fini: `sign` −28%, `letter_r_pieces` −14%, `O_block` e `M2_block` perdono pezzi
      interi.
- **Render PNG** prima / dopo (`B2_block`, `sign`, `letter_r_fill`, `letter_p`, SVG di test): coerenti con il report.
  Manca il controllo nel browser.

### Limiti noti

- **Apertura, archi circoscritti**: un arco tangente è appena fuori dal cerchio, quindi dopo un'apertura qualche vertice
  esce dalla forma d'origine al massimo di ~0.004 · `s` (0.02 px con `open: 6`). Invisibile, e il bevel lavora sulla
  forma preparata.
- **`normalize: true` su forme pulite**: la griglia scarta i micro-lati sotto l'unità di griglia, quindi qualche forma
  cambia di un'inezia (5 forme tra mob-01 e rdp). Per questo il valore consigliato è `'auto'`.
- **Apertura seguita da chiusura**: un ponte reciso dall'apertura viene ricucito se `close` è grande rispetto al vuoto
  lasciato (§3).
