# Linee di sagoma (`wireframe.silhouette`)

Il wireframe disegna spigoli fissi della mesh: contorno davanti, contorno dietro, spigoli verticali sugli angoli vivi,
anelli. Su un prisma dritto la sagoma (il bordo che si vede ruotando) cade sempre su uno di questi spigoli. Su una
parete curva no: la sagoma è dove la superficie smette di guardare la camera, e quel punto si sposta sulla parete con
la vista. Con un taper a clessidra, un bend o un contorno curvo, ruotando, un lato del solido resta senza linea.

**Decisioni:**

- **Sullo schermo, non sulla geometria.** Dipende dalla vista: funziona con taper, bend e qualunque deformazione
  futura senza saperne nulla. Scartati gli spigoli di sagoma geometrici (per ogni spigolo le due facce adiacenti, linea
  dove una guarda la camera e l'altra no): esatti, ma con le pareti tagliate in fasce sono milioni di spigoli da tenere
  in un buffer.
- **Nel passaggio delle intersezioni.** Usa gli stessi dati (id del nodo e profondità per campione, dal passaggio
  degli id senza depth bias: `INTERSECTIONS.md`), lo stesso spessore, colore e opacità del wireframe del nodo.
- **Opzionale, per nodo.** Spento: pixel identici a prima (stessi passaggi, stessa logica).
- **Lo sfondo non si cerca mai.** Contro lo sfondo la linea sta tutta sul solido (§2).

Stato: **implementato**. Uso: README di Move3DGPU §7.

---

## 1. Il test

Per ogni coppia di pixel vicini (fino a metà dello spessore della linea, nelle 4 direzioni), per ogni campione: la
superficie in `front` finisce tra `front` e `back`, con `back` dietro?

1. Il nodo di `front` ha `silhouette` attivo.
2. La superficie è **ripida**: la pendenza della profondità, misurata dal pixel prima di `front` (stesso nodo), supera
   `MIN_SILHOUETTE_SLOPE` = 1.5 px di profondità per px sullo schermo (~56° dallo schermo). Le facce viste di fronte
   finiscono su un contorno già disegnato dal wireframe: nessuna linea.
3. `back` è lo **sfondo**, oppure è chiaramente più lontano della superficie continuata di un passo: più lontano di
   `MIN_SILHOUETTE_GAP` = 2 px e di più di un altro passo della sua pendenza. Una superficie liscia che si allontana
   (la profondità cresce un po' più in fretta a ogni passo) non disegna nulla.

La linea è del nodo che finisce. Il test si fa nei due versi, così anche il pixel dietro (un altro solido) copre la
sua metà delle linee spesse; le linee sottili (sotto ~1.5 px del dispositivo) stanno solo dal lato della superficie
che finisce. Dove c'è un'intersezione vince l'intersezione.

Costanti e codice: `isSilhouette` / `getSilhouette` in `gpu/shader.js`. Flag per nodo `material.flags.y`. Valore
globale `uniforms.lightDirection.w`: 0 spento (nessun nodo la attiva), altrimenti fin dove un pixel cerca una sagoma
contro lo sfondo (px del dispositivo, lo spessore intero della linea più larga).

## 2. Lo sfondo

Un pixel dello sfondo non disegna nulla e viene saltato subito. Una sagoma contro lo sfondo sta **tutta dal lato del
solido**: stesso spessore, spostata di mezza linea verso l'interno (1 px del dispositivo su Retina con `width: 1`).
Per questo verso lo sfondo un pixel del solido cerca fino allo spessore intero invece che fino a metà; oltre la metà
guarda solo i vicini che sono sfondo (una lettura).

Perché: nella prima versione la metà esterna delle linee larghe era disegnata dai pixel dello sfondo, che dovevano
cercare un solido tra i vicini (16 letture multisample per pixel a metà spessore 1). Lo sfondo è quasi tutto lo
schermo: su Safari (Retina, `width: 1`, linea di 2 px) il frame rate calava nettamente, su Chrome e Firefox no. Prova
decisiva: con `width: 0.5` (linea sottile, sfondo saltato) Safari tornava fluido. Le linee sottili non sono cambiate:
stavano già solo dal lato del solido.

Scartati: lo scissor attorno al disegno (identico, ma lo sfondo dentro il rettangolo costa come prima), la sola metà
interna (sagoma esterna spessa la metà delle altre linee).

**Ordine delle letture** sui pixel dei solidi (4 campioni × 4 direzioni × spessore): l'id del vicino e la distanza del
pixel si leggono una volta sola; se nessuno dei due nodi ha `silhouette` non si legge altro; il salto di profondità
(§1 punto 3, due valori già letti) si controlla prima della pendenza. Su una superficie che continua, cioè quasi
ovunque, bastano 2 letture per coppia di pixel invece di ~8. Da solo non bastava a Safari (il costo era lo sfondo).

## 3. Verifica

Render in Node (Dawn, PNG), scene di rdp e mob-01.

- **Spento**: Wire/Bevel/Correction di rdp (con taper bulge 0.7 su `letter_d` / `letter_r`) e di mob, con e senza
  bend, due pose: 8 render identici byte per byte a prima della modifica.
- **Acceso** (rdp, bulge 0.8 con 16 fasce su `letter_d` / `letter_r` / `letter_p`, tre pose fino a 40° di orbita):
  linee nuove sui contorni delle pareti curve che prima restavano aperti; nessuna linea sulle superfici lisce; nessun
  pixel tolto.
- **Riordino delle letture**: 27 render (rdp, bulge 0.8 con 16 fasce, tre pose, sagome spente / accese / senza taper,
  linee da 1, 2 e 4 px a densità 1) identici byte per byte a prima del riordino.
- **Linea tutta sul solido**: stessi 27 render. Identici con le sagome spente e con le linee sottili (1 px); con le
  linee da 2 e 4 px cambiano solo i pixel a cavallo della sagoma esterna, il disegno a occhio è lo stesso.
- **Safari** (utente, laptop Retina, rdp _Wire/Bevel/Taper_ con `width: 1`): con la versione definitiva gira molto
  meglio, nessuna differenza a occhio. Non provato su un monitor a densità 1 nel browser (solo nei render in Node).
- **Browser** (utente, rdp _Wire/Bevel/Taper_, bulge a clessidra in orbita): tutte le linee presenti, senza sbavature;
  soglie confermate.

## 4. Limiti

- **Linee doppie.** Dove la sagoma corre accanto a uno spigolo già disegnato (il bevel arrotondato vicino al suo
  contorno, gli spigoli verticali visti di taglio) le due linee si sovrappongono: la linea risulta ~1 px più spessa. Il
  passaggio non vede il wireframe (disegnato dopo).
- **Soglie fisse.** Una parete poco inclinata (sotto ~56°) che finisce non disegna la sagoma; gradini di profondità
  sotto 2 px nemmeno (le sagome nascono sfumate dove la distanza è piccola).
- **Risoluzione dello schermo.** Come le intersezioni: antialiasing dai 4 campioni, a densità 1 un po' meno nitide del
  wireframe.
- **Sagoma esterna spostata.** Contro lo sfondo la linea è mezza linea più all'interno del contorno disegnato dal
  wireframe (§2): dove le due si incontrano lo scarto è di mezza linea.
- **Spessore massimo.** La ricerca arriva al massimo a 4 px del dispositivo (`MAX_INTERSECTION_REACH`): una sagoma
  contro lo sfondo più larga di così viene troncata.
- **Costo.** Quello delle intersezioni (passaggio degli id con texture e profondità proprie, `INTERSECTIONS.md` §4),
  più qualche lettura per pixel dei solidi (§2); lo sfondo non costa nulla.
