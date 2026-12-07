# Deformazioni: bend

Una deformazione dei solidi: **bend**, la lastra si avvolge su un cilindro, oppure su una sfera
(`direction: 'both'`, §11). Vincoli di sempre: nessuna dipendenza,
ogni trucco isolato in un modulo con il suo header, geometria identica a oggi quando la funzione è spenta.

Il piano iniziale prevedeva anche il **twist** (i solidi ruotano attorno a un asse lungo la profondità): implementato,
provato nel browser e tolto (§10).

**Decisioni prese con l'utente:**

- **Bend ereditato.** Un `bend` su un nodo piega il nodo e tutti i suoi discendenti come un unico spazio: un disegno
  composto da più layer si curva in modo coerente, i figli spostati in Z restano concentrici.
- **Nessuna prop globale.** `bend` è una prop dei nodi, non del componente: per tutto il disegno si mette sul nodo di
  root (`withRootProps`). Un valore globale sarebbe stato ridondante.
- **Ereditarietà in versione leggera.** A ogni discendente arriva solo il suo spostamento rispetto al proprietario del
  bend, non una matrice: esatto per i figli che si spostano, approssimato per quelli che ruotano (§4). La versione
  completa, con le matrici, si fa solo se l'approssimazione si vede sui disegni veri (§6, fase eventuale).
- **Animato con l'orbit.** Ha un `range`, come la rotazione dei nodi: `angle + range × delta / factor`. Dopo
  l'estrazione della libreria (`README.md` di questa cartella, §4) la formula è di Move3DGPU
  (`component/common/move-3d-gpu/utils.js`): la libreria legge l'angolo del frame da `NodeValues.bend` e riceve
  `angoloMax` (§3) da `getMaxBendAngle`. Un'altra interazione dà a `range` il significato che vuole.
- **Collisioni a carico dello schema.** Un nodo piegato può entrare in un nodo vicino, come oggi con le rotazioni: lo
  evita chi scrive lo schema, oppure lo si mostra con `wireframe.intersections`.
- **Completamente opzionale.** Spento di default. Senza `bend` nessun taglio della mesh e impronta identica.
- **Solo bend.** Il twist si integrava male con questi disegni (§10): tolto, il bend resta da provare e rifinire.

Stato: **implementato**, versione leggera dell'ereditarietà. Scelte prese durante lo sviluppo: §9. Misure: §7. Da
decidere dopo le prove nel browser: se la versione leggera basta (§7, _Ereditarietà_).

---

## 1. Idea di fondo

Il bend dipende da **una sola coordinata**: la distanza `s` dalla linea d'origine lungo `direction`. Servono quindi
vertici su piani `s = costante` (sferico: `s` è la distanza dal punto d'origine, servono vertici in x e in y, §11). Da
qui due pezzi:

1. **Taglio della mesh (CPU, una volta).** I triangoli già costruiti da `buildMesh` vengono tagliati con una famiglia
   di piani paralleli. Oggi i vertici mancano: le pareti sono un solo quad in profondità, i cap vengono
   dall'ear-clipping (triangoli lunghi da un capo all'altro della forma).
2. **Deformazione nel vertex shader (ogni frame).** Posizione e normale si calcolano con una formula chiusa da pochi
   parametri per nodo. Cambiare l'angolo non ricostruisce nulla: per questo l'animazione costa poco.

Il taglio è un passo **dopo** bevel, `prepare` e triangolazione: nessuno dei tre cambia. Il bend è quasi rigido a
livello locale, quindi il bevel resta quello costruito in piano.

---

## 2. Prop

### `bend` (per nodo, ereditato dai discendenti)

```js
bend: {
    angle: 40,               // gradi di curvatura su tutta la larghezza di riferimento; 0 = spento
    range: 0,                // gradi aggiunti con l'orbit
    direction: 'horizontal', // 'horizontal' | 'vertical' | gradi | 'both' (sfera, §11)
    origin: 'center',        // linea ferma: vocabolario di `anchorPoint`, oppure { x: 0..1, y: 0..1 }
    max: 360,                // limite del valore animato (gradi, al massimo 360)
    step: 3,                 // gradi tra due piani di taglio
}
```

- **Ampiezza come angolo, non come raggio.** `angle` è la curvatura totale sulla lunghezza `L` del box di riferimento
  lungo `direction`: il raggio è `R = L / angle`. Un angolo non dipende dalla scala: stessa forma a ogni larghezza
  dello schermo, senza px da convertire.
- **Box di riferimento**: nodo più discendenti, a riposo e non deformato. Lo stesso di `anchorPoint`.
- **`direction`**: la direzione lungo cui la forma si curva. `'horizontal'` = etichetta di una lattina (cilindro con
  asse verticale), `'vertical'` = foglio che si arrotola dall'alto. Un numero è l'angolo in gradi rispetto
  all'orizzontale (curvatura in diagonale).
- **`origin`**: di questo punto conta solo la posizione lungo `direction`. Individua la linea che non si muove.
  `'center'` piega in modo simmetrico, `'left'` tiene fermo il bordo sinistro e arrotola il resto.
- **Segno**: positivo ⇒ i bordi vanno indietro (convesso verso chi guarda). Negativo ⇒ i bordi vengono avanti.
- **Limite**: 360° è il cilindro chiuso. Oltre, la forma si sovrapporrebbe a sé stessa.

### Valore animato

```
valore = clamp(angle + range × delta / factor, −max, +max)
```

`max` serve anche al taglio (§3): di default `xLimit` / `yLimit` non limitano `delta`, quindi senza `max` l'angolo
massimo non sarebbe noto.

### Ereditarietà

- Il **proprietario** del bend di un nodo è il primo tra sé stesso e gli antenati con un `bend` attivo (`angle` o
  `range` diverso da 0).
- **`bend: false`** esclude il nodo e il suo sottoalbero dal bend ereditato: restano piatti, con la loro animazione.
  Un discendente con un suo `bend` ne diventa proprietario. Serve per i fondali che con l'orbit vanno oltre l'asse
  del cilindro (z sotto `−R` nello spazio del proprietario) e si ribalterebbero.
- Un discendente con un suo `bend` **sostituisce** quello ereditato per sé e per il suo sottoalbero. I bend non si
  sommano (§8).
- Nessuna prop del componente: per tutto il disegno il bend va sul nodo di root. Nella prima versione il `bend` del
  componente piegava la scena: tolto, il root fa lo stesso con un solo modo di scriverlo.

---

## 3. Taglio della mesh

Modulo `gpu/deform/slice.js`, geometria pura.

- Ingresso: triangoli non indicizzati (10 float per vertice) e una famiglia di piani: normale + elenco di quote
  ordinate.
- Ogni triangolo viene diviso nelle fasce che attraversa. Ogni pezzo è un poligono convesso (3–5 lati), triangolato a
  ventaglio. Posizione, normale e colore dei nuovi vertici sono interpolati lungo il lato tagliato.
- **Niente crepe**: un lato condiviso da due triangoli incontra gli stessi piani negli stessi punti. Il punto si calcola
  sempre dall'estremo con quota minore verso l'altro, così i due triangoli ottengono gli stessi float.
- Stessa cosa per i **segmenti del wireframe** (7 float): i contorni si curvano con la superficie.
- Cap, fasce del bevel e pareti passano tutti dallo stesso taglio, senza casi speciali.

### Quali piani

- Normale: `direction` (nel piano XY). Passo: `L × step / angoloMax`, a partire dalla linea d'origine, in unità SVG
  (non dipende dalla scala).
- `angoloMax = min(max, |angle| + |range| × deltaMax / factor)`, con `deltaMax = hypot(xLimit, yLimit)`. La mesh si
  taglia **una volta** per l'angolo più grande raggiungibile. È la `getMaxBendAngle` che Move3DGPU passa a
  `buildSceneMesh`; senza, la libreria usa `getStaticMaxBendAngle` (`min(max, |angle|)`, bend fermo).
- I piani sono definiti nello spazio del proprietario. I figli condividono le coordinate dell'SVG, quindi i loro tagli
  cadono sugli stessi piani. Un figlio spostato con `offsetX` / `offsetY` ha i tagli fuori allineamento: non è un
  errore, i piani sono solo densità di campionamento.

### Dove entra nel flusso

Dopo `buildMesh` (`gpu/extrude.js`), in `buildSceneMesh` (`scene/mesh.js`): `sliceMesh` (`gpu/deform/mesh.js`) ripassa la
mesh forma per forma, taglia solo le forme dei nodi piegati e ricostruisce i range dei nodi e la divisione delle linee
(con depth test / `xray`). `buildMesh` registra soltanto dove inizia e finisce ogni forma (`shapes`), la sua geometria
non cambia. I `bounds` restano quelli della forma in piano (§5). Senza bend `sliceMesh` non viene chiamata.

Il taglio scrive direttamente in buffer tipizzati che crescono (`gpu/deform/float-buffer.js`), senza allocazioni per
triangolo; le forme dei nodi non piegati sono copiate in blocco (§9, _Costo del taglio_).

Le cache di bevel e `prepare` non sono coinvolte: il taglio lavora sul loro risultato.

---

## 4. Deformazione nello shader

Una funzione WGSL condivisa (`deformVertex`), usata da `vertexMain`, `shadowVertexMain` e `lineVertexMain` (i due
estremi di ogni segmento):

```
mondo = models[nodo] × ( bend( locale + scarto ) − scarto )
```

- `locale`: il vertice com'è oggi (`xy × scala`, `z` in px).
- `scarto`: lo spostamento del nodo rispetto al proprietario del bend, cioè la somma di `offsetX`, `offsetY` e Z
  (`depth` animata + `initialDepth`) lungo l'albero, dal proprietario al nodo. Tre numeri per nodo, aggiornati a ogni
  frame perché la Z cambia con l'orbit. Per il proprietario vale zero.
- `bend`: il vertice viene portato nello spazio del proprietario (`+ scarto`), piegato con i parametri del proprietario
  (box, linea d'origine, `direction`, curvatura) e riportato nello spazio del nodo (`− scarto`).
- Senza bend: il percorso di oggi, `models[nodo] × locale`.

**Cosa è esatto e cosa no:**

- **Figli che si spostano soltanto** (Z, `offsetX` / `offsetY`): esatto. `models[nodo]` è quella del proprietario più
  lo scarto, quindi il risultato è `models[proprietario] × bend(...)`: tutto il sottoalbero piegato come un unico
  spazio, con la Z del figlio che entra nel raggio (figli **concentrici**).
- **Figli che ruotano** (`rotate` + `anchorPoint` + `range`): approssimato. La rotazione avviene **dopo** il bend,
  attorno al perno calcolato sul box in piano: il perno non segue la superficie curva, quindi il pezzo si scosta dalla
  posizione "giusta". L'errore cresce con la curvatura nel punto del perno e con l'angolo di rotazione; è nullo a
  riposo se la rotazione a riposo è nulla.
- **Rotazione del proprietario**: avviene dopo il bend, il blocco già curvo ruota attorno al suo perno in piano. È il
  comportamento voluto, non un'approssimazione.

La versione completa sostituirebbe lo scarto con una matrice per nodo (trasformazione dal nodo al proprietario,
rotazioni comprese) e applicherebbe `models[proprietario]` invece di `models[nodo]`: le rotazioni dei figli
avverrebbero nello spazio piano, prima del bend. Costa una matrice in più per nodo e un secondo modo di comporre le
pose; si valuta solo dopo le prove nel browser (§6).

### Formule

`s` = distanza con segno dalla linea d'origine lungo `direction` (px), `κ = angolo / L` (curvatura, rad/px),
`φ = κ × s`:

```
s' = s × sinc(φ) + z × sin(φ)
z' = z × cos(φ) − s × sin(φ/2) × sinc(φ/2)
n' = rot(φ) × ( n.s / (1 + κ × z) ,  n.perp ,  n.z )
```

- Le normali sono l'inversa trasposta dello jacobiano: **esatte** su pareti, cap e fasce del bevel, non
  un'approssimazione. Vanno normalizzate nel fragment shader come oggi.
- La forma con `sinc` non divide per la curvatura: con `angolo = 0` restituisce il vertice invariato, senza rami.
- La lunghezza si conserva sul piano `z = 0` del proprietario (la sua faccia frontale). Dietro, il materiale si
  comprime (bend positivo) o si allarga (negativo).

### Dati per nodo

Uno storage buffer accanto a `models` e `materials` (binding 5), scritto a ogni frame dell'orbit insieme a `models`.
8 float per nodo (`DEFORM_FLOATS` in `gpu/deform/point.js`, struct `Deform` dello shader):

- `bendLine`: punto d'origine xy e `direction` (spazio del proprietario), già copiati dal proprietario su ogni
  discendente (nessun indice da seguire nello shader). `direction = (0, 0)`: sferico (§11);
- `bendOffset`: lo scarto xyz e la curvatura `κ` (0 = nessun bend).

`localPosition` (usata dall'iridescenza) resta quella non deformata: il disegno del film segue la superficie.

---

## 5. Cosa cambia nel resto

| Parte                                 | Cambia? | Come                                                                                                |
| ------------------------------------- | ------- | --------------------------------------------------------------------------------------------------- |
| Bevel, `prepare`, triangolazione      | no      | il taglio lavora sul loro risultato                                                                 |
| Dimensione del disegno (`fitWidth`)   | no      | usa il `viewBox`, non i bounds                                                                      |
| Perno delle rotazioni (`anchorPoint`) | no      | resta sul box in piano                                                                              |
| Linee d'intersezione                  | no      | sono calcolate sullo schermo                                                                        |
| Ombre                                 | sì      | stessa deformazione nel passaggio delle ombre; il volume della luce deve contenere la forma piegata |
| Ordine del vetro                      | sì      | il centro del nodo va piegato prima dell'ordinamento                                                |
| Wireframe                             | sì      | segmenti tagliati e piegati come i solidi                                                           |
| Ricostruzione                         | sì      | `bend` è una prop di geometria (il taglio dipende da `step`, `max`, `range`)                        |

Per ordine del vetro e volume delle ombre serve il bend **anche in JS**: un gemello di `deformVertex` in
`gpu/deform/point.js`, applicato a pochi punti per nodo (centro, campioni del box), con lo stesso scarto. Lo stesso
gemello serve alla verifica (§7). Due forme: `deformInto` (senza allocazioni, per i punti di ogni frame) e
`deformPoint` (con array, per le verifiche).

Un nodo **non piegato** fa in JS le stesse operazioni di una scena senza bend (angoli esatti del box per le ombre,
stessa espressione per il centro del vetro): anche volume della luce e ordine del vetro restano identici, non solo la
mesh.

---

## 6. Piano di sviluppo

Struttura:

```
gpu/deform/
    slice.js         taglio di triangoli e segmenti con piani paralleli
    planes.js        quote dei piani
    float-buffer.js  buffer di float che cresce, uscita del taglio
    mesh.js          taglio della mesh forma per forma
    point.js         gemello JS del bend per punti e normali
    index.js         risoluzione della prop, proprietari del bend, dati per nodo
```

Fasi, tutte fatte (la fase eventuale no, da decidere con le misure di §7):

1. **`slice.js`.** Taglio di triangoli e segmenti. Test in Node su mesh sintetiche e su rdp / mob-01: area conservata,
   lati condivisi con punti identici, nessun triangolo degenere, ingresso restituito invariato senza piani.
2. **Prop.** `Svg3DBend` in `type.d.ts`, risoluzione con default e limiti in `gpu/deform/index.js` (sul modello di
   `resolveBevel` in `gpu/materials.js`), proprietari del bend lungo l'albero.
3. **Bend su un nodo solo.** Piani lungo `direction`, `deformVertex` nello shader (solidi, ombre, linee), box e linea
   d'origine, valore animato in `moveNodes`.
4. **Bend ereditato, versione leggera.** Proprietario lungo l'albero, parametri del proprietario copiati sui
   discendenti, scarto per nodo aggiornato a ogni frame.
5. **Contorno.** Gemello JS: centro piegato per l'ordine del vetro, volume delle ombre.
6. **Verifica** (§7).
7. **Doc.** Paragrafo nel README di Move3DGPU (§11), `NEXT_STEP.md`, variante di test in rdp-gpu e mob-01-gpu.

**Fase eventuale: bend ereditato completo.** Solo se nelle prove i figli ruotati si staccano in modo visibile dalla
superficie curva. Una matrice per nodo al posto dello scarto (§4), composta dal proprietario al nodo lungo l'albero
senza invertire matrici. Taglio e gemello JS restano validi; cambiano i dati per nodo e la riga finale dello shader.

---

## 7. Verifica

Con l'attrezzatura già usata per bevel e `prepare` (Node, `webgpu` + linkedom + esbuild), script fuori dal repo, su
rdp e mob-01.

- **Impronta**: identica alla baseline senza `bend` (rdp, mob-01; semplice, wire, bevel + wire), dopo ogni modifica
  (anche dopo la rimozione del twist).
- **Taglio**: area conservata, 0 lati aperti in più. Segmenti del wireframe: punti di taglio identici a quelli dei
  triangoli (0 su 184 mancati). Nessun triangolo degenere creato da triangoli non degeneri.
- **Formule** (gemello JS): bend di 360° ⇒ bordi a 1e-13 px, diametro `L / π` esatto; normali contro differenze
  finite: scarto massimo dalla perpendicolare 5e-9°, su 2000 casi casuali.
- **Shader contro gemello**: `deformVertex` del WGSL eseguito in un compute shader (Dawn) su 4096 punti casuali, con
  scarto: differenza massima 2e-4 px su posizioni fino a ~400 px (float32), normali entro 3e-5°.
- **`angle = 0` con `range`**: a riposo il percorso del bend non viene eseguito (`κ = 0`); i pixel diversi dal render
  senza bend vengono solo dalla nuova triangolazione (36 pixel su cuciture sottili).
- **Ereditarietà** (bend su tutto il disegno, posa a `delta` massimo, `factor: 20`): distanza massima tra versione
  leggera e completa (calcolata in JS).

    | Caso                                | 60° rdp | 60° mob-01 | 120° rdp | 120° mob-01 |
    | ----------------------------------- | ------- | ---------- | -------- | ----------- |
    | figli che si spostano soltanto      | 0 px    | 0 px       | 0 px     | 0 px        |
    | rotazioni dello schema, orizzontale | 97 px   | 115 px     | 201 px   | 229 px      |
    | rotazioni dello schema, verticale   | 93 px   | 109 px     | 183 px   | 221 px      |

    Con soli spostamenti la versione leggera è esatta. Con le rotazioni la differenza è grande in px, ma non è uno
    strappo: ogni pezzo resta rigido e ruota attorno al suo perno in piano dopo il bend, invece di ruotare in piano e
    poi piegarsi. Nel render affiancato (90°) le due scene sono entrambe coerenti, con i pezzi più lontani dal centro
    in posizioni diverse. Se la differenza conta va deciso guardando l'animazione nel browser.

- **Costo** (bevel + wire, `angle: 90`, vertici rispetto alla scena senza bend; base: rdp 350k vertici, mob-01 407k,
  ~70–80 ms di costruzione in Node, mediana di 5):

    | Caso               | step 3   | step 5 | step 10 |
    | ------------------ | -------- | ------ | ------- |
    | bend su ogni layer | 1.6–1.7× | 1.4×   | 1.2×    |
    | bend sul root      | 1.26×    | 1.15×  | 1.08×   |

    Costruzione con il bend sul root: +10–30 ms (`'horizontal'`), +40–65 ms (`'both'`); su ogni layer +10–45 ms.
    Sferico: §11.

---

## 8. Rischi e limiti

**Rischi:**

- **Numero di vertici.** I triangoli lunghi dei cap attraversano molte fasce. Con `range` attivo e `xLimit` / `yLimit`
  di default, il taglio è dimensionato su `max`: conviene abbassare `max` al valore che serve davvero.
- **Raggio più piccolo dello spessore.** Con bend positivo, ciò che sta dietro il piano `z = 0` del proprietario a più
  di `R` si rovescia (`1 + κ × z` cambia segno). Un warning in console lo segnala alla costruzione.
- **Bend negativo e camera.** I bordi vengono avanti fino a `R × (1 − cos)`: con `perspective` bassa possono superare
  il piano vicino della camera.
- **Volume delle ombre.** Se non contiene la forma piegata, le ombre vengono tagliate (per questo i nodi piegati sono
  campionati su una griglia, §9).

**Limiti noti (fuori da questa versione):**

- Figli che ruotano dentro un bend ereditato: la rotazione avviene dopo il bend, attorno al perno in piano (§4,
  misure in §7).
- **Pixel di differenza a riposo.** Con `range` attivo e angolo a riposo 0 la mesh è comunque tagliata: la scena ferma
  differisce da quella senza bend per pochi pixel lungo le nuove diagonali (§7).
- Il warning del raggio (`bend radius ... the solid turns inside out`) usa lo spessore del nodo: su layer con
  `extrude` enormi (es. `letter_d` a 2000 px nello schema base di rdp) scatta anche dove la parte rovesciata non si
  vede.
  Non considera la profondità animata: un nodo che con l'orbit va oltre l'asse si ribalta senza warning (rimedio:
  `bend: false`, §2).
- Bend annidati: il più interno sostituisce quello ereditato, non si sommano.
- Bend lungo una curva qualsiasi o con curvatura variabile; sfera con curvature diverse in x e y (ellissoide).
- Sferico: oltre 180° dall'origine (agli angoli del box) la forma supera il polo opposto e si sovrappone (§11).

---

## 9. Scelte dell'implementazione

Decise durante lo sviluppo, con il motivo e la misura.

**Taglio dopo `buildMesh`, non dentro.** `sliceMesh` (`gpu/deform/mesh.js`) lavora sulla mesh finita, forma per forma.
`buildMesh` resta com'era (registra solo i range delle forme): l'impronta senza bend è identica per costruzione, e
bevel, `prepare`, linee `xray` non sanno nulla della deformazione.

**Ombre e vetro.** Il gemello JS (`gpu/deform/point.js`) piega il centro dei nodi di vetro prima dell'ordinamento
(`sortTransparentNodes`) e campiona i nodi piegati che proiettano ombra su una griglia in XY (9 punti per asse, gli
estremi di un arco possono cadere dentro il box) invece degli 8 angoli del box, per il volume della luce
(`computeShadowProjection`).

**Pagine di test.** In rdp-gpu e mob-01-gpu il bend è su tutte le varianti, con la label invariata (anche
_Color/Shadow_, che senza bevel costa di più: 3.2× i vertici con la sfera, `NEXT_STEP.md`). `*_with_bend`
(`data-deform.js`) aggiunge il bend sul nodo di root (`withRootProps`, `max: 120`; `angle` e `range` regolati nel
browser) e gli override per layer (`withLayerProps`); rdp con `'horizontal'`, mob-01 con `direction: 'both'`. La
variante dedicata _Color/Wire/Correction/Bend_ è stata tolta dopo la prova.

- rdp: `letter_d` a `extrude: 200` (era 2000, si rovesciava dietro l'asse).
- mob-01: nessun override. `U0_block` aveva `bend: false` quando era un fondale a `depth: -1200` / `extrude: 500`
  (all'orbit massimo andava a z −1847..−2347, oltre il raggio di ~970 px a 117°); nello schema di oggi è figlio di
  `U1_block` con `depth: -200` / `extrude: 100`, resta dentro il raggio e si piega con il resto.

**Costo del taglio.** La prima versione accumulava i float in `number[]` e allocava per ogni triangolo (array degli
angoli, punti del contorno, un `filter` per fascia): su mob-01 (bevel + wire, sferico, config della pagina) il taglio
costava ~360 ms su ~440 ms di costruzione. Ora scrive in buffer tipizzati (`float-buffer.js`), il contorno del
triangolo tagliato sta in array riusati, le forme non piegate sono copiate con un `set`: ~70 ms di taglio (~150 ms di
costruzione, 80 senza bend). Il risultato tra le due famiglie del bend sferico resta in float64, come prima con
`number[]`: vertici e linee **identici bit per bit** alla prima versione (hash dei buffer, rdp e mob-01, cilindro,
sfera, bend per layer, `xray` / `hidden`).

**Gemello JS a ogni frame.** `deformInto` non alloca e calcola ogni seno una volta (`sinc` dai seni già calcolati),
la distanza radiale solo per la sfera: stessi float di prima, costo CPU delle ombre con bend −30–40% (mob-01 0.28 →
0.20 ms per frame, rdp 0.10 → 0.06). Quel che resta sono i 162 punti per nodo della griglia (§9, _Ombre e vetro_).

**Una ricostruzione per cambio di variante.** I watcher delle prop di geometria accodano la stessa funzione con
`MobCore.useNextLoop`, che la esegue una volta sola anche se cambiano più prop insieme.

### Dove sta il codice

| File                         | Cosa fa                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------- |
| `gpu/deform/slice.js`        | Taglio di triangoli e segmenti con una famiglia di piani paralleli, senza crepe.                |
| `gpu/deform/planes.js`       | Quote dei piani, a passo costante dalla linea d'origine.                                        |
| `gpu/deform/float-buffer.js` | Buffer di float che cresce: uscita del taglio (float32), risultato intermedio (float64).        |
| `gpu/deform/mesh.js`         | `sliceMesh`: taglio forma per forma (una o due famiglie di piani), range e linee ricostruiti.   |
| `gpu/deform/point.js`        | Gemello JS di `deformVertex` (`deformInto`, `deformPoint`), layout degli 8 float per nodo.      |
| `gpu/deform/index.js`        | Risoluzione della prop, valore animato, proprietari e box, `getDeformSetup`, `computeDeforms`.  |
| `gpu/shader.js`              | `deformVertex` (solidi, ombre, linee), storage buffer `deforms` al binding 5.                   |
| `gpu/extrude.js`             | Solo i range delle forme (`shapes`, tipo `ShapeRange`) e il numero di float di vertici e linee. |

---

## 10. Twist: provato e tolto

Il twist (i solidi ruotano attorno a un asse lungo la profondità) è stato implementato con lo stesso impianto del
bend, provato nel browser su rdp e mob-01 e tolto: in questo contesto risultava una forzatura, mentre il bend aggiunge
una curvatura coerente con il modulo. Cosa si era imparato, se un giorno tornasse:

- **Per solido**: `θ = k × z`, fronte fermo, retro ruotato di `angle` sullo spessore del nodo. Formula della normale:
  `n' = (rot(θ) n.xy, n.z − k (n.xy · q⊥))`, `q` rispetto al perno.
- **Ordine delle forme**: la `z` dei vertici contiene lo scostamento dell'ordine di disegno (0.02 px per forma); con
  `θ = k × z` le forme di un layer si staccavano fino a ~1 px. Risolto scrivendo l'ordine nella parte frazionaria
  dell'indice del nodo (`nodo + ordine / 2048`) e calcolando il twist sulla `z` geometrica.
- **Griglia sulle pareti**: tra due piani `z = costante` una parete dritta lunga `L` è una superficie rigata, i due
  triangoli la mancano di `L × Δθ / 4`: z-fighting a dente di sega sulle pareti lunghe. Servivano piani anche lungo X
  e Y (tolleranza 0.5 px, cap esclusi perché girano in modo rigido). Costo con twist di 90° su tutti i layer: ~8× i
  vertici a step 5, ~2 s di costruzione.
- **Ereditato**: un solo asse per l'albero, angolo sulla profondità dell'albero a riposo. Sui disegni veri la
  profondità è dominata dal solido più spesso (`letter_d` a 2000 px): i layer sottili quasi non ruotavano. Con una
  chiave `length` (gradi ogni `length` px) l'albero si torceva a spirale con l'orbit, ma l'effetto restava estraneo al
  disegno.
- **Limite**: pareti complanari sovrapposte nello stesso layer sfarfallano (triangolazioni diverse della stessa
  superficie ritorta).

---

## 11. Bend sferico (`direction: 'both'`)

Aggiunto dopo le prove nel browser del cilindro, come opzione: la forma si curva in orizzontale e in verticale, tutti
i bordi vanno indietro (o avanti) come su una calotta. Resta fermo solo il punto `origin`.

**Formula.** È quella del cilindro lungo la direzione **radiale**: `s = |p.xy − origine|` (distanza dal punto
d'origine), direzione `(p.xy − origine) / s`, `φ = κ × s`. Ogni retta che passa per l'origine diventa un meridiano
della sfera di raggio `R = 1 / κ` (centro a `−R` dietro l'origine), la distanza dall'origine si conserva lungo il
meridiano (sul piano `z = 0`). Le circonferenze attorno all'origine passano da raggio `s` a `(R + z) × sin φ`: sono
scalate di `(1 + κ z) × sinc(φ)`, e questo cambia solo la componente tangenziale della normale:

```
n' = rot(φ) × ( n.s / (1 + κ × z) ,  n.t / ((1 + κ × z) × sinc(φ)) ,  n.z )
```

Vicino all'origine (`s → 0`) la direzione radiale non è definita, ma lì `φ = 0` e posizione e normale non ne
dipendono: si usa `(1, 0)` sotto 1e-6 px, senza salti.

**Dati per nodo.** Nessun float in più: `direction = (0, 0)` nel buffer vuol dire sferico (un cilindro ha sempre una
direzione unitaria). Shader e gemello JS scelgono la direzione radiale con un `select`, il cilindro resta identico.

**Lunghezza di riferimento: il lato più lungo del box.** `κ = angle / L` con `L = max(larghezza, altezza)`: su un
disegno largo il profilo orizzontale è quello di `'horizontal'` con lo stesso `angle`, passare da uno all'altro
aggiunge solo la curvatura verticale. Su un disegno alto vale lo stesso con `'vertical'`.

**Limite: il polo opposto.** Gli angoli del box sono più lontani dall'origine dei lati: a `φ = 180°` un'intera
circonferenza finisce nel polo dietro la sfera, oltre la forma si sovrappone. Alla costruzione, se
`angoloMax × distanza dell'angolo più lontano / L > 180°`, un warning in console (`spherical bend ... reaches ...°`).
Con `origin: 'center'` su un box quadrato succede da ~255°; su rdp e mob-01, con `max: 120`, non scatta.

**Taglio: griglia x / y.** Il bend sferico dipende da x e da y, un taglio solo radiale (anelli) non basta: anche i
raggi diventano archi. Due famiglie di piani con lo stesso passo del cilindro (`L × step / angoloMax`), prima lungo x
e poi lungo y; la seconda taglia il risultato della prima (`sliceMesh`, `NodeSlicing` = elenco di famiglie). Niente
crepe nemmeno così: un lato condiviso viene diviso negli stessi pezzi da entrambe le parti, e i pezzi vengono tagliati
di nuovo con gli stessi float. La diagonale di una cella gira al massimo di `step × √2` (4.2° con `step: 3`). Una
griglia polare (anelli + raggi) avrebbe meno celle vicino all'origine ma piani non paralleli: non vale un secondo tipo
di taglio.

**Verifica** (Node, script fuori dal repo):

- Impronta identica alla baseline senza `bend`; cilindro invariato (stessi controlli di §7).
- Formule: sul piano `z = 0` ogni punto sta a distanza `R` dal centro (scarto 7e-14 px) e la distanza geodetica
  dall'origine è `s` (2.6e-10 px); a `φ = 180°` tutti i punti vanno nel polo `(origine, −2R)`; la faccia posteriore
  (`z = −30`) sta sulla sfera di raggio `R − 30`; normali contro differenze finite: 8e-9° su 4000 casi, il 10% entro
  0.25 px dall'origine.
- Shader contro gemello: 4096 punti casuali, un terzo dei nodi sferici: 1.7e-4 px, normali entro 5e-4° (float32 vicino
  al polo, dove `sinc(φ)` è piccolo).
- Taglio su rdp e mob-01 (bevel + wire, sul root): area conservata, 0 lati aperti.
- Render a confronto con `'horizontal'` (stessi valori delle pagine, orbit massimo): nessun artefatto; su rdp, molto
  largo, la curvatura verticale è piccola (~25° sull'altezza), su mob-01 si vede bene.

**Costo** (bevel + wire, bend sul root, `angle: 90`, vertici rispetto alla scena senza bend):

| Caso                                   | rdp           | mob-01        |
| -------------------------------------- | ------------- | ------------- |
| senza bend                             | 1×, 70 ms     | 1×, 77 ms     |
| `'horizontal'`, step 3                 | 1.26×, 82 ms  | 1.26×, 103 ms |
| `'both'`, step 3                       | 1.51×, 119 ms | 1.59×, 134 ms |
| `'both'`, step 5                       | 1.30×, 108 ms | 1.34×, 125 ms |
| `'both'`, step 10                      | 1.15×, 106 ms | 1.15×, 118 ms |
| `'both'`, `angle 30 range 100 max 120` | 1.71×, 123 ms | 1.84×, 143 ms |

Tempi di costruzione in Node (mediana di 5), dopo la riscrittura del taglio (§9, _Costo del taglio_).

Codice: `getBendFrame` (lato più lungo, distanza dell'angolo più lontano) e `getBendSlicing` in `gpu/deform/index.js`,
`sliceMesh` in `gpu/deform/mesh.js`, `deformPoint` in `gpu/deform/point.js`, `deformVertex` in `gpu/shader.js`.
