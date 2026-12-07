# Move3DGPU

Versione WebGPU di `Move3D`: a partire da un SVG creato in Inkscape costruisce **solidi estrusi** (uno per ogni forma
dei layer indicati) e li anima con la stessa logica di orbit e slittamento sull'asse Z della versione DOM. Shader WGSL
scritti a mano, nessuna libreria esterna.

Esempi d'uso:

- `src/js/pages/svg/rdp-gpu/` (`#rdp-01-gpu`)
- `src/js/pages/svg/mob-01-gpu/` (`#mob-01-gpu`)

**Dove sta il codice.** La costruzione e il rendering della scena (SVG → solidi → WebGPU) sono la libreria
`src/js/utils/svg-3d-gpu/` (`@utils/svg-3d-gpu`, API e struttura nel suo `docs/README.md`). Questo componente aggiunge
solo l'**orbit**: puntatore, drag, scroll, spring, e il calcolo di profondità, rotazione e bend di ogni nodo
(`utils.js`). I percorsi `gpu/...` e `scene/...` citati qui sotto sono relativi alla cartella della libreria, come i
documenti tecnici (`BEVEL.md`, `PREPARE.md`, `DEFORM.md`, `TAPER.md`, `SILHOUETTE.md`, `INTERSECTIONS.md`, `WEBGL.md`)
che stanno nel suo `docs/`.

---

## 1. Preparare l'SVG (Inkscape)

Stessa convenzione di `parseSvg`, impostata dall'editor XML di Inkscape:

| Attributo sul `<g>`          | Effetto                                                      |
| ---------------------------- | ------------------------------------------------------------ |
| `type="layer"` + `id="nome"` | gruppo estraibile: lo schema lo richiama con `layer: 'nome'` |
| `type="delete"`              | ignorato (es. il rettangolo di sfondo usato in Inkscape)     |

Cosa viene letto da ogni layer:

- **Elementi**: `path`, `circle`, `ellipse`, `rect` (anche con `rx`/`ry`), `polygon`, `polyline`. Gruppi `g` annidati
  a qualsiasi livello.
- **`<use>`** (cloni di Inkscape, simboli di Illustrator e Sketch): l'elemento richiamato (`href` o `xlink:href`, nello
  stesso file) viene disegnato al posto del `<use>`, spostato di `x`/`y` e con la sua `transform`, e prende il fill del
  `<use>` se non ha il suo. Un `<symbol>` adatta il suo `viewBox` a `width`/`height` del `<use>` (`preserveAspectRatio`,
  default `xMidYMid meet`); senza dimensioni resta in scala 1:1. Un clone appartiene al layer del `<use>`. I riferimenti
  circolari vengono interrotti. Codice: `walk` in `gpu/svg-to-shapes.js`.
- **Trasformazioni**: `transform` di layer, gruppi ed elementi (`matrix`, `translate`, `scale`, `rotate`, `skewX`,
  `skewY`), accumulate.
- **Colore**: `fill` da attributo, da `style` o da un foglio `<style>` (classi, id, tag, qualunque selettore), ereditato
  dai gruppi. La precedenza è quella del browser: regole `!important`, poi `style` inline, poi le regole di `<style>`
  per specificità e ordine, poi l'attributo. Le regole dentro `@media` e le altre at-rule sono ignorate. Codice:
  `gpu/svg-stylesheet.js`.
    - Elementi senza fill ⇒ **nero** (default SVG).
    - Gradienti (`url(#...)`) ⇒ media dei colori degli `stop`.
    - Colori con nome, `rgb()`, `hsl()` sono supportati.
- **Regola di riempimento**: `fill-rule` (`nonzero` di default, `evenodd`): i buchi delle lettere sono gestiti.
- **Nascosti**: `display:none`, `visibility:hidden`, `opacity:0` vengono saltati.

Non supportato (limiti noti):

- `stroke`: i contorni non diventano geometria. In Inkscape converti i tratti in percorsi (_Path → Stroke to Path_).
- Trasparenze (`opacity`, `fill-opacity`): le forme sono opache. Per la trasparenza usa il materiale `glass`.
- `clipPath`, `mask`, `filter`, testo: ignorati (converti il testo in percorsi).
- `<use>` verso un altro file (`altro.svg#id`) o verso un `<svg>` annidato: ignorato. Il `<symbol>` non ritaglia ciò che
  esce dal suo `viewBox`, e un `<use>` con dimensioni relative (`100%`) mostra il simbolo in scala 1:1.
- Percorsi auto-intersecanti o con sottopercorsi che si sovrappongono in parte: di default ogni contorno diventa un
  solido a sé, con pareti anche all'interno. Si risolve con `prepare: { normalize: 'auto' }` sul componente (§10), che
  ricostruisce il path secondo la sua `fill-rule`. La normalizzazione lavora su un elemento alla volta: elementi
  diversi che si sovrappongono (due `<path>` separati) restano solidi distinti, uniscili in Inkscape (_Path → Union_).
- Layer annidati: le forme di un `type="layer"` dentro un altro layer appartengono a **entrambi**. Se lo schema li usa
  tutti e due, quella geometria viene creata due volte.

Dimensioni: la larghezza intrinseca viene da `width` del tag `<svg>` convertita in px (`px`, `mm`, `cm`, `in`, `pt`,
`pc`); se manca o è relativa (`100%`) vale la larghezza del `viewBox`.

Tutti i layer condividono il sistema di coordinate dell'SVG, quindi **le posizioni sono già quelle del disegno**: non
serve posizionare i layer nello schema.

---

## 2. Uso nella pagina

```js
import { Move3DGPU } from '@commonComponent/move-3d-gpu/definition';
import { isWebGpuAvailable } from '@utils/svg-3d-gpu';

const hasWebGpu = await isWebGpuAvailable();
if (!hasWebGpu) {
    // messaggio / link alla versione svg
}

const { data: svg } = await loadTextContent({ source: './asset/svg/file.svg' });

htmlObject({
    component: Move3DGPU,
    modules: MobJs.staticProps({
        svg,
        shape: mySchema,
        extrude: 20,
        perspective: 1000,
        drag: true,
        // ...
    }),
});
```

`isWebGpuAvailable()` è asincrona e **stretta**: oltre a `navigator.gpu` richiede un adapter e un device. Chrome espone
l'API anche quando non ci sono adapter disponibili ("No available adapters").

---

## 3. Props del componente

| Prop                   | Tipo                                  | Default                      | Descrizione                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `svg`                  | `string`                              | `''`                         | Markup SVG completo.                                                                                                                                                                                                                                |
| `shape`                | `Move3DGPUChildren[]`                 | `[]`                         | Lo schema (vedi sotto).                                                                                                                                                                                                                             |
| `extrude`              | `number`                              | `20`                         | Spessore di default dei solidi, in px.                                                                                                                                                                                                              |
| `material`             | `Move3DGPUMaterial`                   | `'matte'`                    | Materiale di default (vedi §6).                                                                                                                                                                                                                     |
| `wireframe`            | `Move3DGPUWireframe`                  | `{ mode: 'none' }`           | Wireframe di default (vedi §7).                                                                                                                                                                                                                     |
| `shadow`               | `Move3DGPUShadow`                     | `{ enabled: false }`         | Ombre portate tra i solidi (vedi §8).                                                                                                                                                                                                               |
| `bevel`                | `Move3DGPUBevel`                      | `{ segments: 0 }`            | Bevel di default degli spigoli (vedi §9).                                                                                                                                                                                                           |
| `prepare`              | `Move3DGPUPrepare`                    | `{}`                         | Preparazione del contorno prima della mesh: `normalize`, `close`, `open`, tutte spente di default (vedi §10).                                                                                                                                       |
| `taper`                | `Move3DGPUTaper`                      | `{}`                         | Taper di default dei layer: la sezione scala lungo la profondità, spento di default (vedi §12).                                                                                                                                                     |
| `detail`               | `number` 60..2400                     | `600`                        | Risoluzione delle curve: numero di segmenti sulla larghezza del `viewBox`. Regola la densità di tutta la mesh: cap, pareti, bevel, wireframe. Più basso ⇒ meno triangoli, curve sfaccettate. Default dei nodi: ogni nodo può avere il suo `detail`. |
| `theme`                | `'light'` \| `'dark'`                 | `'light'`                    | Tema passato alle funzioni colore (vedi §7, _Colori e tema_). Quando cambia la scena viene ricostruita e i colori dell'ambiente ricalcolati.                                                                                                        |
| `environmentIntensity` | `number`                              | `1`                          | Quanto pesa l'ambiente riflesso (metallo, plastica, vetro).                                                                                                                                                                                         |
| `skyColor`             | `Move3DGPUColor`                      | `[1.2, 1.2, 1.25]`           | Colore del "cielo" riflesso (metà superiore dell'ambiente). Gli array sono lineari e ammettono valori sopra 1 (cielo più luminoso); le stringhe CSS (`'#ffd9a0'`, `'rgb(…)'`, nomi) vanno da 0 a 1.                                                 |
| `groundColor`          | `Move3DGPUColor`                      | `[0.3, 0.28, 0.26]`          | Colore del "terreno" riflesso (metà inferiore).                                                                                                                                                                                                     |
| `ambient`              | `number` 0..1                         | `0.45`                       | Luce di base. Più basso ⇒ ombre più marcate sulle pareti.                                                                                                                                                                                           |
| `lightDirection`       | `[x, y, z]`, z > 0                    | `[-0.4, -0.6, 1]`            | Direzione della luce in spazio CSS (x destra, y **giù**, z verso chi guarda). Il default è luce dall'alto a sinistra. `z` deve essere positivo (luce dal lato di chi guarda): un valore non valido viene scartato.                                  |
| `fitRatio`             | `number` 0..1                         | `0.8`                        | Quota massima dello spazio del componente occupata dal disegno, sia in larghezza sia in altezza (vedi _Dimensioni del disegno_).                                                                                                                    |
| `maxWidth`             | `number` > 0                          | `1980`                       | Larghezza massima del disegno in px. Limite assoluto: vale anche per un `getSvgWidth` personalizzato.                                                                                                                                               |
| `getSvgWidth`          | `(size) => number`                    | `fitWidth`                   | Larghezza in px del disegno. Riceve `{ viewportWidth, viewportHeight, availableWidth, availableHeight, intrinsicWidth, intrinsicHeight, fitWidth }`. Serve solo per una regola diversa da quella di default.                                        |
| `unsupportedMessage`   | `string`                              | `'WebGPU is not supported…'` | Messaggio mostrato dal componente se l'inizializzazione fallisce.                                                                                                                                                                                   |
| `perspective`          | `number` > 0                          | `700`                        | Equivalente di `perspective` CSS, in px.                                                                                                                                                                                                            |
| `drag`                 | `boolean`                             | `false`                      | Orbit trascinando invece che seguendo il mouse.                                                                                                                                                                                                     |
| `centerToViewoport`    | `boolean`                             | `false`                      | Calcola l'orbit rispetto al viewport invece che al componente.                                                                                                                                                                                      |
| `xDepth` / `yDepth`    | `number` > 1                          | `20`                         | Sensibilità dell'orbit: più alto ⇒ rotazione più lenta.                                                                                                                                                                                             |
| `xLimit` / `yLimit`    | `number`                              | `10000`                      | Rotazione massima della scena in gradi.                                                                                                                                                                                                             |
| `factor`               | `number` > 1                          | `45`                         | Divisore dell'ampiezza: più alto ⇒ meno spostamento in Z e meno rotazione dei nodi.                                                                                                                                                                 |
| `afterInit`            | `(element) => void`                   | noop                         | Chiamata al mount.                                                                                                                                                                                                                                  |
| `onUpdate`             | `({ delta, deltaX, deltaY }) => void` | noop                         | Chiamata a ogni frame dell'orbit.                                                                                                                                                                                                                   |

Le prop di geometria (`svg`, `shape`, `extrude`, `material`, `wireframe`, `bevel`, `prepare`, `taper`, `detail`) ricostruiscono la scena quando cambiano, come il `bend` dei nodi (§11). Con un bend attivo anche `factor`, `xLimit` e `yLimit` (decidono l'angolo massimo per cui la mesh viene tagliata). Le prop visive
(`perspective`, `ambient`, `lightDirection`, `environmentIntensity`, `skyColor`, `groundColor`, `shadow`) ridisegnano soltanto.

L'SVG viene letto solo quando cambia `svg` (o `prepare.normalize`). Ogni layer viene triangolato alla prima richiesta, una volta per ogni `detail` usato, e poi riusato: cambiare `shape`, `material` o `wireframe` (es. una variante
dello schema) ricrea solo i solidi. Se la nuova `shape` ha la stessa struttura ad albero della precedente, i nodi
mantengono la posa corrente invece di ripartire da fermi.

Quando il componente esce dallo schermo smette di disegnare (`IntersectionObserver`). Se nel frattempo qualcosa è
cambiato, ridisegna appena torna visibile.

Dimensioni del disegno: il canvas occupa tutto il componente (le rotazioni e l'estrusione possono uscire dai bordi del
disegno). Il disegno viene scalato mantenendo le proporzioni del `viewBox` alla larghezza più grande per cui larghezza
e altezza restano entro `fitRatio` dello spazio del componente, e comunque non oltre `maxWidth`:

```
fitWidth = min(availableWidth * fitRatio, availableHeight * fitRatio * viewBoxWidth / viewBoxHeight, maxWidth)
```

Viene ricalcolato al resize e quando cambiano `fitRatio` o `maxWidth`.

Densità della mesh (`detail`, del componente o del nodo): numero di segmenti sulla larghezza del `viewBox`, da 60 a
2400 (arrotondato all'intero). Le curve dell'SVG vengono spezzate in segmenti lunghi circa `larghezza del viewBox /
detail`, e da questi dipendono tutti i triangoli del solido. Con `detail: 600` (default) a `maxWidth` 1980 il segmento
è di ~3 px. Ogni curva ha al massimo 64 segmenti, quindi sopra `1200` il guadagno è piccolo (le curve lunghe sono già
al limite). Costo misurato su rdp e mob-01 con bevel (triangoli, costruzione in Node): `150` ⇒ ~30%, `300` ⇒ ~57%,
`1200` ⇒ ~150%, `2400` ⇒ ~190% rispetto a `600`; in tutti i casi nessun gruppo perde il bevel. Per layer: ad esempio
`detail: 300` sui layer piccoli o lontani e il default sugli altri. Un layer usato da due nodi con `detail` diversi viene
triangolato due volte.

Per applicarlo a uno schema esistente senza riscriverlo, `withDetail` (da `@utils/svg-3d-gpu`) copia
l'albero e imposta `detail` su ogni nodo con `layer`: `detail` vale per tutta la shape, `byLayer` lo sovrascrive layer
per layer. Senza `detail` restano i valori dello schema (o la prop del componente) sui layer non elencati.

```js
import { withDetail } from '@utils/svg-3d-gpu';

const schemaLowPoly = withDetail({
    shape: schema,
    detail: 150,
    byLayer: { letter_d: 600 },
});
```

Risoluzione: il canvas usa il `devicePixelRatio` fino a 2 e non supera i pixel di un 4K (3840×2160); oltre, la
densità viene ridotta per contenere la memoria dell'antialiasing.

Se il device grafico viene perso (reset del driver, tab sospeso a lungo) il renderer viene ricreato da solo, fino a 3
volte; poi compare `unsupportedMessage`.

---

## 4. Lo schema

Albero di nodi, nello stesso formato di `Move3D`. Al posto di `component.content` ogni nodo indica un **layer**:

```js
export const mySchema = [
    {
        props: { depth: 200 }, // gruppo: nessun layer, muove i figli
        children: [
            {
                props: { layer: 'letter_d', depth: 100, material: 'metal' },
                children: [
                    {
                        props: {
                            layer: 'letter_d_pieces',
                            depth: 40,
                            material: 'glass',
                        },
                    },
                ],
            },
        ],
    },
];
```

I figli **ereditano** posizione, Z e rotazione del padre, come gli elementi annidati con `preserve-3d`.

### Props di un nodo

Tutte opzionali.

| Prop                  | Tipo                       | Default          | Descrizione                                                                                                        |
| --------------------- | -------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `layer`               | `string`                   | —                | id del `g[type="layer"]`. Senza `layer` il nodo è un gruppo vuoto. Un id inesistente stampa un warning in console. |
| `extrude`             | `number`                   | prop `extrude`   | Spessore in px. `0` ⇒ lastra piatta (solo faccia frontale).                                                        |
| `material`            | `Move3DGPUMaterial`        | prop `material`  | Vedi §6.                                                                                                           |
| `wireframe`           | `Move3DGPUWireframe`       | prop `wireframe` | Vedi §7.                                                                                                           |
| `bevel`               | `Move3DGPUBevel`           | prop `bevel`     | Vedi §9.                                                                                                           |
| `prepare`             | `Move3DGPULayerPrepare`    | prop `prepare`   | `close` e `open` del layer (vedi §10).                                                                             |
| `taper`               | `Move3DGPUTaper`           | prop `taper`     | Sezione che scala lungo la profondità: taper o rigonfiamento (vedi §12).                                           |
| `bend`                | `Move3DGPUBend \| false`   | —                | Piega il nodo e i suoi discendenti; `false` li esclude dal bend ereditato (vedi §11).                              |
| `detail`              | `number` 60..2400          | prop `detail`    | Segmenti sulla larghezza del `viewBox` per le curve del layer (vedi §3, _Densità della mesh_).                     |
| `castShadow`          | `boolean`                  | vedi §8          | Il nodo proietta ombra (solo con `shadow.enabled`).                                                                |
| `receiveShadow`       | `boolean`                  | `true`           | Il nodo riceve ombra (solo con `shadow.enabled`).                                                                  |
| `depth`               | `number`                   | `0`              | Spostamento in Z durante l'orbit (vedi §5). Negativo ⇒ va indietro.                                                |
| `initialDepth`        | `number`                   | `0`              | Z statica di partenza, in px.                                                                                      |
| `rotate`              | `'x' \| 'y' \| 'xy' \| ''` | `'x'`            | Asse della rotazione durante l'orbit (vedi §5).                                                                    |
| `anchorPoint`         | vedi sotto                 | `'center'`       | Perno della rotazione, sul bounding box del nodo e dei suoi figli.                                                 |
| `range`               | `number`                   | `20`             | Ampiezza della rotazione in gradi.                                                                                 |
| `initialRotate`       | `number`                   | `0`              | Rotazione sottratta: sposta il punto di riposo.                                                                    |
| `animate`             | `boolean`                  | `true`           | `false` ⇒ il nodo resta fermo su `initialDepth` (i figli continuano ad animarsi).                                  |
| `offsetX` / `offsetY` | `number`                   | `0`              | Traslazione in px. Di norma non serve: le posizioni vengono dall'SVG.                                              |
| `id`                  | `number \| string`         | —                | Ignorato, tenuto per compatibilità con gli schemi di `Move3D`.                                                     |

`anchorPoint`: `'center'`, `'left'`, `'right'`, `'top'`, `'bottom'`, `'top-left'`, `'top-right'`, `'bottom-left'`,
`'bottom-right'`.

---

## 5. Profondità e rotazione

`delta` è l'ampiezza dell'orbit: `hypot(rotazioneX, rotazioneY)` della scena, limitata da `xLimit`/`yLimit` (ad es. con
`xLimit: 10` e `yLimit: 20` vale al massimo ~22). A riposo vale 0.

**Z del nodo** (relativa al padre):

```
z = round(depth × delta / factor) + initialDepth
```

- A riposo conta solo `initialDepth`: è l'orbit che separa i piani.
- I valori si **sommano** lungo l'albero.
- Il solido si estende **all'indietro** di `extrude` a partire da `z`. Per non far compenetrare un figlio nel solido del
  padre, la distanza tra i due deve superare l'`extrude` di quello davanti.

**Rotazione del nodo**:

```
angolo = range × delta / factor − initialRotate
```

La rotazione avviene solo con queste combinazioni di `rotate` e `anchorPoint`, come nella versione DOM. Con le altre
combinazioni il nodo non ruota. Con `range` positivo e a riposo (`delta` = 0) il nodo è piatto, poi si apre man mano che
l'orbit cresce:

| `rotate` | `anchorPoint`                                                  | Effetto                                                             |
| -------- | -------------------------------------------------------------- | ------------------------------------------------------------------- |
| `'x'`    | `'bottom'`                                                     | perno sul bordo inferiore, la parte alta si inclina indietro        |
| `'x'`    | `'top'`                                                        | perno sul bordo superiore, la parte bassa si inclina indietro       |
| `'y'`    | `'left'`                                                       | perno sul bordo sinistro, il lato destro va indietro (come un'anta) |
| `'y'`    | `'right'`                                                      | perno sul bordo destro, il lato sinistro va indietro                |
| `'xy'`   | `'top-left'`, `'top-right'`, `'bottom-left'`, `'bottom-right'` | entrambi gli assi, perno sull'angolo, l'angolo opposto va indietro  |

Il perno è il punto `anchorPoint` sul bounding box del nodo **più i suoi figli**. Per esempio `anchorPoint: 'right'`
ruota attorno al bordo destro della lettera.

---

## 6. Materiali

`material` accetta il nome di un preset oppure un preset con override:

```js
material: 'metal'
material: { preset: 'metal', roughness: 0.15 }
material: { preset: 'glass', opacity: 0.3, roughness: 0.4 }   // vetro più opaco e satinato
material: { preset: 'glass', iridescence: 0.6 }                // vetro iridescente
```

| Preset    | `roughness` | `metalness` | `specular` | `opacity` | `iridescence` | Resa                                                      |
| --------- | ----------- | ----------- | ---------- | --------- | ------------- | --------------------------------------------------------- |
| `matte`   | 1           | 0           | 0          | 1         | 0             | Identico al colore dell'SVG, solo luce diffusa (default). |
| `plastic` | 0.35        | 0           | 1          | 1         | 0             | Riflesso bianco morbido, colore pieno.                    |
| `metal`   | 0.3         | 1           | 1          | 1         | 0             | Riflesso colorato dal fill, ambiente riflesso.            |
| `glass`   | 0.05        | 0           | 1          | 0.15      | 0             | Trasparente, bordi più opachi (fresnel), riflessi netti.  |

Override (tutti 0..1):

| Chiave        | Effetto                                                                                                                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `roughness`   | 0 = specchio, 1 = ruvido (riflessi sfocati).                                                                                                                                                                                               |
| `metalness`   | 0 = dielettrico (riflesso bianco), 1 = metallo (riflesso del colore del fill, niente diffusa).                                                                                                                                             |
| `specular`    | Peso di riflessi e ambiente. 0 = solo diffusa (look SVG).                                                                                                                                                                                  |
| `opacity`     | 1 = opaco. Sotto 1 il nodo passa nella **passata trasparente**, con qualsiasi preset. Ad es. `{ preset: 'metal', opacity: 0.5 }` dà un metallo semitrasparente.                                                                            |
| `iridescence` | Film sottile sui riflessi (bolla di sapone, vetro dicroico): la tinta cambia con l'angolo di vista e varia lentamente sulla superficie. Sul vetro colora anche i bordi. 0 = disattivato. Funziona con qualsiasi preset con `specular` > 0. |

Consigli:

- **Metallo e colori scuri**: il metallo riflette il colore del fill, quindi un fill nero resta nero, senza riflessi.
  Sul nero usa `plastic`, i cui riflessi sono bianchi, oppure riduci `metalness` (es. `0.6`).
- **Bianco + `metal`** ⇒ cromo.
- **Colori d'ambiente**: il metallo riflette soprattutto `skyColor` e `groundColor`. Intonarli alla palette della pagina
  è il modo più rapido per cambiare il carattere dei riflessi (caldi, freddi, tema scuro).
- **Vetro e layer con più forme sovrapposte**: attraverso il vetro si vedono anche le forme interne del layer.
- **Vetro su vetro**: i nodi trasparenti sono ordinati dal più lontano al più vicino in base al loro centro. Dove due
  nodi di vetro si compenetrano, l'ordine può risultare sbagliato a tratti.
- **Rifrazione**: non c'è. Attraverso il vetro lo sfondo (solidi e pagina HTML) si vede senza deformazioni.

---

## 7. Wireframe

```js
wireframe: { mode: 'overlay', rings: 6, width: 1, color: '#ffffff', opacity: 0.6 }
```

Le linee sono gli **spigoli del solido**: contorno frontale, contorno posteriore e spigoli verticali solo sugli
angoli. Un angolo è un punto dove il contorno gira, verso l'esterno o verso l'interno, di almeno `cornerAngle` (40° di
default) in un tratto breve (pochi px): così contano anche le
curve molto strette, che a vista sono spigoli, mentre sulle curve ampie non si mettono spigoli (sarebbero un pettine
fitto). Ogni curva stretta riceve un solo spigolo, nel punto più acuto. Gli **anelli** sono tagli paralleli alla
faccia frontale, a distanza regolare lungo lo spessore: il contorno ripetuto dentro il solido, che rende leggibile la
profondità.

| Chiave          | Default     | Descrizione                                                                                                                                                                                                                       |
| --------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`          | `'none'`    | Vedi sotto.                                                                                                                                                                                                                       |
| `edges`         | `'all'`     | `'all'`: contorno frontale, posteriore, spigoli verticali e anelli. `'front'`: solo il contorno frontale.                                                                                                                         |
| `rings`         | `0`         | Numero di tagli tra fronte e retro, ignorato con `edges: 'front'` (`rings: 3` ⇒ tagli a 1/4, 2/4, 3/4 dello spessore).                                                                                                            |
| `width`         | `1`         | Spessore in px CSS (minimo 0.5), indipendente dalla densità di pixel dello schermo.                                                                                                                                               |
| `color`         | `'#ffffff'` | `[r, g, b]`, colore CSS o funzione del tema (vedi _Colori e tema_).                                                                                                                                                               |
| `opacity`       | `1`         | Opacità delle linee.                                                                                                                                                                                                              |
| `cornerAngle`   | `40`        | Gradi (1..180): rotazione minima del contorno che riceve uno spigolo verticale. Più basso ⇒ spigoli anche sugli angoli più aperti (es. `20` ⇒ angoli interni fino a 160°). Troppo basso e le curve ampie si riempiono di spigoli. |
| `intersections` | `false`     | Solo `overlay` / `hidden`: linea dove il solido entra in un altro solido (es. un layer che ruotando affonda in quello dietro). Vedi sotto.                                                                                        |
| `silhouette`    | `false`     | Solo `overlay` / `hidden`: linea sulla sagoma del solido, dove una parete vista di taglio finisce su qualcosa di più lontano. Il contorno delle pareti curve (taper, bend, forme curve), che nessuno spigolo segue. Vedi sotto.   |

| `mode`      | Solido                                 | Linee                                                  |
| ----------- | -------------------------------------- | ------------------------------------------------------ |
| `'none'`    | normale                                | nessuna                                                |
| `'overlay'` | normale, con il suo materiale          | sopra il solido, quelle dietro nascoste                |
| `'hidden'`  | invisibile (scrive solo la profondità) | solo quelle visibili: disegno tecnico a linee nascoste |
| `'xray'`    | non disegnato                          | tutte, comprese quelle posteriori e gli anelli interni |

- **Variante wireframe di uno schema** e **override per layer**: vedi
  [Varianti e override per layer](#varianti-e-override-per-layer-withwireframe) qui sotto.
- Con `hidden` e `xray` il materiale del nodo viene ignorato.
- Il **vetro** non nasconde le linee (non scrive la profondità): con `overlay` su un nodo `glass` si vedono anche il
  contorno posteriore e gli spigoli dietro, come in `xray`. Per il solo contorno usa `edges: 'front'`.
- In `hidden` ogni solido nasconde le linee che gli stanno dietro, anche quelle dei nodi vicini o dei figli: le linee
  "interrotte" sono le parti coperte. Per vederle tutte usa `xray`.
- Un solido `hidden` fa da schermo invisibile: nasconde tutto ciò che gli sta dietro, anche degli **altri** nodi
  (solidi, vetro, linee). Lì si vede lo sfondo della pagina.
- Le linee vengono disegnate per ultime, quindi restano nitide anche sopra il vetro.
- Con `opacity` sotto 1 le giunzioni tra segmenti vengono sfumate due volte (le estremità si sovrappongono): sulle
  curve, fatte di segmenti corti, la linea risulta più opaca che sui tratti dritti.
- Le linee stanno esattamente sulle superfici del solido; sono i solidi a essere spinti leggermente indietro nel test
  di profondità (depth bias). Sulle facce viste di fronte la spinta è minima (millesimi di px), quindi un altro nodo
  anche a 1 px davanti nasconde le linee. Sulle pareti viste di taglio la spinta cresce con l'inclinazione e copre lo
  spessore della linea, che quindi non si assottiglia ruotando. Linee molto spesse (oltre ~4 px di schermo per lato) su
  pareti quasi di taglio possono assottigliarsi un po'.
- **Linee d'intersezione** (`intersections: true`, `INTERSECTIONS.md`): calcolate sullo schermo, non sulla
  geometria. I solidi vengono disegnati una volta in più scrivendo solo l'id del nodo per campione, con una profondità
  propria senza depth bias (segue le superfici vere, anche le facce del bevel), poi un passaggio a tutto schermo
  disegna una linea dove due nodi si incontrano alla stessa profondità con un angolo tra le superfici. Dove un nodo copre l'altro (distanza in profondità) o dove due
  superfici parallele si toccano (es. un layer appoggiato su un altro: lì c'è già il contorno) non disegna nulla.
    - Stesso colore, spessore e opacità del wireframe del nodo. Basta che uno dei due nodi la abbia attiva; se ce
      l'hanno entrambi vale quello con indice minore.
    - Solo la parte visibile del taglio. Il vetro non partecipa (non scrive profondità), `xray` nemmeno (nessun
      solido).
    - Antialiasing dai 4 campioni del multisampling: a densità 1 le linee sottili sono un po' meno nitide di quelle
      del wireframe.
    - Costo solo se almeno un nodo opaco o `hidden` la attiva: due texture in più (id e profondità per campione, +24
      byte per pixel del canvas), i solidi elaborati due volte, un passaggio in più per gli id prima di quello
      principale (dove le linee a tutto schermo sono disegnate tra i solidi e vetro + wireframe).
    - Con `overlay` la linea segue l'incrocio vero, come gli spigoli del wireframe; il confine tra i colori dei due
      solidi segue invece il depth bias: su incroci molto radenti i due possono distare qualche px.
- **Linee di sagoma** (`silhouette: true`, `SILHOUETTE.md`): stesso passaggio a tutto schermo delle intersezioni.
  Su un prisma dritto la sagoma cade sempre su uno spigolo (contorno davanti o dietro, spigolo verticale); su una
  parete curva (taper, bend, contorni curvi) la sagoma si sposta sulla parete con la vista e nessuno spigolo la segue:
  senza questa linea un lato resta aperto ruotando.
    - Una linea dove una superficie ripida (oltre ~56° dallo schermo) finisce su qualcosa di più lontano: lo sfondo, un
      altro nodo, un'altra parte dello stesso nodo. Le facce viste di fronte non la disegnano (lì c'è già il contorno).
    - Stesso colore, spessore e opacità del wireframe del nodo che finisce.
    - Dove la sagoma corre accanto a uno spigolo già disegnato (bevel arrotondato, spigoli verticali) le due linee si
      sovrappongono: la linea risulta circa 1 px più spessa.
    - Contro lo sfondo la linea sta tutta sul solido (stesso spessore, mezza linea verso l'interno): i pixel dello
      sfondo non vengono mai cercati.
    - Costo: quello delle intersezioni, più qualche lettura per pixel dei solidi.
- Su solidi sottili conviene un numero basso di anelli: con `extrude: 100` e `rings: 20` le linee distano 5 px e si
  confondono.
- Costo: un segmento per lato del contorno per ogni livello (fronte, retro, anelli). Su contorni molto curvi e con molti
  anelli si arriva a decine di migliaia di segmenti, comunque disegnati in due draw call.

### Varianti e override per layer (`withWireframe`)

La prop `wireframe` del componente è solo il **default** dei nodi che non ne hanno uno: ogni nodo può avere il suo
`wireframe` (`props.wireframe ?? wireframe`), risolto e disegnato per nodo. Per non duplicare lo schema,
`withWireframe` (da `@utils/svg-3d-gpu`) ne crea una **variante**: copia l'albero e, su ogni nodo con
`layer`, applica gli override. Profondità, rotazioni e materiali restano definiti solo nello schema originale.

| Parametro      | Descrizione                                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------------------- |
| `shape`        | Schema originale (non viene modificato).                                                                       |
| `wireframe`    | Wireframe condiviso, assegnato a ogni nodo con `layer`.                                                        |
| `byLayer`      | `{ [layer]: Move3DGPUWireframe }`: chiavi del wireframe sovrascritte solo su quel layer (es. `rings`, `mode`). |
| `propsByLayer` | `{ [layer]: props }`: **altre** props del nodo sovrascritte solo nella variante (materiale, spessore, ombre…). |

Risultato per ogni nodo con `layer`:

```js
props: {
    ...props,                                              // dallo schema originale
    ...propsByLayer[props.layer],                          // override delle props del nodo
    wireframe: { ...wireframe, ...byLayer[props.layer] },  // override del wireframe
}
```

Regole:

- **`byLayer` agisce solo sul wireframe**, `propsByLayer` su tutto il resto. Un `wireframe` dentro `propsByLayer` viene
  ignorato (sovrascritto subito dopo): gli override del wireframe vanno in `byLayer`.
- Il merge è **superficiale**: `byLayer` fonde le chiavi del wireframe una per una, ma un `material` in `propsByLayer`
  sostituisce per intero quello dello schema (preset compreso: scrivi `{ preset: 'metal', roughness: 0.1 }`, non solo
  `{ roughness: 0.1 }`, altrimenti il preset torna `matte`).
- Un eventuale `wireframe` già presente nelle props dello schema originale viene **sostituito**, non fuso: il merge
  parte sempre dal `wireframe` condiviso.
- I nodi **senza `layer`** (gruppi) restano invariati; i loro figli vengono comunque visitati.
- Il colore dei solidi viene sempre dal fill dell'SVG: il materiale non ha un `color`.

Esempi:

```js
import { withWireframe } from '@utils/svg-3d-gpu';
import { schema } from './data';

// Disegno tecnico: linee nascoste, più anelli sul solido più spesso.
export const schemaWireframe = withWireframe({
    shape: schema,
    wireframe: {
        mode: 'hidden',
        width: 1,
        color: '#000000',
        cornerAngle: 20,
        intersections: true,
    },
    byLayer: {
        letter_d: { rings: 5 },
        letter_r: { rings: 1 },
    },
});

// Mix di modalità: un layer evidenziato, uno in trasparenza, uno senza linee.
export const schemaMixed = withWireframe({
    shape: schema,
    wireframe: { mode: 'overlay', color: '#000000', opacity: 0.6 },
    byLayer: {
        letter_d: { color: '#ff3300', width: 2, opacity: 1 },
        letter_o: { mode: 'xray', rings: 3 },
        letter_p: { mode: 'none' },
    },
});

// Override anche delle altre props, solo nella variante.
export const schemaGlass = withWireframe({
    shape: schema,
    wireframe: { mode: 'overlay', edges: 'front', color: '#ffffff' },
    propsByLayer: {
        letter_d: {
            material: { preset: 'glass', opacity: 0.3 },
            castShadow: false,
        },
        letter_r: { extrude: 40, range: 40, rotate: 'y' },
    },
});
```

Note:

- `intersections` e `silhouette` funzionano solo con `overlay` / `hidden`: su un layer passato a `xray` o `none`
  via `byLayer` vengono disattivati.
- Le linee d'intersezione e di sagoma sono un unico passaggio a tutto schermo, dimensionato sul **massimo** `width`
  tra i nodi che le attivano: un layer con linee spesse aumenta il costo del passaggio per tutti.
- Cambiare schema a runtime con lo stesso albero (es. da `schema` a `schemaWireframe`) mantiene la posa corrente dei
  nodi: le varianti di `withWireframe` sono pensate per questo.

### Colori e tema (`byTheme`)

Ogni colore del componente (`wireframe.color`, `skyColor`, `groundColor`, tipo `Move3DGPUColor`) può essere una
**funzione** `({ theme }) => colore`, eseguita quando la configurazione viene letta (costruzione della scena,
aggiornamento dell'ambiente) con il valore della prop `theme`. Lo schema resta una costante: cambia solo il risultato
della funzione. `byTheme` (da `@utils/svg-3d-gpu`) è la forma breve:

```js
import { byTheme, withWireframe } from '@utils/svg-3d-gpu';

export const schemaWireframe = withWireframe({
    shape: schema,
    wireframe: {
        mode: 'hidden',
        // Nero sul tema chiaro, bianco sul tema scuro.
        color: byTheme({ light: '#000000', dark: '#ffffff' }),
    },
});
```

Il tema arriva dalla pagina: `Move3DGpuVariants` è legato a `themeStore` (`@stores/theme`, aggiornato da `setTheme` in
`@componentLibs/utils/theme-color`) e passa `theme` a Move3DGPU. Usato da solo, Move3DGPU riceve `theme` come
qualsiasi altra prop (es. `bindProps` da un componente legato a `themeStore`).

Un cambio di tema ricostruisce la scena come un cambio di `wireframe` (triangolazione dei layer in cache, mesh e bevel
rifatti): il tema cambia di rado, ma se servisse si può aggiornare solo il buffer dei materiali, dove vive il colore.

---

## 8. Ombre

```js
shadow: { enabled: true, strength: 0.6, softness: 2, bias: 1, mapSize: 2048 }
```

Ombre portate dei solidi gli uni sugli altri, dalla luce di `lightDirection`. La luce è fissa rispetto a chi guarda,
mentre la scena ruota: durante l'orbit le ombre scivolano sui layer dietro. Disattivate di default.

| Chiave     | Default | Descrizione                                                                                                                                                                                                                                                                                                                                                                              |
| ---------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`  | `false` | Attiva le ombre.                                                                                                                                                                                                                                                                                                                                                                         |
| `strength` | `0.6`   | 0..1: quanta luce diretta toglie l'ombra. Con `1` resta solo la luce `ambient`: l'ombra non diventa mai nera, la sua intensità massima dipende da `ambient`.                                                                                                                                                                                                                             |
| `softness` | `2`     | Raggio di sfocatura del bordo in px CSS. `0` ⇒ il bordo più netto consentito dalla risoluzione della mappa.                                                                                                                                                                                                                                                                              |
| `bias`     | `1`     | Px CSS: una superficie più vicina di così a chi le fa ombra (lungo la luce) non viene ombreggiata. Evita l'"acne" e le ombre tra forme dello stesso layer (sfalsate di 0.02 px).                                                                                                                                                                                                         |
| `mapSize`  | `2048`  | Lato della shadow map in texel (256..4096). La mappa copre i solidi che proiettano: più grande ⇒ ombre più definite, più memoria (2048 ≈ 16 MB).                                                                                                                                                                                                                                         |
| `fitDepth` | —       | Px CSS, senza limite di default. I solidi più profondi di così entrano nella mappa solo fino a questa profondità (dalla faccia frontale). Le estrusioni molto profonde (es. `extrude: 2000`) allargano l'area coperta dalla mappa: con un limite le ombre sono più definite, ma la parte del solido oltre il limite non proietta e sulle sue pareti l'ombra finisce con un taglio netto. |

Per nodo (`castShadow` / `receiveShadow`):

- Proiettano ombra di default i solidi opachi visibili. Il **vetro** (opacità < 1) e i solidi `hidden` / `xray` del
  wireframe no. Con `castShadow: true` un nodo di vetro proietta un'ombra piena, uno `hidden` diventa uno schermo
  invisibile che fa ombra.
- Ricevono tutti di default, vetro compreso. Le linee del wireframe non ricevono.
- **Variante con ombre di uno schema**: `withLayerProps` (da `@utils/svg-3d-gpu`) copia lo schema e
  applica props per layer (`castShadow`, `receiveShadow`, `material`, ...) senza duplicarlo. Esempio con luce e ombre
  in un solo file: `src/js/pages/svg/rdp-gpu/data-shadow.js`.

Come funziona:

- **Shadow map**: un passaggio di sola profondità dal punto di vista della luce (proiezione ortografica), prima del
  render normale. Un'unica draw call: i nodi che non proiettano vengono scartati nel vertex shader.
- La mappa viene adattata a ogni frame ai solidi che proiettano. La dimensione cambia a scatti di 64 px e il centro si
  sposta di texel interi, così i bordi non tremolano durante l'orbit.
- Il bordo morbido viene da 16 campioni su un disco ruotato per pixel. Con `softness` entro un texel e mezzo (bordo
  netto) bastano 4 campioni su uno schema fisso: stesso risultato, un quarto delle letture.
- L'ombra toglie solo la luce diretta (diffusa e riflesso speculare). Riflessi d'ambiente e `ambient` restano: le
  superfici di metallo e plastica in ombra continuano a riflettere l'ambiente.
- Con la luce dal lato di chi guarda (`z > 0`) l'ombra cade **dietro** a chi la proietta, spostata in x/y secondo
  `lightDirection`. Una luce più radente (es. `[-1, -1, 0.6]`) allunga le ombre.
- Spenta (`enabled: false` o `strength: 0`) non costa nulla: nessun passaggio dalla luce e nessun campionamento, la
  mappa viene liberata.
- Non c'è un piano che riceve l'ombra dietro la composizione: sullo sfondo HTML non cade nulla.

---

## 9. Bevel

```js
bevel: { segments: 3, radius: 6, side: 'all', shading: 'flat' }
```

Smussa lo spigolo tra le pareti e le facce frontale / posteriore. Il profilo è un quarto di cerchio di raggio `radius`
diviso in `segments` facce piane:

```
segments: 1        segments: 2          segments: 3
cap ____           cap ____             cap ___
        \                  \_                 \_    15°
         \  45°              \  22.5°           \   45°
          | parete            |  67.5°            \  75°
          |                   |                    |
```

Con un numero dispari di facce c'è sempre una faccia centrale a 45°: `1` è un taglio netto in linea con il modulo, valori
alti avvicinano un arco (caso estremo, max `8`).

| Chiave            | Default    | Descrizione                                                                                                                                                                                                           |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `segments`        | `0`        | Facce del profilo, `0` ⇒ niente bevel.                                                                                                                                                                                |
| `radius`          | `0`        | Px con il disegno a `maxWidth`: larghezza **massima** del bevel sulla faccia (si riduce da solo, vedi sotto). Scala con il disegno.                                                                                   |
| `side`            | `'all'`    | `'all'`: davanti e dietro. `'front'`: solo davanti. `'back'`: solo dietro.                                                                                                                                            |
| `shading`         | `flat`     | `'flat'`: ogni faccia ha la sua normale, facce nette. `'smooth'`: normali sfumate lungo il profilo, la luce passa dalla parete alla faccia senza salti.                                                               |
| `cornerTolerance` | `0.25`     | Frazione di `radius`: un angolo concavo disegnato come arco con raggio di curvatura fino a `cornerTolerance × radius` è un angolo vivo (cornice). Archi più ampi restano archi. `0` ⇒ solo gli angoli disegnati vivi. |
| `corrections`     | vedi sotto | Correzioni per casi precisi (`gpu/bevel-corrections/`). `true` / `false`: tutte accese / spente. Un oggetto: accende o spegne quelle che nomina, le altre restano al default.                                         |

`corrections`, una chiave per correzione (tarate sui disegni attuali, possono cambiare con disegni nuovi). Spente: il flusso base
da solo, utile per il debug o per confrontarlo con un'altra preparazione del contorno.

| Correzione      | Default | Descrizione                                                                                                                                                                                                                                                                |
| --------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cut`           | `true`  | Taglia la punta di un attacco netto che va troppo lontano (fessura stretta, parte sottile). Spenta, la validazione riduce invece i lati dell'attacco: bevel più stretto lì.                                                                                                |
| `facing`        | `true`  | Misura lo spessore anche come distanza dal lato di fronte più vicino (quasi opposto). Spenta, dove il raggio di misura sfila oltre la fine di una parte di fronte il bevel cresce, la incrocia e la validazione lo dimezza a gradini: bevel frastagliato con raggi grandi. |
| `smoothMeasure` | `true`  | Leviga il raggio misurato lungo il contorno (media gaussiana, mai sopra la misura). Spenta, dove il raggio è limitato dallo spessore e il lato di fronte è inclinato i livelli ondeggiano.                                                                                 |

Parti sottili: dove la forma è più stretta di quanto serve al raggio (un'asta sottile, una punta) il bevel si stringe
sulla faccia, con gradualità, ma mantiene la **stessa profondità**: diventa più ripido invece di sparire, e lo spigolo
tra bevel e parete resta alla stessa quota su tutto il contorno. Una forma troppo piccola per qualunque bevel resta
senza.

Angoli e archi: gli angoli vivi o quasi vivi sono a **cornice**, gli archi no. Ogni angolo concavo (almeno 30°, anche
quasi parallelo al bordo) è un attacco: i suoi due lati sono bevel indipendenti che si incontrano con una giunzione
secca, come una cornice (con i lati di larghezza diversa dove una parte sottile si stacca dal corpo: il corpo tiene il
suo raggio fino all'angolo, la parte sottile ha il suo bevel più stretto). Vale anche per un piccolo raccordo concavo
(un nodo curvo di Inkscape) con raggio di curvatura fino a `cornerTolerance × radius`, comunque sia stato spezzato in
segmenti e qualunque sia lo spessore dei due lati: viene trattato come un unico angolo vivo. Un arco più ampio resta un
arco, e dove la forma si assottiglia lungo di lui il bevel si stringe con gradualità. Un arco stretto che svolta più di
120° (il fondo di una fessura) non è un angolo: restano angoli i suoi vertici vivi. Vicino
all'attacco (per un tratto lungo quanto il raggio) ogni lato ha un bevel di larghezza costante. Se la punta della
giunzione andrebbe troppo lontano (angoli molto stretti, lati molto diversi, fondo di una tacca) viene tagliata con una
piccola faccia, come lo smusso dell'angolo di una cornice.

Angoli: il raggio resta pieno anche negli angoli. Il contorno ridotto è un vero offset: le facce dei due lati si
incontrano sulla bisettrice (come gli angoli di una cornice), i tratti corti e le curve più strette del raggio
vengono assorbiti e diventano un angolo vivo.

Proporzionale al disegno: `radius` è la misura in px quando il disegno è largo `maxWidth`; a larghezze minori il bevel
(larghezza e profondità) si rimpicciolisce con il disegno. Il contorno ridotto è quindi lo stesso a ogni dimensione dello
schermo: le scelte del bevel (dove si stringe, quali angoli sono attacchi) non cambiano col resize. `extrude` invece resta
in px.

Profondità: è il raggio a schermo, uguale su tutto il layer, ma non va oltre metà di `extrude` (`side: 'all'`) o `extrude` (un
lato solo). Se `radius` supera questo limite il bevel continua ad allargarsi sulla faccia e diventa più piatto: es.
`extrude: 20`, `radius: 30` ⇒ (a `maxWidth`) profilo largo 30 px e profondo 10 px.

Wireframe con bevel: il contorno frontale / posteriore segue la faccia ridotta, una linea su ogni spigolo tra due facce
del bevel (nessuna ripetuta), i `rings` vengono distribuiti solo sulla parte dritta della parete, gli spigoli verticali
seguono il profilo.

- **Variante con bevel di uno schema**: `withBevel` (da `@utils/svg-3d-gpu`) applica lo stesso bevel a
  tutti i layer, `byLayer` lo cambia per layer (es. `{ letter_d: { segments: 0 } }` per toglierlo). Esempio:
  `src/js/pages/svg/rdp-gpu/data-bevel.js`.
- **Costo**: ogni faccia del profilo aggiunge una fascia di triangoli lungo tutto il contorno (con `segments: 3` circa
  3.6× i vertici della scena senza bevel). Profondità e normali del bevel sono in px: la geometria di una scena con
  bevel viene ricostruita quando cambia la scala del disegno (resize oltre lo 0.5%), ma il contorno ridotto (la parte
  costosa) è in cache e viene riusato. Le scene senza bevel non vengono ricostruite.

### Dove sta il codice del bevel

Il flusso è in `gpu/bevel.js` (`computeGroupBevel`): misura → transizione → validazione. Le **correzioni** (modifiche per
casi precisi, ognuno con problema, caso guida e come toglierlo in testa al file) sono moduli a parte in
`gpu/bevel-corrections/`, accese o spente da `bevel.corrections`. Il loro elenco è nel registro
`gpu/bevel-corrections/index.js`: per aggiungerne una basta il modulo, la chiave in `type.d.ts` e una voce lì.

| File                                      | Cosa fa                                                                                              |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `gpu/bevel.js`                            | Il flusso e i tipi (`BevelInputRing`, `RingInset`, `GroupBevel`...).                                 |
| `gpu/bevel-measure.js`                    | Misura: raggio di ogni vertice dallo spessore, lati degli attacchi.                                  |
| `gpu/bevel-junctions.js`                  | Riconosce gli attacchi (angoli concavi vivi e archi entro `cornerTolerance`).                        |
| `gpu/bevel-flat-sides.js`                 | Raggio costante sul primo tratto di ogni lato di un attacco: i livelli del profilo restano annidati. |
| `gpu/bevel-slope.js`                      | Transizione graduale del raggio lungo il contorno.                                                   |
| `gpu/bevel-validate.js`                   | Il contorno ridotto non deve incrociarsi né uscire dalla forma: riduzioni locali e globali.          |
| `gpu/bevel-offset.js`                     | Contorno ridotto da un raggio per vertice (i lati consumati collassano).                             |
| `gpu/bevel-corrections/index.js`          | Registro delle correzioni: default, risoluzione di `bevel.corrections`, chiave della cache, ordine.  |
| `gpu/bevel-corrections/cut.js`            | Correzione (`corrections.cut`): taglio della punta di un attacco che va troppo lontano.              |
| `gpu/bevel-corrections/facing.js`         | Correzione (`corrections.facing`): spessore anche dal lato di fronte più vicino.                     |
| `gpu/bevel-corrections/smooth-measure.js` | Correzione (`corrections.smoothMeasure`): levigatura del raggio misurato.                            |
| `gpu/bevel-profile.js`                    | Livelli del profilo tra faccia e parete, normali delle facce.                                        |
| `gpu/bevel-segments.js`                   | Utilità geometriche: griglia di segmenti, raggi, incroci.                                            |
| `gpu/bevel-mesh.js`                       | Bevel di ogni gruppo di anelli (in cache) e anelli di parete con i tagli.                            |
| `gpu/extrude.js`                          | `buildMesh`: usa i file sopra per emettere cap, fasce del bevel, pareti e linee del wireframe.       |

Le soglie sono costanti commentate in testa al file del passo o della correzione che le usa.
Il perché delle scelte, gli approcci già scartati e come verificare una modifica sono in `BEVEL.md`.

---

## 10. Preparazione dei path

```js
prepare: { normalize: 'auto', close: 6, open: 0 }
```

Un passo sul contorno del disegno **prima** della mesh, indipendente dal bevel: cap, pareti, wireframe, ombre e bevel
ricevono la forma preparata come se arrivasse dall'SVG. Tutto spento di default: senza `prepare` la geometria è quella
dell'SVG.

| Chiave      | Default | Descrizione                                                                                                                                                                                                                                  |
| ----------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `normalize` | `false` | Solo sul componente (agisce al parsing). Ricostruisce secondo la `fill-rule` i path che si autointersecano e i sottopath sovrapposti. `'auto'`: solo le forme con incroci, le altre restano identiche (consigliato). `true`: tutte le forme. |
| `close`     | `0`     | Px con il disegno a `maxWidth` (come `bevel.radius`). Chiusura: angoli concavi arrotondati con raggio `close`, fessure e buchi più stretti di `2 × close` riempiti.                                                                          |
| `open`      | `0`     | Px con il disegno a `maxWidth`. Apertura: angoli convessi arrotondati con raggio `open`, parti e ponti più sottili di `2 × open` tolti: una forma può spezzarsi in più pezzi o sparire.                                                      |

- **Per layer**: `close` e `open` valgono anche come prop del nodo (sostituiscono il valore del componente).
  `withPrepare` (da `@utils/svg-3d-gpu`) applica la stessa preparazione a tutti i layer, `byLayer` la
  cambia per layer. Esempio: `src/js/pages/svg/rdp-gpu/data-bevel.js`.
- **Ordine**: normalizzazione (parsing) → apertura → chiusura → bevel. Con entrambe, un ponte tolto dall'apertura può
  essere ricucito da una chiusura grande rispetto al vuoto che ha lasciato.
- **Con il bevel**: gli archi della chiusura non diventano mai attacchi, il bevel li segue come una curva. Con lo stesso
  valore raccordo e bevel hanno la stessa misura (es. `close: 6` con `radius: 6`).
- **Fuori dai raccordi il contorno resta quello dell'SVG**: i vertici che la preparazione non tocca tornano alle
  coordinate originali.
- **L'apertura cambia il disegno**: su testi minuti o tratti sottili un valore di qualche px li cancella. Meglio
  sceglierla layer per layer, partendo da valori piccoli.
- **Costo**: chiusura o apertura su tutto mob-01 o rdp ~0.2–0.4 s in Node, solo alla prima costruzione (poi dalla cache,
  la forma preparata è la stessa a ogni dimensione dello schermo). La normalizzazione `'auto'` costa una ricerca di
  incroci per forma, al parsing. Vertici della scena: +5–20% per gli archi.

### Dove sta il codice della preparazione

| File                       | Cosa fa                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `gpu/polygon/index.js`     | Micro-libreria poligonale (senza dipendenze): `normalizeRings`, `closeRings`, `openRings`, `hasCrossings`. |
| `gpu/polygon/quantize.js`  | Griglia intera (predicati esatti), micro-segmenti scartati.                                                |
| `gpu/polygon/crossings.js` | Incroci tra segmenti, hot pixel dello snap rounding.                                                       |
| `gpu/polygon/union.js`     | Unione con `nonzero` / `evenodd` / `positive`: il contorno senza incroci.                                  |
| `gpu/polygon/offset.js`    | Offset con giunti ad arco (come ClipperOffset).                                                            |
| `gpu/polygon/simplify.js`  | Doppioni, punti allineati e spine dopo il ritorno alle coordinate originali.                               |
| `gpu/prepare.js`           | `getPreparedGeometry`: apertura e chiusura di una forma, in cache.                                         |
| `gpu/svg-to-shapes.js`     | Normalizzazione al parsing (`normalize`).                                                                  |
| `gpu/bevel-junctions.js`   | Regola "arco ovunque": gli archi della chiusura non sono attacchi.                                         |

Scelte, verifica e limiti: `PREPARE.md`.

---

## 11. Bend

```js
bend: { angle: 60, range: 30, direction: 'horizontal', origin: 'center', max: 90, step: 3 }
```

La lastra si avvolge su un cilindro, oppure su una sfera con `direction: 'both'`. Spento di default (senza `bend` la geometria è quella di sempre). È una prop **dei
nodi** e si eredita: un nodo piega sé stesso **e i discendenti** come un unico spazio (i figli spostati in Z restano
concentrici); un discendente con un suo `bend` lo sostituisce per il suo sottoalbero. Per piegare tutto il disegno va
sul nodo di root (non c'è una prop del componente).

`angle` è la curvatura totale sulla lunghezza del box del nodo e dei discendenti lungo `direction` (360° = cilindro
chiuso); positivo ⇒ i bordi vanno indietro, negativo ⇒ vengono avanti.

**Sferico (`direction: 'both'`)**: la forma si curva in orizzontale e in verticale, tutti i bordi vanno indietro (o
avanti) come su una calotta. Resta fermo solo il punto `origin`; `angle` si misura sul lato più lungo del box, quindi
su un disegno largo il profilo orizzontale è quello di `'horizontal'`, con in più la stessa curvatura in verticale.
Gli angoli del box arrivano più lontano dei lati: oltre 180° dall'origine la forma passerebbe il polo opposto della
sfera e si sovrapporrebbe (un warning in console, abbassare `max`).

| Chiave      | Default        | Descrizione                                                                                                                                                               |
| ----------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `angle`     | `0`            | Gradi a riposo.                                                                                                                                                           |
| `range`     | `0`            | Gradi aggiunti con l'orbit: valore = `angle + range × delta / factor`, come la rotazione dei nodi (§5).                                                                   |
| `max`       | `360` (limite) | Limite del valore animato, in valore assoluto. La mesh viene tagliata per questo angolo: tenerlo basso.                                                                   |
| `step`      | `3`            | Gradi tra due piani di taglio (0.5..90). Più alto ⇒ meno vertici, curve più sfaccettate.                                                                                  |
| `origin`    | `'center'`     | Vocabolario di `anchorPoint`, oppure `{ x: 0..1, y: 0..1 }`. Conta solo la posizione lungo `direction`: la linea che resta ferma. Con `'both'`: il punto che resta fermo. |
| `direction` | `'horizontal'` | `'horizontal'` (etichetta di una lattina), `'vertical'` (foglio arrotolato dall'alto), gradi, oppure `'both'` (sfera).                                                    |

Il bend è attivo se `angle` o `range` è diverso da 0. Il box è quello del nodo più i discendenti, a riposo (lo stesso
di `anchorPoint`).

Come funziona: la mesh viene tagliata una volta, alla costruzione, con piani paralleli trasversali a `direction` (con
`'both'` una griglia: piani lungo x e lungo y); la
deformazione avviene nel vertex shader a ogni frame (solidi, wireframe, ombre). Animare l'angolo non ricostruisce
nulla.

```js
import { withLayerProps, withRootProps } from '@utils/svg-3d-gpu';

// Tutto il disegno: bend sul nodo di root, i discendenti lo ereditano.
const bent = withRootProps({
    shape: schema,
    props: { bend: { angle: 60, range: 40, max: 120 } },
});

// Solo la lettera r (e i suoi figli), arrotolata dall'alto.
const rolled = withLayerProps({
    shape: schema,
    propsByLayer: {
        letter_r: { bend: { angle: 90, direction: 'vertical', origin: 'top' } },
    },
});
```

Esempi: `data-deform.js` in `src/js/pages/svg/rdp-gpu/` e `mob-01-gpu/`: `*_with_bend` aggiunge a una variante il bend
sul nodo di root e gli override per layer; la pagina lo applica a tutte le varianti.

- **Costo** (rdp e mob-01 con bevel, 90°): bend di un nodo ~1.4× i vertici a `step: 3`, bend sul root ~1.26×;
  sferico sul root ~1.5× a `step: 3`, ~1.3× a `step: 5`. Costruzione: +10–65 ms in Node rispetto alla scena senza
  bend (70–80 ms).
- **`max`**: con `range` e `xLimit` / `yLimit` di default l'angolo raggiungibile è grande, quindi il taglio usa `max`.
  Abbassarlo al valore che serve davvero riduce i vertici.
- **Raggio più piccolo dello spessore**: con bend forte, ciò che sta dietro il fronte del proprietario a più del raggio
  si rovescia; un warning in console lo segnala alla costruzione.
- **Figli che ruotano dentro un bend**: ruotano dopo il bend, attorno al perno in piano. Con i soli spostamenti in Z
  e `offsetX` / `offsetY` il risultato è esatto.
- **Collisioni**: un nodo piegato può entrare in un vicino, come con le rotazioni (lo mostra
  `wireframe.intersections`).
- Bend annidati non si sommano: il più interno sostituisce quello ereditato.
- **`bend: false`**: il nodo e i discendenti escono dal bend ereditato e restano piatti (un discendente con un suo
  `bend` si piega comunque). Serve per i fondali molto profondi che finirebbero dietro l'asse del cilindro e si
  ribalterebbero: un fondale con `depth: -1200` all'orbit massimo va a ~2300 px dietro il root, mentre il raggio di
  mob-01 a 117° è ~970 px.

Scelte, formule, verifica e limiti: `DEFORM.md` (anche il twist, provato e tolto).

---

## 12. Taper

```js
taper: { mode: 'taper', scale: 0.6, curve: 's', center: 0.3, segments: 8 }
```

La sezione del solido scala lungo la profondità, la **faccia frontale non si muove mai**: visto di fronte il disegno è
quello di sempre, cambiano le pareti. Ogni forma scala attorno al centro del **proprio** box (le lettere di un layer
non scivolano verso il centro del layer). Statico: calcolato una volta con la mesh, non si anima con l'orbit. Spento di
default (`scale: 1`).

Due modi, a esclusione:

- **`taper`**: dal fronte (scala 1) al retro (scala `scale`). `curve: 'linear'` pareti dritte, `'s'` partenza e arrivo
  morbidi (la parete esce dritta dalle facce) con il cambio a metà in `center`.
- **`bulge`**: fronte e retro restano a scala 1, in `center` la sezione vale `scale` lungo un arco: sopra 1 una botte
  (effetto rotondità), sotto 1 una clessidra.

| Chiave     | Default    | Descrizione                                                                                                                                                                         |
| ---------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`     | `'taper'`  | `'taper'` \| `'bulge'`.                                                                                                                                                             |
| `scale`    | `1`        | 0.05..4. `taper`: scala del retro. `bulge`: scala in `center`. 1 = spento.                                                                                                          |
| `curve`    | `'linear'` | Solo `taper`: `'linear'` \| `'s'`.                                                                                                                                                  |
| `center`   | `0.5`      | 0..1 lungo la profondità, dal fronte al retro (limitato a 0.05..0.95). Flesso della S o picco dell'arco: 0.5 simmetrico, altrimenti attacco e decay diversi. Non usato da `linear`. |
| `segments` | `8`        | Fasce lungo la profondità per le curve (1..64): più fasce, parete più liscia. `linear` non ne ha bisogno.                                                                           |

```js
import { withTaper } from '@utils/svg-3d-gpu';

// Tutti i layer arrotondati, la lettera d resta dritta.
const rounded = withTaper({
    shape: schema,
    taper: { mode: 'bulge', scale: 1.25 },
    byLayer: { letter_d: { scale: 1 } },
});
```

Esempio: `src/js/pages/svg/rdp-gpu/data-taper.js`, variante _Wire/Bevel/Taper_ con il taper solo su `letter_d`,
`letter_r` e `letter_p` (`withLayerProps`) e le tre configurazioni (lineare, S, bulge) pronte da scambiare.

- **Con il bevel**: il bevel scala con la sezione (sul retro con `taper`, mai sulle facce con `bulge`).
- **Con il bend**: prima il taper, poi il bend piega il solido già rastremato.
- **`scale` sopra 1**: la forma esce dal suo contorno; forme vicine dello stesso layer possono compenetrarsi. Il volume
  delle ombre usa il box reale.
- **Costo** (rdp e mob-01): `linear` nessun vertice in più. Le curve moltiplicano i vertici delle pareti per
  `segments`: senza bevel ~×8 la scena a `segments: 8`, con bevel ~×2.8; costruzione in Node ~90–250 ms invece di
  ~20–125.

Scelte, formule, verifica e limiti: `TAPER.md`.

---

## 13. Esempio completo

```js
/**
 * @type {import('@commonComponent/move-3d-gpu/type').Move3DGPUChildren[]}
 */
export const schema = [
    {
        props: { depth: 200 },
        children: [
            {
                props: {
                    layer: 'letter_d',
                    material: 'metal',
                    wireframe: { mode: 'overlay', rings: 4, opacity: 0.5 },
                    depth: 100,
                },
                children: [
                    {
                        props: {
                            layer: 'letter_d_pieces',
                            material: 'glass',
                            depth: 40,
                            extrude: 8,
                        },
                    },
                    {
                        props: {
                            layer: 'letter_d_fill',
                            depth: 100,
                            initialDepth: 1,
                        },
                    },
                ],
            },
            {
                props: {
                    layer: 'letter_r',
                    material: { preset: 'metal', roughness: 0.15 },
                    depth: -100,
                    rotate: 'y',
                    anchorPoint: 'right',
                },
            },
        ],
    },
];
```

---

## 14. Problemi comuni

| Sintomo                         | Causa / soluzione                                                                                                                                                           |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Warning `layer "x" not found`   | L'id non esiste nell'SVG caricato, oppure il gruppo non ha `type="layer"`.                                                                                                  |
| Una forma manca                 | Ha solo `stroke` (convertila in percorso), oppure è nascosta, oppure ha `fill="none"`.                                                                                      |
| Forma nera inattesa             | L'elemento non ha `fill`: in SVG il default è nero.                                                                                                                         |
| Sfarfallio tra due nodi         | Due nodi con la stessa Z sovrapposti: distanziali con `initialDepth` o `depth`. Le forme dello **stesso** layer sono già separate in automatico, nell'ordine del documento. |
| Un figlio "entra" nel padre     | `extrude` del figlio maggiore della distanza in Z dal padre (vedi §5).                                                                                                      |
| Messaggio WebGPU non supportato | Browser senza WebGPU o senza adapter disponibili.                                                                                                                           |
| Ombra staccata o assente        | `shadow.bias` troppo alto per due solidi molto vicini: abbassalo. Puntini scuri sulle superfici (acne): alzalo.                                                             |
| Pareti o bordi dentro la forma  | Path che si autointerseca o sottopath sovrapposti (una stella con un solo path, un otto): `prepare.normalize: 'auto'` (§10).                                                |
