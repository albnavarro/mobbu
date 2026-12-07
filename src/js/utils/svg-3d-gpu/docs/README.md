# svg-3d-gpu

Libreria che trasforma un SVG creato in Inkscape in una **scena 3D WebGPU**: un solido estruso per ogni forma dei layer
indicati, con materiali, wireframe, bevel, preparazione dei contorni, taper, bend e ombre. Shader WGSL scritti a mano,
nessuna dipendenza.

La libreria **non decide come si muove la scena**. Costruisce la geometria e disegna i frame; il chiamante scrive la
matrice della scena e i valori animati dei nodi, poi chiede un frame. L'orbit di `Move3DGPU`
(`src/js/component/common/move-3d-gpu/`) è un esempio: un parallasse, uno scroll o un'animazione a tempo usano la stessa
libreria con un'interazione diversa.

Import: `@utils/svg-3d-gpu` (API pubblica, `index.js`).

---

## 1. Struttura

| Percorso          | Cosa contiene                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| `index.js`        | API pubblica: `createSvg3DScene`, helper dello schema, matrici, default della luce, `isWebGpuAvailable`.           |
| `create-scene.js` | Il controller: renderer (e device lost), parsing in cache, build, scala del disegno, opzioni, draw di un frame.    |
| `scene/nodes.js`  | `flattenShape`: dallo schema ad albero ai nodi piatti (`SceneNode`), props risolte con i default.                  |
| `scene/mesh.js`   | `buildSceneMesh`: mesh di tutti i nodi, pivot, taper, taglio del bend, gruppi di disegno, caster delle ombre.      |
| `scene/frame.js`  | `computeModels` (matrici dei nodi da `sceneMatrix` + valori) e `sortTransparentNodes`.                             |
| `scene/shadow.js` | `computeShadowProjection`: proiezione della luce adattata ai caster del frame.                                     |
| `scene/schema.js` | Varianti di uno schema senza copiarlo: `withBevel`, `withWireframe`, `withPrepare`, `withTaper`, `withDetail`, ... |
| `gpu/`            | Il motore: parser SVG, triangolazione, `polygon/`, extrude, bevel, deform, materiali, `mat4`, shader, renderer.    |
| `type.d.ts`       | Tipi dello schema e delle props (`Svg3DNodeProps`, `Svg3DMaterial`, `Svg3DBevel`, ...).                            |
| `docs/`           | Questo file e i documenti tecnici: `BEVEL.md`, `PREPARE.md`, `DEFORM.md`, `TAPER.md`, `SILHOUETTE.md`, ...         |

L'uso delle props (schema, materiali, wireframe, bevel, ombre...) è descritto nel README di Move3DGPU
(`src/js/component/common/move-3d-gpu/docs/README.md`): le props sono le stesse, lì passano dal componente.

## 2. Uso minimo

```js
import { createSvg3DScene, translation } from '@utils/svg-3d-gpu';

const scene = createSvg3DScene({
    canvas,
    // Con i tween di mobMotion: il draw nello stesso frame dei tween, dopo i loro subscriber.
    requestFrame: (callback) => MobCore.useFrame(() => callback()),
    onUnsupported: () => showFallback(),
});

scene.setOptions({ maxWidth: 1980, fitRatio: 0.8, perspective: 1000 });

if (await scene.init()) {
    const { nodes } = scene.build({
        svg, // markup
        shape, // schema ad albero (Svg3DChildren[])
        extrude: 20,
        material: 'matte',
        wireframe: { mode: 'none' },
    });

    scene.resize({ width, height }); // css px del canvas

    // Interazione: la scena intera e i valori di ogni nodo.
    translation(-panX, -panY, 0, scene.sceneMatrix);
    for (const node of nodes) node.values.depth = node.schema.depth ?? 0;
    scene.requestRender();
}

// Al destroy del componente.
scene.destroy();
```

## 3. Muovere la scena

Ogni frame il controller compone:

- **`sceneMatrix`** (`Float32Array` 4×4, column major, convenzioni css: x a destra, y in basso, z verso chi guarda):
  muove tutta la scena. L'orbit ci mette `rotateY(ax) rotateX(ay)`, un parallasse una traslazione (con la prospettiva
  i layer più vicini si spostano di più). Per costruirla: `multiply`, `rotationX`, `rotationY`, `translation`.
- **`node.values`** (`NodeValues`): `depth` (px, sommata a `initialDepth`), `rotateX` / `rotateY` (gradi, attorno al
  pivot `anchorPoint`), `bend` (gradi). A riposo: nessuna profondità né rotazione, il bend al suo `angle`.

Dopo averli scritti: `scene.requestRender()`. Le richieste che arrivano prima del draw già in coda non ne aggiungono
altri: i subscriber dei tween di un frame producono un solo draw, con i valori finali.

**Props proprie del componente.** Lo schema può avere props che la libreria non conosce (es. `rotate`, `range`,
`animate` dell'orbit): si estende `Svg3DNodeProps`, la libreria le lascia intatte in `node.schema`. Move3DGPU le risolve
una volta per nodo (`resolveNodeMotion`).

## 4. Bend animato

Il bend taglia la mesh in base all'angolo **più grande** che può raggiungere (`DEFORM.md` §3). Solo il chiamante sa
quanto si muoverà, quindi lo dice a `build` con `getMaxBendAngle(bend) => gradi`. Senza, il bend è fermo
(`getStaticMaxBendAngle`: `min(max, |angle|)`) e `range` non viene usato. Il significato di `range` è del componente:
Move3DGPU anima `angle + range × delta / factor` e passa `min(max, |angle| + |range| × deltaMax / factor)`
(`component/common/move-3d-gpu/utils.js`).

## 5. Ciclo di vita

| Metodo                      | Cosa fa                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `init()`                    | Crea il renderer. `false` (e `onUnsupported`) senza WebGPU o se fallisce.                                               |
| `isReady()`                 | Il renderer esiste.                                                                                                     |
| `build(geometry)`           | Parsing (in cache per svg e `normalize`), nodi, mesh. Restituisce `{ nodes, previousNodes, isSameTree }`.               |
| `resize({ width, height })` | Adatta il disegno al canvas, ricostruisce la mesh se la scala è cambiata (bevel, taper, prepare), dimensiona il canvas. |
| `setOptions(partial)`       | Dimensioni del disegno, luce, prospettiva, colori dell'ambiente, ombre (§6). Ridisegna.                                 |
| `getNodes()`                | I nodi correnti (`SceneNode`), per scrivere i `values`.                                                                 |
| `sceneMatrix`               | Matrice della scena, scritta dal chiamante (identità di default).                                                       |
| `requestRender()`           | Un draw per frame, con i valori di quel frame.                                                                          |
| `setVisible(isVisible)`     | Fuori schermo non disegna; una richiesta arrivata nel frattempo parte quando torna visibile.                            |
| `destroy()`                 | Rilascia renderer e buffer.                                                                                             |

Note:

- **`build` e `resize`** si chiamano in qualsiasi ordine. Con una dimensione già nota `build` riadatta il disegno (la
  scala può cambiare con un nuovo SVG) e costruisce la mesh. Prima del primo `resize` una scena con bevel o taper
  costruisce la mesh lì, perché dipende dalla scala.
- **`build` senza renderer** (device lost in ripristino): aggiorna i nodi, la mesh la costruisce il ripristino.
- **`isSameTree`**: stesso numero di nodi e stessi genitori (es. una variante che cambia solo materiali). Il chiamante
  può copiare i `values` di `previousNodes` invece di ripartire da riposo; Move3DGPU lo fa solo per i nodi animati.
- **Device lost** (driver, tab sospesa): il controller crea un nuovo renderer (al massimo 3 volte, poi
  `onUnsupported`) e ricostruisce la mesh dai nodi correnti. I `values` restano.
- **`requestFrame`**: default `requestAnimationFrame`. Con mobMotion va passato `MobCore.useFrame`: con
  `deferredNextTick: true` un next tick è un `setTimeout` dopo il frame, il canvas arriverebbe un frame dopo il DOM.

## 6. Opzioni (`setOptions`)

| Opzione                | Default              | Effetto                                                                          |
| ---------------------- | -------------------- | -------------------------------------------------------------------------------- |
| `maxWidth`             | `1980`               | Css px, larghezza massima del disegno; bevel e prepare sono dati a questa scala. |
| `fitRatio`             | `0.8`                | Frazione del canvas occupata dal disegno.                                        |
| `getSvgWidth`          | `fitWidth`           | Larghezza del disegno (sempre entro `maxWidth`).                                 |
| `perspective`          | `1000`               | Css px, come `perspective` in css.                                               |
| `ambient`              | `DEFAULT_AMBIENT`    | 0..1.                                                                            |
| `lightDirection`       | `[-0.4, -0.6, 1]`    | Verso la luce, spazio css, z > 0.                                                |
| `environmentIntensity` | `1`                  | >= 0, peso dei riflessi d'ambiente.                                              |
| `skyColor`             | `[1.2, 1.2, 1.25]`   | Colore o funzione del tema.                                                      |
| `groundColor`          | `[0.3, 0.28, 0.26]`  | Colore o funzione del tema.                                                      |
| `theme`                | `'light'`            | Tema dei colori dell'ambiente (quello dello schema va a `build`).                |
| `shadow`               | `{ enabled: false }` | `Svg3DShadow`.                                                                   |

## 7. Verifica

L'estrazione dal componente (2026-12-07) è stata verificata in Node senza browser (Dawn via npm `webgpu`, `linkedom`,
bundle esbuild con i path del `tsconfig`; vedi `BEVEL.md` §8). Tutte le varianti di rdp-gpu e mob-01-gpu, tema chiaro e
scuro, tre pose dell'orbit, renderizzate prima e dopo: pixel, mesh, matrici, deform e ombre identici byte per byte,
anche con un solo controller riusato per tutte le varianti in ordine diretto e inverso.
