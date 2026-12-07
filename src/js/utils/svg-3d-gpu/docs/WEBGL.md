# Fallback WebGL2: analisi esplorativa

Cosa comporterebbe un renderer WebGL2 di riserva quando WebGPU non è disponibile. **Nessun impegno**: nota da
riprendere eventualmente a lavoro finito, quando shader e feature saranno stabili. Oggi non vale la pena: ogni modifica
agli shader andrebbe fatta due volte.

Stato: **non implementato**. Senza WebGPU il componente mostra il messaggio `isUnsupported`.

---

## 1. Perimetro: cosa resta uguale

Su ~14k righe, l'API WebGPU compare solo in due file:

- `gpu/renderer.js` (~1300 righe): device, pipeline, buffer, texture, pass;
- `gpu/shader.js` (~670 righe): WGSL.

Tutto il resto (parser, triangolazione, extrude, bevel, `polygon/`, preparazione, deform lato CPU, materiali, `mat4`)
lavora sulla CPU e produce `Float32Array` indipendenti dall'API grafica. La geometria, e quindi l'impronta della mesh,
resta identica per costruzione.

Il contratto è già isolato: `Svg3DRenderer` espone `setMesh`, `resize`, `render`, `destroy`, e `createRenderer`
restituisce `null` se WebGPU manca. Il fallback sarebbe un `createRendererGl()` con la stessa interfaccia, provato in
`createRendererInstance` (`create-scene.js`) prima di `onUnsupported`. Il device lost corrisponde a
`webglcontextlost` / `webglcontextrestored`, sullo stesso contatore `rendererRestores`.

**Target: WebGL2.** WebGL1 non ha nel core texture intere, MRT e istanze.

## 2. Mappatura WebGPU → WebGL2

| Punto                                | WebGPU oggi                                             | WebGL2                                                                                                                                                                                                                      | Costo           |
| ------------------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Shader                               | WGSL                                                    | riscritto a mano in GLSL ES 3.00 (niente tint/naga: regola "no deps"). Meccanico (`select` → `mix`/ternario, `@interpolate(flat)` → `flat`), ma due sorgenti da tenere allineati                                            | medio, continuo |
| Wireframe                            | quad istanziato, 6 vertici, `vertex_index`              | `drawArraysInstanced` + `vertexAttribDivisor` + `gl_VertexID`                                                                                                                                                               | basso           |
| Blend premoltiplicato                | `blend` per pipeline                                    | `blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`, `premultipliedAlpha: true`                                                                                                                                                           | basso           |
| Ombre                                | `sampler_comparison`, `textureSampleCompareLevel`       | `sampler2DShadow` + `TEXTURE_COMPARE_MODE`                                                                                                                                                                                  | basso           |
| MSAA 4x                              | texture MSAA + `resolveTarget`                          | renderbuffer multisample + `blitFramebuffer`                                                                                                                                                                                | basso           |
| Compilazione async                   | `createRenderPipelineAsync`                             | `KHR_parallel_shader_compile` dove c'è, altrimenti uno scatto al primo frame                                                                                                                                                | basso           |
| `writeMask: 0` su un solo attachment | per target                                              | `OES_draw_buffers_indexed` (non ovunque), altrimenti un workaround                                                                                                                                                          | basso           |
| Storage buffer per nodo              | `models`, `materials`, `deforms` in `read-only-storage` | niente SSBO: data texture `RGBA32F` + `texelFetch` con `nodeIndex`; `texSubImage2D` a ogni frame per `models` e `deforms`. Gli UBO (~16 KB) reggono solo ~200 nodi                                                          | medio           |
| Profondità in clip space             | z 0..1, `depth32float`                                  | z −1..1: proiezioni di `mat4.js` (`getCssPerspectiveDepth`) e precisione su cui sono tarati i bias cambiano. `EXT_clip_control` dove c'è, altrimenti remap. Y invertita sui render target (uv dell'ombra, coordinate pixel) | medio, delicato |
| Depth bias                           | `depthBias` + `depthBiasSlopeScale` + `depthBiasClamp`  | `polygonOffset` **senza clamp**: senza `depthBiasClamp` le pareti radenti possono lasciar passare il wireframe dietro. Alternative: offset su `gl_FragDepth` (perde l'early-z) o accettarlo                                 | medio           |
| Limiti                               | `device.limits.maxTextureDimension2D`                   | `MAX_TEXTURE_SIZE`                                                                                                                                                                                                          | basso           |

## 3. Il nodo vero: linee d'intersezione

Il pass d'intersezione (`intersectionFragmentMain`) legge **campione per campione** `texture_multisampled_2d<u32>` (id
del nodo, `r16uint`) e `texture_depth_multisampled_2d`. In WebGL2:

- non si campionano texture multisample nello shader (niente `sampler2DMS` in GLSL ES 3.00);
- i formati interi non possono essere multisample (`renderbufferStorageMultisample` con formato intero e `samples > 0`
  → `INVALID_OPERATION`).

Opzioni:

1. **Pass separato a 1 campione**: la geometria ridisegnata su un target non MSAA con id e profondità. Un pass in più,
   e le linee perdono l'antialias che oggi viene dai 4 campioni (si può compensare con una copertura analitica, come
   approssimazione).
2. **Supersampling 2x** solo per quel pass: più fedele, pesante in memoria.
3. **Niente intersezioni nel fallback**: la scelta più onesta.

## 4. Livelli possibili

| Livello                   | Contenuto                                                                                     | Stima                                 |
| ------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------- |
| Statico                   | immagine o poster dell'SVG al posto del messaggio `isUnsupported`                             | quasi nullo                           |
| **Ridotto** (consigliato) | opachi, trasparenti, wireframe, ombre, bend; **senza** linee d'intersezione, bias senza clamp | ~1000–1300 righe renderer + ~500 GLSL |
| Parità                    | il ridotto più il pass d'intersezione rifatto (§3), bias ritarati, verifica visiva affiancata | il ridotto più una parte delicata     |

## 5. Costi nascosti

- **Doppia manutenzione degli shader.** Ogni ritocco (bend, iridescenza, ombre, materiali) va fatto due volte. La
  geometria resta identica (impronta lato CPU); la parità visiva no, va controllata ogni volta. È il parametro
  decisivo, più dello sforzo iniziale.
- **La verifica headless non si trasferisce.** Oggi in Node si usa npm `webgpu` (Dawn). Per WebGL in Node c'è solo
  `headless-gl`, che supporta WebGL1. Servirebbe un browser headless (Playwright o Puppeteer) come strumento di
  sviluppo, non come dipendenza del runtime.
- **Chi ne beneficia.** WebGPU manca soprattutto su Firefox in alcune piattaforme, su Safari e iOS precedenti alla 26,
  su GPU in blocklist e su Chrome in parte delle configurazioni Linux. La copertura cambia rapidamente: va
  ricontrollata prima di decidere.

## 6. Se si riprende

1. Ricontrollare la copertura WebGPU (§5): se il fallback serve ancora.
2. Partire dal livello **ridotto**: nuovo `gpu/renderer-gl.js` + `gpu/shader-gl.js`, stessa interfaccia
   `Svg3DRenderer`, scelta in `createRendererInstance` (`create-scene.js`).
3. In ordine: data texture per nodo → opachi + MSAA → clip space e bias → trasparenti → wireframe → ombre → bend.
4. Verifica visiva affiancata WebGPU / WebGL2 sulle pagine mob-01-gpu e rdp-gpu.
5. Solo dopo, valutare le linee d'intersezione (§3).
