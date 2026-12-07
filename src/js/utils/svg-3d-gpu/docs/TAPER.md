# Taper: la sezione che scala lungo la profondità

Una trasformazione dei solidi: la sezione scala lungo la profondità dell'estrusione, con la faccia frontale sempre
ferma. Vincoli di sempre: nessuna dipendenza, il trucco isolato in un modulo con il suo header (`gpu/deform/taper.js`),
geometria identica a oggi quando la funzione è spenta.

**Decisioni prese con l'utente:**

- **Due modi, a esclusione.** `taper`: dal fronte (scala 1) al retro (scala `scale`), lineare o a S. `bulge`: fronte e
  retro a scala 1, `scale` nel punto `center` (rigonfiamento sopra 1, clessidra sotto). Non si combinano.
- **`center` sposta la curva.** Flesso della S o picco dell'arco: 0.5 simmetrico (una sinusoide con due metà uguali),
  altrimenti un attacco e un decay diversi.
- **Rigonfiamento ad arco.** Il profilo del `bulge` è una mezza onda di seno: la parete esce dalle facce già inclinata e
  si arrotonda fino al picco, il profilo più "rotondo". Scartata la doppia S (parete dritta sulle facce, effetto
  cuscino).
- **Statico.** Niente animazione con l'orbit (nessun `range`): calcolato una volta con la mesh.
- **Ogni forma attorno al proprio centro.** Il centro del box della forma, non un punto del layer: nessuna forma
  scivola verso il centro del layer.
- **Completamente opzionale.** Spento di default (`scale: 1`): senza taper la mesh è quella di `buildMesh`, identica.

Stato: **implementato**. Uso: README di Move3DGPU §12.

---

## 1. Perché sulla CPU

Il taper dipende dalla profondità del vertice. Nello shader la `z` contiene anche lo scarto del paint order
(`PAINT_ORDER_STEP` in `gpu/extrude.js`, 0.02 px per forma, contato su tutto il disegno): sul twist questo scarto
staccava le forme di un layer fino a ~1 px (`DEFORM.md` §10). Alla costruzione la profondità geometrica è nota (il
range della forma registra lo scarto, `zOffset`), e un taper statico non ha bisogno dello shader:

- nessuna modifica a shader, buffer per nodo e gemello JS (ordine del vetro, volume delle ombre);
- il bend, che lavora nello shader, piega il solido già rastremato senza saperne nulla.

Il prezzo: cambiare il taper ricostruisce la mesh (come bevel e `prepare`).

## 2. Formule

`t` = profondità normalizzata (0 fronte, 1 retro), `k` = `scale`, `c` = `center`.

- Remap (bias di Schlick): `g(t) = t / ((1/(1−c) − 2)(1 − t) + 1)`; `g(0) = 0`, `g(c) = 0.5`, `g(1) = 1`, monotono,
  `g'(t) = (a + 1) / D²` con `a = 1/(1−c) − 2`, `D = a(1 − t) + 1`. Con `c = 0.5` è l'identità.
- `taper` lineare: `s = 1 + (k − 1) t`
- `taper` S: `s = 1 + (k − 1)(1 − cos(π g)) / 2` (pendenza 0 su fronte e retro, flesso in `c`)
- `bulge`: `s = 1 + (k − 1) sin(π g)` (1 sulle facce, `k` in `c`)

Vertice: `xy' = o + s (xy − o)`, `o` = centro del box della forma, `z` invariata.
`t = clamp((zOffset − z) / E, 0, 1)`, `E` = `extrude` del nodo.

Normale: inversa trasposta dello jacobiano, in px (le normali della mesh sono in px, le posizioni xy in unità SVG):
`q = (xy − o) × svgScale`, `ds/dz = −s'(t) / E`,

```
n' = normalize(n.xy / s, n.z − ds/dz × (q · n.xy) / s)
```

Esatta, non un'approssimazione. Per questo una scena con taper si ricostruisce quando la scala cambia oltre la soglia
del bevel (`isMeshStale`, `create-scene.js`).

Vale anche sui bordi delle facce (`t = 0`, `t = 1`): la parete ne esce con la pendenza del profilo (`linear` e `bulge`
non hanno pendenza 0 sulle facce). I cap hanno normale `(0, 0, ±1)`: senza componente orizzontale non c'è nulla da
inclinare. La `z` delle facce è arrotondata a float32 e cade qualche 1e-9 fuori da `0..1`: `t` è limitato, la derivata
no (azzerarla fuori dall'intervallo lasciava dritte le normali dei bordi su circa metà delle forme).

## 3. Taglio lungo la profondità

- **`linear`: nessun taglio.** La parete tra due vertici del contorno resta un trapezio piano (lati davanti e dietro
  paralleli): esatto senza vertici in più. Cap piani, fasce del bevel su livelli a `z` costante.
- **Curve: `segments − 1` piani `z = costante`** per forma, uniformi in `g` (più fitti dove la curva cambia più in
  fretta), traslati dello `zOffset` della forma. Tagliano pareti, fasce del bevel e segmenti verticali del wireframe;
  le facce stanno su `t = 0` e `t = 1` e non vengono toccate.
- **Stesso taglio del bend**: `sliceMesh` (`gpu/deform/mesh.js`) accetta anche famiglie di piani espliciti per forma
  (`getShapeSlicing`) e restituisce i range delle forme aggiornati, che servono al bend tagliato dopo. Il percorso del
  bend è rimasto identico bit per bit (§5).
- **Niente crepe**: dopo il taglio ogni vertice e ogni estremo di segmento passa dalla stessa funzione della posizione
  (`taperInto`): due lati condivisi restano condivisi, i segmenti del wireframe restano sulle superfici.

## 4. Cosa cambia nel resto

| Parte                               | Cambia? | Come                                                                                              |
| ----------------------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| Bevel, `prepare`, triangolazione    | no      | il taper lavora sul loro risultato                                                                |
| Shader, buffer per nodo             | no      | il taper è nella mesh                                                                             |
| Bend                                | no      | piega la mesh rastremata (taglia dopo il taper)                                                   |
| Perno (`anchorPoint`), box del bend | no      | restano sul box in piano                                                                          |
| Ombre                               | sì      | con `scale > 1` il box dei caster è l'unione del box in piano e dell'estensione reale (`extents`) |
| Ricostruzione                       | sì      | `taper` è una prop di geometria; con taper la mesh si ricostruisce anche al cambio di scala       |

## 5. Verifica

Script in Node fuori dal repo (esbuild + linkedom + `webgpu` per i render), su rdp e mob-01, con le varianti delle
pagine (Color/Shadow, Wire/Bevel/Correction, con e senza bend).

- **Impronta** (sha1 di vertici, linee, range, caster) identica alla baseline senza taper su 20 configurazioni, bend
  compreso: l'estensione di `sliceMesh` non cambia nulla del bend.
- **Profili**: valori agli estremi esatti (9e-16), derivata contro differenze finite (2e-10 relativo), `taper`
  monotono, `bulge` con un solo picco, su 7 combinazioni di modo, `scale` e `center`.
- **Normali** contro differenze finite: 4000 punti casuali, scarto massimo dalla perpendicolare 5e-8°. Sui bordi delle
  pareti (fronte e retro, 40 forme con paint order diverso, `linear` e `bulge`): normale attesa su tutti i vertici.
- **Mesh** (scale 0.6 lineare e S `center` 0.3, bulge 1.3 e 0.7 `center` 0.7):
    - `linear`: 0 vertici in più; nessun lato condiviso spezzato (confronto triangolo per triangolo con la mesh senza
      taper). Su mob Color/Shadow due lati aperti in meno: coppie di lati già quasi coincidenti (4e-6) che
      l'arrotondamento a float32 fa coincidere.
    - curve: lati aperti mai più della mesh senza taper, nessun valore non finito, normali unitarie, estremi dei
      segmenti fuori dai vertici quanti con il solo taglio (`scale` 1 + 2e-6, stessi piani).
    - triangoli degeneri: quelli già presenti nel bevel (~2000, lati consumati) moltiplicati dal taglio, come con il
      solo taglio; il taper non ne crea.
- **Render** (Dawn, PNG): scena intera e layer singolo, con bevel, wireframe, ombre e bend: faccia frontale invariata,
  pareti lisce, nessuna crepa.

**Costo** (vertici rispetto alla scena senza taper, costruzione in Node, mediana di 5):

| Caso                         | linear       | S, seg 6  | S, seg 8  | S, seg 12 | S, seg 24 | bulge, seg 8 |
| ---------------------------- | ------------ | --------- | --------- | --------- | --------- | ------------ |
| rdp Color/Shadow (88k)       | ×1, 19 ms    | ×6, 78    | ×8, 93    | ×12, 126  | ×24, 239  | ×8, 91       |
| rdp Wire/Bevel (350k)        | ×1, 148 ms   | ×2.3, 204 | ×2.8, 220 | ×3.8, 254 | ×6.8, 356 | ×2.8, 215    |
| mob Wire/Bevel (407k)        | ×1, 149 ms   | ×2.3, 220 | ×2.8, 247 | ×3.8, 280 | ×6.8, 404 | ×2.8, 241    |
| mob Wire/Bevel + bend (748k) | ×1.3, 233 ms | ×2.4, 344 | ×2.7, 381 | ×3.3, 453 | ×5.1, 643 | ×3.1, 393    |

Senza taper: rdp Color/Shadow 24 ms, rdp Wire/Bevel 126, mob Wire/Bevel 125, mob con bend 190. Senza bevel le pareti
sono quasi tutta la mesh: il taglio le moltiplica per `segments`. Default `segments: 8` (12 nella prima versione).
Con il bend il taper lineare aggiunge vertici: le pareti inclinate attraversano più piani del bend.

## 6. Limiti

- **Non è un inset.** La forma scala attorno a un punto: le parti sottili si assottigliano in proporzione, non della
  stessa misura come col bevel. In compenso nessun incrocio, la topologia non cambia mai.
- **`scale` sopra 1**: forme vicine dello stesso layer (o di layer vicini) possono compenetrarsi; lo evita chi scrive
  lo schema, oppure lo mostra `wireframe.intersections`.
- **Forme che si toccano** nello stesso layer: ognuna scala attorno al suo centro, dietro si separano.
- **Effetto ottico sulla profondità** (prova nel browser su rdp, `letter_d` / `letter_r` / `letter_p`): con `taper`
  e `scale` sotto 1 i solidi sembrano più lunghi, anche se le z sono identiche (verificato in Node al millesimo di
  px). È prospettiva forzata: il retro più piccolo fa convergere le pareti come verso un punto di fuga più lontano, e
  le pareti inclinate verso l'interno si vedono di più; la S lo accentua. Sopra 1 sembrano più corti. Il `bulge`, che
  lascia fronte e retro a scala 1, non altera la lettura della profondità: è risultato il più coerente.
- **`scale` molto piccolo** (verso 0.05): pareti quasi orizzontali, normali molto inclinate.
- **Vertici**: le curve costano `segments` volte le pareti; sui layer molto profondi servono più fasce per una parete
  liscia.
- **Statico**: niente animazione con l'orbit; per animarlo servirebbe la `z` geometrica nello shader (§1).

## 7. Dove sta il codice

| File                  | Cosa fa                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| `gpu/deform/taper.js` | `resolveTaper`, `getTaperProfile`, `getTaperCuts`, `taperInto`, `taperMesh`.                         |
| `gpu/deform/mesh.js`  | `sliceMesh`: famiglie di piani espliciti per forma (`getShapeSlicing`), range delle forme in uscita. |
| `gpu/extrude.js`      | `ShapeRange`: `zOffset`, `depth`, centro del box della forma.                                        |
| `scene/schema.js`     | `withTaper`.                                                                                         |
| `scene/mesh.js`       | `taperMesh` in `buildSceneMesh` prima del bend, box dei caster.                                      |
| `create-scene.js`     | `hasTaper`: ricostruzione al cambio di scala.                                                        |
