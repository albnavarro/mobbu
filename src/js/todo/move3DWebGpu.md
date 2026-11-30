## Ipotesi di upgrade componente Move3DWebGPU.

3. Numero di segmenti della mesh configurabile per layer.
1. Override del colore per layer ipoteticamante con gradiente.
2. Ring a distanza progressiva/logaritmica
4. Ring su asse X e Y oltre che Z
    1. Le props possono diventare da rings a **ringsX**, **ringsY** e **ringsZ**.
5. Ipotesi su implementazione bevel. **Fatto**: prop `bevel` (README §9).
    1. Props: numero di faccie e raggio del bevel.
    2. Applicabile su **front/back/all**
    3. Considerare gestione del wireframe sulle faccie del bevel.
6. Wireframe **x-ray** con linee in background piú opache, si puó riutilizzare **x-ray** con materiale trasparente ?
7. Direzione dell'estrusione a scelta **up/down**, default **down** ( come ora ).
8. Estrusione mesh con opzione conica.
    1. props, **scale**: valore di scala della faccia estrusa.
9. Inclinazione della faccia estrusa, props **direction** e **angle**.
10. Esplorazione sulla possibilitá di applicare alla faccia estrusa una **curva sigmoide** dove inizio e fine sono tangenti all'ipotetica faccia del piano estruso.
    Si puó prevedere il centro della curva mobile e la direzione di applicazione **X** o **Y**.
11. Esplorazione sulla possibilitá di applicare **Twist / Bend / Taper** ai singoli gruppi.
