### Ipotesi di implementazione della propieta bevel.

componente:
src/js/component/common/move-3d-gpu/

entry point:
- src/js/pages/svg/mob-01-gpu/
- src/js/pages/svg/rdp-gpu/

Abbiamo giá provato a implementare il bevel ma con scarso successo, il bevel era troppo dettagliato ( ipotizzo troppi poligoni ) per con l'applicazione del materiale si notavano artefatti e il bevel nelle sue estremitá non era tangente alle superfici.

## Cosa propongo

Propongo di strutturare un bevel che sia coerente con il progetto non un bevel qualsiasi.
- Di base ci basta definire quante faccie avrá il bevel:
    1. 1 faccia sara semplicemente un taglio a 45gradi.
    2. 2 faccie sará un trinangolo
    3. 3 faccie sará un taglio a 45gradi e due faccie adiacenti che connettono la faccia di mezzo alla superficie
    4. poi tutto di conseguenza secondo questa logica.

Le propieta del bevel di base saranno una cosa simile a:
   1. numero di faccie
   2. diametro del raggio

In base a queste due propietá il bevel sará applicato solo se la dimensione della superfice lo consente.
Il wireframe se necessario sará disegnato sulle faccie del bevel senza ripetizioni ( per cui saranno linee interne )

Si puó anche pensare a una propietá che permette di applicare il bevel solo front, solo sul back o su entrambe ( default )

Per cui il bevel puo essere molto semplice e squadrato di base che é in linea con il modulo, oppure molto dettagliato come caso estremo.



