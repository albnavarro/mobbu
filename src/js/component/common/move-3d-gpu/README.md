# Move3DGPU

Versione WebGPU di `Move3D`: a partire da un SVG creato in Inkscape costruisce **solidi estrusi** (uno per ogni forma
dei layer indicati) e li anima con la stessa logica di orbit e slittamento sull'asse Z della versione DOM. Shader WGSL
scritti a mano, nessuna libreria esterna.

Esempi d'uso:

- `src/js/pages/svg/rdp-gpu/` (`#rdp-01-gpu`)
- `src/js/pages/svg/mob-01-gpu/` (`#mob-01-gpu`)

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
- **Trasformazioni**: `transform` di layer, gruppi ed elementi (`matrix`, `translate`, `scale`, `rotate`, `skewX`,
  `skewY`), accumulate.
- **Colore**: `fill` da attributo o da `style`, ereditato dai gruppi.
    - Elementi senza fill ⇒ **nero** (default SVG).
    - Gradienti (`url(#...)`) ⇒ media dei colori degli `stop`.
    - Colori con nome, `rgb()`, `hsl()` sono supportati.
- **Regola di riempimento**: `fill-rule` (`nonzero` di default, `evenodd`): i buchi delle lettere sono gestiti.
- **Nascosti**: `display:none`, `visibility:hidden`, `opacity:0` vengono saltati.

Non supportato (limiti noti):

- `stroke`: i contorni non diventano geometria. In Inkscape converti i tratti in percorsi (_Path → Stroke to Path_).
- Trasparenze (`opacity`, `fill-opacity`): le forme sono opache. Per la trasparenza usa il materiale `glass`.
- `clipPath`, `mask`, `filter`, testo: ignorati (converti il testo in percorsi).

Tutti i layer condividono il sistema di coordinate dell'SVG, quindi **le posizioni sono già quelle del disegno**: non
serve posizionare i layer nello schema.

---

## 2. Uso nella pagina

```js
import { Move3DGPU } from '@commonComponent/move-3d-gpu/definition';
import { isWebGpuAvailable } from '@commonComponent/move-3d-gpu/gpu/renderer';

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

| Prop                   | Tipo                                  | Default                      | Descrizione                                                                                                                                                                                         |
| ---------------------- | ------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `svg`                  | `string`                              | `''`                         | Markup SVG completo.                                                                                                                                                                                |
| `shape`                | `Move3DGPUChildren[]`                 | `[]`                         | Lo schema (vedi sotto).                                                                                                                                                                             |
| `extrude`              | `number`                              | `20`                         | Spessore di default dei solidi, in px.                                                                                                                                                              |
| `material`             | `Move3DGPUMaterial`                   | `'matte'`                    | Materiale di default (vedi §6).                                                                                                                                                                     |
| `environmentIntensity` | `number`                              | `1`                          | Quanto pesa l'ambiente riflesso (metallo, plastica, vetro).                                                                                                                                         |
| `skyColor`             | `[r, g, b]` \| colore CSS             | `[1.2, 1.2, 1.25]`           | Colore del "cielo" riflesso (metà superiore dell'ambiente). Gli array sono lineari e ammettono valori sopra 1 (cielo più luminoso); le stringhe CSS (`'#ffd9a0'`, `'rgb(…)'`, nomi) vanno da 0 a 1. |
| `groundColor`          | `[r, g, b]` \| colore CSS             | `[0.3, 0.28, 0.26]`          | Colore del "terreno" riflesso (metà inferiore).                                                                                                                                                     |
| `ambient`              | `number` 0..1                         | `0.45`                       | Luce di base. Più basso ⇒ ombre più marcate sulle pareti.                                                                                                                                           |
| `lightDirection`       | `[x, y, z]`                           | `[-0.4, -0.6, 1]`            | Direzione della luce in spazio CSS (x destra, y **giù**, z verso chi guarda). Il default è luce dall'alto a sinistra.                                                                               |
| `getSvgWidth`          | `(size) => number`                    | larghezza intrinseca         | Larghezza in px del disegno. Riceve `{ viewportWidth, viewportHeight, intrinsicWidth, intrinsicHeight }`. Equivale alla regola CSS sulla larghezza dell'svg nella versione DOM.                     |
| `unsupportedMessage`   | `string`                              | `'WebGPU is not supported…'` | Messaggio mostrato dal componente se l'inizializzazione fallisce.                                                                                                                                   |
| `perspective`          | `number`                              | `700`                        | Equivalente di `perspective` CSS, in px.                                                                                                                                                            |
| `drag`                 | `boolean`                             | `false`                      | Orbit trascinando invece che seguendo il mouse.                                                                                                                                                     |
| `centerToViewoport`    | `boolean`                             | `false`                      | Calcola l'orbit rispetto al viewport invece che al componente.                                                                                                                                      |
| `xDepth` / `yDepth`    | `number` > 1                          | `20`                         | Sensibilità dell'orbit: più alto ⇒ rotazione più lenta.                                                                                                                                             |
| `xLimit` / `yLimit`    | `number`                              | `10000`                      | Rotazione massima della scena in gradi.                                                                                                                                                             |
| `factor`               | `number` > 1                          | `45`                         | Divisore dell'ampiezza: più alto ⇒ meno spostamento in Z e meno rotazione dei nodi.                                                                                                                 |
| `afterInit`            | `(element) => void`                   | noop                         | Chiamata al mount.                                                                                                                                                                                  |
| `onUpdate`             | `({ delta, deltaX, deltaY }) => void` | noop                         | Chiamata a ogni frame dell'orbit.                                                                                                                                                                   |

Le prop di geometria (`svg`, `shape`, `extrude`, `material`) ricostruiscono la scena quando cambiano. Le prop visive
(`perspective`, `ambient`, `lightDirection`, `environmentIntensity`, `skyColor`, `groundColor`) ridisegnano soltanto.

Quando il componente esce dallo schermo smette di disegnare (`IntersectionObserver`). Se nel frattempo qualcosa è
cambiato, ridisegna appena torna visibile.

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

| Prop                  | Tipo                       | Default         | Descrizione                                                                                                        |
| --------------------- | -------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `layer`               | `string`                   | —               | id del `g[type="layer"]`. Senza `layer` il nodo è un gruppo vuoto. Un id inesistente stampa un warning in console. |
| `extrude`             | `number`                   | prop `extrude`  | Spessore in px. `0` ⇒ lastra piatta (solo faccia frontale).                                                        |
| `material`            | `Move3DGPUMaterial`        | prop `material` | Vedi §6.                                                                                                           |
| `depth`               | `number`                   | `0`             | Spostamento in Z durante l'orbit (vedi §5). Negativo ⇒ va indietro.                                                |
| `initialDepth`        | `number`                   | `0`             | Z statica di partenza, in px.                                                                                      |
| `rotate`              | `'x' \| 'y' \| 'xy' \| ''` | `'x'`           | Asse della rotazione durante l'orbit (vedi §5).                                                                    |
| `anchorPoint`         | vedi sotto                 | `'center'`      | Perno della rotazione, sul bounding box del nodo e dei suoi figli.                                                 |
| `range`               | `number`                   | `20`            | Ampiezza della rotazione in gradi.                                                                                 |
| `initialRotate`       | `number`                   | `0`             | Rotazione sottratta: sposta il punto di riposo.                                                                    |
| `animate`             | `boolean`                  | `true`          | `false` ⇒ il nodo resta fermo su `initialDepth` (i figli continuano ad animarsi).                                  |
| `offsetX` / `offsetY` | `number`                   | `0`             | Traslazione in px. Di norma non serve: le posizioni vengono dall'SVG.                                              |
| `id`                  | `number \| string`         | —               | Ignorato, tenuto per compatibilità con gli schemi di `Move3D`.                                                     |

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

## 7. Esempio completo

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

## 8. Problemi comuni

| Sintomo                         | Causa / soluzione                                                                                                                                                           |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Warning `layer "x" not found`   | L'id non esiste nell'SVG caricato, oppure il gruppo non ha `type="layer"`.                                                                                                  |
| Una forma manca                 | Ha solo `stroke` (convertila in percorso), oppure è nascosta, oppure ha `fill="none"`.                                                                                      |
| Forma nera inattesa             | L'elemento non ha `fill`: in SVG il default è nero.                                                                                                                         |
| Sfarfallio tra due nodi         | Due nodi con la stessa Z sovrapposti: distanziali con `initialDepth` o `depth`. Le forme dello **stesso** layer sono già separate in automatico, nell'ordine del documento. |
| Un figlio "entra" nel padre     | `extrude` del figlio maggiore della distanza in Z dal padre (vedi §5).                                                                                                      |
| Messaggio WebGPU non supportato | Browser senza WebGPU o senza adapter disponibili.                                                                                                                           |
