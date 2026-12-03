# Deformazioni: twist e bend

Analisi e piano di sviluppo di due deformazioni dei solidi: **twist** (la sezione ruota lungo lo spessore) e **bend**
(la lastra si avvolge su un cilindro). Vincoli di sempre: nessuna dipendenza, ogni trucco isolato in un modulo con il
suo header, geometria identica a oggi quando la funzione è spenta.

**Decisioni prese con l'utente:**

- **Bend ereditato.** Un `bend` su un nodo piega il nodo e tutti i suoi discendenti come un unico spazio: un disegno
  composto da più layer si curva in modo coerente, i figli spostati in Z restano concentrici.
- **Ereditarietà in versione leggera.** A ogni discendente arriva solo il suo spostamento rispetto al proprietario del
  bend, non una matrice: esatto per i figli che si spostano, approssimato per quelli che ruotano (§4). La versione
  completa, con le matrici, si fa solo se l'approssimazione si vede sui disegni veri (§6, fase eventuale).
- **Animate con l'orbit.** Tutte e due hanno un `range`, come la rotazione dei nodi: `angle + range × delta / factor`.
- **Collisioni a carico dello schema.** Un nodo deformato può entrare in un nodo vicino, come oggi con le rotazioni: lo
  evita chi scrive lo schema, oppure lo si mostra con `wireframe.intersections`.
- **Completamente opzionali.** Spente di default. Senza `twist` e `bend` nessun taglio della mesh e impronta identica.

Stato: **da implementare**. Piano: §6.

---

## 1. Idea di fondo

Tutte e due le deformazioni dipendono da **una sola coordinata**:

| Deformazione | Dipende da                         | Servono vertici su   |
| ------------ | ---------------------------------- | -------------------- |
| twist        | `z` (profondità nel solido)        | piani `z = costante` |
| bend         | distanza `s` dalla linea d'origine | piani `s = costante` |

Da qui due pezzi, uguali per entrambe:

1. **Taglio della mesh (CPU, una volta).** I triangoli già costruiti da `buildMesh` vengono tagliati con una famiglia
   di piani paralleli. Oggi i vertici mancano: le pareti sono un solo quad in profondità, i cap vengono
   dall'ear-clipping (triangoli lunghi da un capo all'altro della forma).
2. **Deformazione nel vertex shader (ogni frame).** Posizione e normale si calcolano con una formula chiusa da pochi
   parametri per nodo. Cambiare l'angolo non ricostruisce nulla: per questo l'animazione costa poco.

Il taglio è un passo **dopo** bevel, `prepare` e triangolazione: nessuno dei tre cambia. Le due deformazioni sono
rigide o quasi a livello locale, quindi il bevel resta quello costruito in piano.

---

## 2. Prop

### `twist` (per nodo, default dalla prop del componente)

```js
twist: {
    angle: 45,        // gradi di rotazione dal fronte al retro, su tutto `extrude`; 0 = spento
    range: 0,         // gradi aggiunti con l'orbit
    origin: 'center', // perno: vocabolario di `anchorPoint`, oppure { x: 0..1, y: 0..1 }
    max: 360,         // limite del valore animato (gradi, in valore assoluto)
    step: 5,          // gradi tra due piani di taglio
}
```

- Il **fronte resta fermo**, il retro ruota. I figli di norma stanno davanti al padre: con il fronte fermo non si
  staccano dal solido che gira.
- `origin` è un punto sul box **del solo nodo** (non dei figli: il twist non si eredita).
- Segno positivo: il retro ruota in senso orario visto di fronte (stesso verso di `rotate()` in CSS).
- Con `extrude: 0` non fa nulla.

### `bend` (per nodo, ereditato dai discendenti)

```js
bend: {
    angle: 40,               // gradi di curvatura su tutta la larghezza di riferimento; 0 = spento
    range: 0,                // gradi aggiunti con l'orbit
    direction: 'horizontal', // 'horizontal' | 'vertical' | gradi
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

### Ereditarietà del bend

- Il **proprietario** del bend di un nodo è il primo tra sé stesso e gli antenati che ha un `bend` attivo
  (`angle` o `range` diverso da 0).
- Un discendente con un suo `bend` **sostituisce** quello ereditato per sé e per il suo sottoalbero. I bend non si
  sommano (§8).
- La prop `bend` **del componente** non è un default dei nodi: è il bend di tutta la scena (proprietario = radice,
  box = tutto il disegno). Un default per nodo darebbe a ogni layer il suo cilindro, cioè il caso che l'ereditarietà
  vuole evitare. La prop `twist` del componente resta invece un default per nodo, come `bevel`.

---

## 3. Taglio della mesh

Modulo `gpu/deform/slice.js`, geometria pura.

- Ingresso: i vertici di un nodo (triangoli non indicizzati, 10 float) e una famiglia di piani: normale + elenco di
  quote ordinate.
- Ogni triangolo viene diviso nelle fasce che attraversa. Ogni pezzo è un poligono convesso (3–5 lati), triangolato a
  ventaglio. Posizione, normale e colore dei nuovi vertici sono interpolati lungo il lato tagliato.
- **Niente crepe**: un lato condiviso da due triangoli incontra gli stessi piani negli stessi punti. Il punto si calcola
  sempre dall'estremo con quota minore verso l'altro, così i due triangoli ottengono gli stessi float.
- Stessa cosa per i **segmenti del wireframe** (7 float): con il twist gli spigoli verticali diventano eliche, con il
  bend i contorni si curvano.
- Cap, fasce del bevel e pareti passano tutti dallo stesso taglio, senza casi speciali.

### Quali piani

| Deformazione | Normale dei piani          | Passo                                                   | Note                                              |
| ------------ | -------------------------- | ------------------------------------------------------- | ------------------------------------------------- |
| twist        | Z                          | `extrude × step / angoloMax`                            | i cap stanno su `z` costante: non vengono toccati |
| bend         | `direction` (nel piano XY) | `L × step / angoloMax`, a partire dalla linea d'origine | in unità SVG: non dipende dalla scala             |

- `angoloMax = min(max, |angle| + |range| × deltaMax / factor)`, con `deltaMax = hypot(xLimit, yLimit)`. La mesh si
  taglia **una volta** per l'angolo più grande raggiungibile.
- Twist: alle quote si aggiungono quelle degli **anelli** del wireframe (`rings`). Tra due piani la parete ritorta è
  fatta di due triangoli non complanari: un anello a una quota intermedia non starebbe sulla superficie.
- Bend: i piani sono definiti nello spazio del proprietario. I figli condividono le coordinate dell'SVG, quindi i loro
  tagli cadono sugli stessi piani. Un figlio spostato con `offsetX` / `offsetY` ha i tagli fuori allineamento: non è
  un errore, i piani sono solo densità di campionamento.
- Un nodo con twist **e** bend viene tagliato due volte (prima Z, poi `direction`).

### Dove entra nel flusso

In `buildMesh` (`gpu/extrude.js`), alla fine di ogni nodo: i vertici e i segmenti appena emessi (il `range` del nodo)
passano dal taglio prima del nodo successivo. I `bounds` restano quelli della forma in piano (§5).

Le cache di bevel e `prepare` non sono coinvolte: il taglio lavora sul loro risultato.

---

## 4. Deformazione nello shader

Una funzione WGSL condivisa, usata da `vertexMain`, `shadowVertexMain` e `lineVertexMain` (i due estremi di ogni
segmento):

```
mondo = models[nodo] × ( bend( twist( locale ) + scarto ) − scarto )
```

- `locale`: il vertice com'è oggi (`xy × scala`, `z` in px).
- `twist`: nello spazio del nodo.
- `scarto`: lo spostamento del nodo rispetto al proprietario del bend, cioè la somma di `offsetX`, `offsetY` e Z
  (`depth` animata + `initialDepth`) lungo l'albero, dal proprietario al nodo. Tre numeri per nodo, aggiornati a ogni
  frame perché la Z cambia con l'orbit. Per il proprietario vale zero.
- `bend`: il vertice viene portato nello spazio del proprietario (`+ scarto`), piegato con i parametri del proprietario
  (box, linea d'origine, `direction`, curvatura) e riportato nello spazio del nodo (`− scarto`).
- Senza bend e senza twist: il percorso di oggi, `models[nodo] × locale`.

**Cosa è esatto e cosa no:**

- **Figli che si spostano soltanto** (Z, `offsetX` / `offsetY`): esatto. `models[nodo]` è quella del proprietario più
  lo scarto, quindi il risultato è `models[proprietario] × bend(...)`: tutto il sottoalbero piegato come un unico
  spazio, con la Z del figlio che entra nel raggio (figli **concentrici**).
- **Figli che ruotano** (`rotate` + `anchorPoint` + `range`): approssimato. La rotazione avviene **dopo** il bend,
  attorno al perno calcolato sul box in piano: il perno non segue la superficie curva, quindi il pezzo si scosta un
  po' dalla posizione "giusta". L'errore cresce con la curvatura nel punto del perno e con l'angolo di rotazione; è
  nullo a riposo se la rotazione a riposo è nulla.
- **Rotazione del proprietario**: avviene dopo il bend, il blocco già curvo ruota attorno al suo perno in piano. È il
  comportamento voluto, non un'approssimazione.

La versione completa sostituirebbe lo scarto con una matrice per nodo (trasformazione dal nodo al proprietario,
rotazioni comprese) e applicherebbe `models[proprietario]` invece di `models[nodo]`: le rotazioni dei figli
avverrebbero nello spazio piano, prima del bend. Costa una matrice in più per nodo e un secondo modo di comporre le
pose; si valuta solo dopo la prova sui disegni veri (§6).

### Formule

**Twist.** `q` = posizione rispetto al perno (px), `k = −angolo / extrude` (rad/px), `θ = k × z`:

```
xy' = perno + rot(θ) × q
z'  = z
n'  = ( rot(θ) × n.xy ,  n.z − k × (n.xy · q⊥) )        q⊥ = (−q.y, q.x)
```

**Bend.** `s` = distanza con segno dalla linea d'origine lungo `direction` (px), `κ = angolo / L` (curvatura, rad/px),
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

Un nuovo storage buffer accanto a `models` e `materials`, scritto a ogni frame dell'orbit insieme a `models`:

- twist: perno (px, spazio del nodo), `k`;
- bend: punto d'origine e `direction` (spazio del proprietario), `κ`, già copiati dal proprietario su ogni
  discendente (nessun indice da seguire nello shader);
- `scarto`: tre numeri per nodo.

`localPosition` (usata dall'iridescenza) resta quella non deformata: il disegno del film segue la superficie.

---

## 5. Cosa cambia nel resto

| Parte                                 | Cambia? | Come                                                                                                  |
| ------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| Bevel, `prepare`, triangolazione      | no      | il taglio lavora sul loro risultato                                                                   |
| Dimensione del disegno (`fitWidth`)   | no      | usa il `viewBox`, non i bounds                                                                        |
| Perno delle rotazioni (`anchorPoint`) | no      | resta sul box in piano                                                                                |
| Linee d'intersezione                  | no      | sono calcolate sullo schermo                                                                          |
| Ombre                                 | sì      | stessa deformazione nel passaggio delle ombre; il volume della luce deve contenere la forma deformata |
| Ordine del vetro                      | sì      | il centro del nodo va deformato prima dell'ordinamento                                                |
| Wireframe                             | sì      | segmenti tagliati e deformati come i solidi                                                           |
| Ricostruzione                         | sì      | `twist` e `bend` sono prop di geometria (il taglio dipende da `step`, `max`, `range`)                 |

Per ordine del vetro e volume delle ombre serve la deformazione **anche in JS**: un gemello di `deform()` in
`gpu/deform/`, applicato a pochi punti per nodo (centro, angoli del box), con lo stesso scarto. Lo stesso gemello serve alla verifica (§7).

---

## 6. Piano di sviluppo

Struttura:

```
gpu/deform/
    slice.js    taglio di triangoli e segmenti con piani paralleli
    planes.js   quote dei piani da angolo massimo, step, box
    point.js    gemello JS della deformazione (twist, bend) per punti e normali
    index.js    risoluzione delle prop, proprietari del bend, dati per nodo
```

Fasi, ognuna verificabile da sola:

1. **`slice.js`.** Taglio di triangoli e segmenti. Test in Node su mesh sintetiche e su rdp / mob-01: area conservata,
   lati condivisi con punti identici, nessun triangolo degenere, ingresso restituito invariato senza piani.
2. **Prop.** `Move3DGPUTwist` e `Move3DGPUBend` in `type.d.ts`, risoluzione con default e limiti in `gpu/deform/index.js`
   (sul modello di `resolveBevel` in `gpu/materials.js`), proprietari del bend lungo l'albero, `withWireframe` invariato.
3. **Twist.** Piani Z in `buildMesh`, storage buffer dei dati per nodo, `twist()` nello shader (solidi, ombre, linee),
   valore animato in `moveNodes`. È il caso più semplice: nessuna ereditarietà, i cap non vengono tagliati.
4. **Bend su un nodo solo.** Piani lungo `direction`, `bend()` nello shader, box e linea d'origine.
5. **Bend ereditato, versione leggera.** Proprietario lungo l'albero, parametri del proprietario copiati sui
   discendenti, scarto per nodo aggiornato in `moveNodes`, prop del componente come bend della scena.
6. **Contorno.** Gemello JS: centro deformato per l'ordine del vetro, volume delle ombre.
7. **Verifica** (§7) e controllo nel browser su rdp e mob-01, con i figli che ruotano: è qui che si decide se la
   versione leggera basta.
8. **Doc.** Nuovo paragrafo nel README (prop, esempi, limiti), `NEXT_STEP.md`, esempio spento in
   `src/js/pages/svg/rdp-gpu/`.

**Fase eventuale: bend ereditato completo.** Solo se alla fase 7 i figli ruotati si staccano in modo visibile dalla
superficie curva. Una matrice per nodo al posto dello scarto (§4), composta dal proprietario al nodo lungo l'albero
senza invertire matrici. Le fasi 1–4 e il gemello JS restano validi; cambiano i dati per nodo e la riga finale dello
shader.

---

## 7. Verifica

Con l'attrezzatura già usata per bevel e `prepare` (Node, `webgpu` + linkedom + esbuild):

- **Impronta identica** alla baseline con `twist` e `bend` assenti, su rdp e mob-01.
- **Taglio**: area dei cap e delle pareti conservata, 0 lati aperti in più rispetto alla mesh di partenza.
- **Formule**: il gemello JS confrontato con valori noti (bend di 360° ⇒ i due bordi coincidono; twist di 90° ⇒ il
  retro è la sezione ruotata di 90°); normali confrontate con le differenze finite della posizione.
- **Ereditarietà**: con figli che si spostano soltanto, i vertici di padre e figlio piegati separatamente coincidono
  con quelli dello stesso sottoalbero piegato come un'unica mesh. Con figli che ruotano: distanza massima dalla
  posizione della versione completa (calcolata in JS), su rdp e mob-01 agli angoli massimi.
- **Shader contro gemello**: validazione WGSL e render PNG headless a più angoli, compreso `angle = 0` con `range`
  attivo (deve coincidere con il render senza deformazione).
- **Costo**: numero di vertici e tempo di costruzione prima / dopo, per `step` 3°, 5°, 10°.

---

## 8. Rischi e limiti

**Rischi:**

- **Numero di vertici.** I triangoli lunghi dei cap attraversano molte fasce. Con `range` attivo e `xLimit` / `yLimit`
  di default, il taglio è dimensionato su `max`: conviene abbassare `max` al valore che serve davvero.
- **Raggio più piccolo dello spessore.** Con bend positivo, ciò che sta dietro il piano `z = 0` del proprietario a più
  di `R` si rovescia (`1 + κ × z` cambia segno). Va limitato l'angolo, o segnalato con un warning.
- **Bend negativo e camera.** I bordi vengono avanti fino a `R × (1 − cos)`: con `perspective` bassa possono superare
  il piano vicino della camera.
- **Volume delle ombre.** Se non contiene la forma deformata, le ombre vengono tagliate.
- **Linee su pareti ritorte.** Stanno sui lati dei triangoli tagliati, quindi coincidono con la superficie; da
  controllare con linee spesse e twist forti, dove il depth bias lavora su facce più inclinate.

**Limiti noti (fuori da questa versione):**

- Figli che ruotano dentro un bend ereditato: la rotazione avviene dopo il bend, attorno al perno in piano (§4).

- Bend annidati: il più interno sostituisce quello ereditato, non si sommano.
- Twist non ereditato: i figli di un nodo ritorto non lo seguono.
- Twist con il retro fermo o con il perno a metà spessore.
- Taper (sezione che si restringe lungo lo spessore): stesso meccanismo del twist, non previsto.
- Bend lungo una curva qualsiasi o con curvatura variabile.
