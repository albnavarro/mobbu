# Linee d'intersezione: pass degli id senza depth bias

Le linee d'intersezione (`wireframe.intersections`, README di Move3DGPU §7) e le linee di sagoma (`SILHOUETTE.md`) sono calcolate
sullo schermo: per ogni campione, l'id del nodo visibile e la sua profondità. Questo documento spiega da dove
arrivano quei dati e perché non sono quelli del passaggio dei solidi.

Stato: **implementato** (2026-12-07). Uso: README di Move3DGPU §7.

---

## 1. Il problema

Segnalato su rdp _Wire/Bevel/Prepare_ (lettera D, ferma e in orbita): con il bevel attivo la linea d'intersezione
sembrava non tenere conto del bevel. Non si univa alle estremità degli spigoli delle facce del bevel, e su alcune
facce mancava del tutto.

Causa: le linee leggevano id e profondità del **passaggio dei solidi**. Lì i solidi hanno il depth bias
(`SOLID_DEPTH_BIAS` in `renderer.js`) che serve al wireframe per restare davanti: una spinta indietro che cresce con
l'inclinazione della superficie (pendenza × 4, fino a ~4 px a z = 0). Sulle facce viste di fronte è quasi nulla;
sulle facce del bevel e sulle pareti è molto più grande, e diversa per le due superfici che si tagliano.

Il bias non sposta solo la profondità letta: decide anche **quale nodo vince** il test di profondità, cioè dove cade
il confine tra gli id. Due superfici che si tagliano con un angolo piccolo (layer quasi paralleli, il caso tipico)
hanno un confine spostato di circa `differenza di bias / differenza di pendenza`: qualche px di schermo. Il
wireframe invece è esatto, per cui la linea non incontra più gli spigoli. Sulle facce ripide del bevel la differenza
è tale che l'incrocio non viene trovato e la linea manca.

Esempio misurato (scena sintetica, due lastre con bevel a 3 segmenti, una ruotata di 4° in Y, densità 2): con il bias
la linea è spostata di ~2 px CSS sulle facce frontali e un tratto sulla faccia a 45° del bevel manca. Il bevel
amplifica l'errore, ma c'è anche senza bevel (incroci radenti tra facce frontali, ~2 px).

## 2. La soluzione

Quando almeno un nodo disegna intersezioni o sagome, i solidi (opachi e `hidden`) vengono disegnati **una volta in
più**, in un passaggio solo per gli id (`nodeIdFragmentMain`):

- target dell'id (`r16uint`, come prima) e un **depth buffer suo**, entrambi multisample;
- **senza depth bias**: id e profondità seguono le superfici vere;
- niente colore e niente shading (il fragment shader scrive solo l'id).

Il passaggio delle linee legge id e profondità di questo passaggio. Il passaggio dei solidi torna uguale al render
senza intersezioni (pipeline `opaque` / `depthOnly`, con il bias): il colore e il test delle linee del wireframe non
cambiano.

Ordine del frame con le linee attive: passaggio degli id, poi il passaggio principale (solidi → linee a tutto
schermo → vetro e wireframe).

Le linee sono un draw **dentro il passaggio principale**, non un passaggio a parte: la profondità che campionano è
quella del passaggio degli id, non l'attachment del passaggio in corso (la pipeline ha `depthCompare: 'always'` e non
scrive profondità, serve solo a essere compatibile con il passaggio). Quando le linee leggevano la profondità dei
solidi serviva dividere il frame (solidi / linee / vetro e wireframe), salvando e ricaricando colore e profondità a 4
campioni tra un passaggio e l'altro; ora il frame con le linee è quello senza linee più il passaggio degli id e un
draw.

**Scartato:** scrivere una distanza esatta (`r32float`) dal passaggio dei solidi. La distanza è giusta, ma il confine
tra gli id resta quello spostato dal bias: sul confine le due distanze non si incrociano più e la linea sparisce quasi
del tutto. Serve che anche la visibilità sia decisa senza bias.

## 3. Verifica

Harness Node (Dawn) con il codice del modulo. Riferimento: il codice precedente con il depth bias azzerato (id e
profondità esatti, ma con il wireframe a tratti, inutilizzabile come render).

- **Scena sintetica** (lastre con e senza bevel; rotazioni di 4°, 8°, 15°, 35°; ferme e in orbita): pixel della
  linea a più di 3 px dal riferimento, prima / dopo: 768 / 0 (bevel, 4°), 397 / 0 (8°), 384 / 0 (15°), 392 / 0 (35°),
  480 / 0 (senza bevel, 4°). Tutti i casi dopo: 0.
- **Intersezioni spente**: render identici byte per byte a prima (scena sintetica, rdp _Wire/Bevel/Prepare_
  in orbita, _Color/Bevel/Wire/Prepare_, _Wire/Bevel/Correction_).
- **rdp _Wire/Bevel/Prepare_**: le linee in più stanno su contorni dove due layer si toccano davvero (fill dentro la
  lettera, pieces sul bevel), sopra spigoli già disegnati: nel render non cambia lo spessore.
- **Sagome** (rdp _Taper_): spariscono le bande grigie tra due spigoli vicini (gradini di profondità finti tra le
  facce del bevel, creati dal bias); in qualche tratto la sagoma contro lo sfondo si sposta di ~1 px del
  dispositivo.
- **Browser** (utente, Safari, rdp _Wire/Bevel/Prepare_): tutto ok.
- **Costo** (2400 × 1600 device px, 4× MSAA, Mac): con le linee ~2.10 ms per frame invece di ~2.01 (+5%); senza
  linee invariato.
- **Linee nel passaggio principale** (stesso harness, 14 scene: rdp _Prepare_ / _Correction_ / _Mixed_ / _Taper_ e
  sintetiche, con intersezioni, sagome, `width` 1–4, densità 1 e 2, linee spente): render identici byte per byte al
  frame diviso. Tempo per frame, prima / dopo (minimo di 3 serie da 300 frame): sintetica 35° 1.30 / 0.88 ms,
  sintetica con sagome e `width: 4` 4.19 / 3.70, rdp _Taper_ con sagome 3.48 / 3.30, rdp _Prepare_ 2.09 / 2.11
  (invariato, entro il rumore).

**Provato e scartato** (stesso output, ma più lento dell'1–7% nelle stesse misure): nello shader delle linee,
leggere i flag del materiale una volta per campione e passare alle sagome le distanze già lette per l'incrocio. Le
letture risparmiate sono solo sui pixel di confine; il codice in più pesa su tutti gli altri.

## 4. Limiti

- **Memoria.** Con le linee attive: target degli id (+8 byte per pixel del canvas) e depth buffer del passaggio
  degli id (+16 byte per pixel), entrambi a 4 campioni. Vengono creati al primo frame che ne ha bisogno e rilasciati
  quando nessun nodo disegna più linee o al resize.
- **Geometria due volte.** I vertici dei solidi vengono elaborati due volte (bend compreso); il fragment del
  passaggio degli id è banale.
- **Colore e linea possono non coincidere.** Con `overlay` il confine tra i colori di due solidi resta quello del
  passaggio con il bias; la linea d'intersezione segue quello vero (come gli spigoli del wireframe). Su incroci molto
  radenti i due possono distare qualche px.
- **Superfici coincidenti.** Senza bias, due superfici sullo stesso piano si contendono il pixel come prima (vince la
  prima disegnata, `depthCompare: 'less'`); le superfici parallele non disegnano comunque linee
  (`MIN_CROSSING_SLOPE`).
