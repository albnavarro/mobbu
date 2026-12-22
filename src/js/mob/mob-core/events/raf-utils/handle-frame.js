import { handleVisibilityChange } from '../visibility-change/handle-visibility-change.js';
import { handleCache } from './handle-cache.js';
import { handleNextTick } from './handle-next-tick.js';
import { handleNextFrame } from './handle-next-frame.js';
import { handleFrameIndex } from './handle-frame-index.js';
import { catchAnimationReject } from '../error-handler/catch-animation-reject.js';
import { loadFps } from './load-fps.js';
import { setCurrentFrame } from './frame-state.js';
import { eventStore } from '../event-store.js';
import { getTime } from './time.js';
import { useNextLoop } from '../../utils/next-tick.js';

/**
 * Frame massimo raggiunto dal contatore: al next tick riparte da 0 e tutte le chiavi in attesa sono spostate indietro
 * (`performFrameCounterReset`). Evita numeri troppo grandi in un loop che non si ferma mai.
 *
 * @type {number}
 */
const currentFrameLimit = 10_000_000;

/**
 * @type {number}
 */
const firstRunDuration = 2000;

/**
 * @type {boolean}
 */
let isFrameRunning = false;

/**
 * @type {import('./type.js').HandleFrameArray}
 */
const callback = [];

/**
 * @type {number}
 */
let time = getTime();

/**
 * Tempo del loop non arrotondato: somma dei delta tra i frame (vedi `render`). Parte da 0 al primo frame e non segue
 * l'orologio di sistema: il tempo perso nei lag e nelle pause non viene recuperato.
 *
 * @type {number}
 */
let loopTime = 0;

/**
 * Oltre questa durata (ms) un frame è considerato un lag (main thread bloccato, cambio di workspace, app in background
 * senza visibilitychange) e conta come un solo frame. Valore percettivo, costante a qualunque frame rate. Non è un frame
 * lento ma un'interruzione: resta fuori anche dalla misura dei cali di performance.
 */
const lagThreshold = 100;

/**
 * Timestamp dell'ultimo frame (tempo reale del browser), per calcolare la durata reale del frame.
 *
 * @type {number}
 */
let rawTime = getTime();

/**
 * @type {number}
 */
let timeElapsed = 0;

/**
 * Durata del frame corrente (ms), passata alle funzioni come `delta`: è il passo delle animazioni che avanzano per frame
 * (spring, lerp).
 *
 * - Non si usa `1000 / fps`: `fps` è una media dell'ultimo secondo, sbagliata prima della misura iniziale, dopo un calo
 *   di prestazioni e se il refresh cambia (INCOERENZA 102).
 * - Segue le regole di `time`, tranne alla ripartenza: `time` non avanza, `delta` vale un frame nominale. Con 0 il primo
 *   passo non muoverebbe nulla.
 * - Il valore iniziale non è mai letto: `render` lo calcola prima di eseguire le code.
 *
 * @type {number}
 */
let frameDelta = 0;

/**
 * ATTENZIONE: isStopped ha due significati:
 *
 * 1. Tab in background (da handleVisibilityChange)
 * 2. Loop fermo per mancanza di lavoro (da nextTickFn)
 *
 * Vale true anche prima del primo frame: il primo avvio è trattato come una ripartenza (il tempo dall'import non
 * conta).
 *
 * @type {boolean}
 */
let isStopped = true;

/**
 * Stable fps
 *
 * @type {number}
 */
let fps = 60;

/**
 * Fps di riferimento per rilevare i cali: il valore più alto raggiunto da `fps`, mai sotto 60.
 *
 * Non scende mai, è voluto. Un carico regolare (a 120Hz un frame perso su due, cioè 60fps esatti) dai frame non si
 * distingue da un cambio di monitor: se il riferimento scendesse, i segnali si spegnerebbero con il calo ancora in
 * corso. Il calo ha la precedenza: passando a uno schermo più lento i segnali restano alzati fino al ricaricamento
 * della pagina.
 *
 * @type {number}
 */
let maxFps = fps;

/**
 * @type {number}
 */
let frames = 0;

/**
 * @type {number}
 */
let fpsPrevTime = 0;

/**
 * @type {number}
 */
let currentFrame = 0;

/**
 * @type {boolean}
 */
let requiresMakeSomethingState = false;

/**
 * @type {boolean}
 */
let shouldMakeSomethingState = false;

/**
 * Real fps (rilevazione cali di performance).
 *
 * - `fps` é una media su 1s calcolata sul tempo compensato: stabile, ma lenta e cieca ai freeze.
 * - `realFps` é la media mobile delle durate reali (timestamp rAF grezzo) degli ultimi N frame.
 * - Media delle durate e non degli fps: la media degli fps sovrastima i frame veloci e nasconde i cali.
 * - Un frame oltre `lagThreshold` non entra: è un'interruzione (cambio di tab o di workspace, main thread bloccato), non un
 *   frame lento.
 * - Un solo frame lungo sotto la soglia non basta a segnalare un calo (vedi `updateRealFps`).
 * - Usato solo per should/mustMakeSomething, `fps` resta invariato.
 */

/**
 * Numero di frame nella finestra di misura.
 *
 * @type {number}
 */
const realFpsSamples = 10;

/**
 * @type {number[]}
 */
const frameDurations = Array.from({ length: realFpsSamples }, () => 0);

/**
 * @type {number}
 */
let frameDurationsCursor = 0;

/**
 * @type {number}
 */
let frameDurationsCount = 0;

/**
 * @type {number}
 */
let realFps = fps;

/**
 * Svuota la finestra.
 *
 * - Ripresa dopo loop fermo / tab in background: la durata del frame contiene il tempo di inattivitá.
 * - Finché la finestra non é piena non viene rilevato nessun calo.
 *
 * @returns {void}
 */
const resetRealFps = () => {
    frameDurationsCursor = 0;
    frameDurationsCount = 0;
};

/**
 * Calcola il valore reale degli fps correnti basandosi su un sample degli ultimi `realFpsSamples` frame. Aggiorna
 * `realFps` solo a finestra piena.
 *
 * @param {number} duration - Durata reale del frame in ms.
 * @returns {void}
 */
const updateRealFps = (duration) => {
    frameDurations[frameDurationsCursor] = Math.max(duration, 0);

    /**
     * Buffer circolare: il cursore ( indice usato da frameDurations ) passa alla posizione successiva.
     * Il modulo lo riporta a 0 dopo l'ultima posizione ( realFpsSamples - 1 ), quindi il prossimo frame sovrascrive il
     * piú vecchio.
     */
    frameDurationsCursor = (frameDurationsCursor + 1) % realFpsSamples;

    /**
     * Campioni validi nella finestra, massimo realFpsSamples.
     * L'array non viene mai svuotato: i vecchi valori restano e vengono sovrascritti uno alla volta ( buffer circolare
     * per performance ). `resetRealFps()` azzera cursore e count, quindi finché count < realFpsSamples i vecchi valori
     * non vengono letti.
     *
     * Il valore sale da 0 a realFpsSamples e poi resta fisso.
     * Torna a 0 solo con `resetRealFps()` ( primi 2s, tab in background, loop fermo ), poi risale una volta fino a
     * realFpsSamples.
     */
    frameDurationsCount = Math.min(frameDurationsCount + 1, realFpsSamples);

    /**
     * Se non raggiungiamo la finestra di 10 frame non facciamo nulla.
     */
    if (frameDurationsCount < realFpsSamples) return;

    /**
     * Somma ricalcolata ad ogni frame (10 elementi): nessun drift da somma incrementale in float.
     */
    let sum = 0;
    for (const value of frameDurations) sum += value;

    /**
     * Il frame piú lungo conta quanto il secondo: un blocco isolato non cambia la media, un calo ripetuto si.
     */
    const [longest, second] = frameDurations.toSorted((a, b) => b - a);
    sum += second - longest;

    if (sum > 0) realFps = (1000 * realFpsSamples) / sum;
};

/**
 * @returns {boolean}
 */
const isRealFpsReady = () => frameDurationsCount >= realFpsSamples;

/**
 * Calo forte: fps reali sotto i 3/5 del riferimento.
 *
 * @returns {boolean}
 */
const requiresMakeSomethingInstant = () =>
    isRealFpsReady() && realFps < (maxFps / 5) * 3;

/**
 * Calo medio: fps reali sotto i 4/5 del riferimento.
 *
 * @returns {boolean}
 */
const shouldMakeSomethingInstant = () =>
    isRealFpsReady() && realFps < (maxFps / 5) * 4;

/**
 * Alza il segnale di calo forte per 4 secondi.
 *
 * @returns {void}
 */
const startRequiresMakeSomething = () => {
    if (requiresMakeSomethingState || !requiresMakeSomethingInstant()) return;

    requiresMakeSomethingState = true;
    setTimeout(() => {
        requiresMakeSomethingState = false;
    }, 4000);
};

/**
 * Alza il segnale di calo medio per 4 secondi.
 *
 * @returns {void}
 */
const startShouldMakeSomething = () => {
    if (shouldMakeSomethingState || !shouldMakeSomethingInstant()) return;

    shouldMakeSomethingState = true;
    setTimeout(() => {
        shouldMakeSomethingState = false;
    }, 4000);
};

/**
 * Reset frame counter.
 *
 * - CurrentFrame > frame limit
 */
const performFrameCounterReset = () => {
    currentFrame = 0;
    setCurrentFrame(currentFrame);
    handleFrameIndex.updateKeys(currentFrameLimit);
    handleCache.updateFrameId(currentFrameLimit);
};

/**
 * Next tick function.
 *
 * Se una funzione di `useNextTick` lancia, `handleNextTick` conserva quelle rimaste e il next tick riprende nel loop
 * successivo (vedi `runFrame`).
 *
 * @returns {void}
 */
const nextTickFn = () => {
    /*
     * If currentFrame reach currentFrameLimit back to zero to avoid big numbers
     * execute the operation outside requestAnimationFrame if deferredNextTick is active
     */
    if (currentFrame >= currentFrameLimit) {
        performFrameCounterReset();
    }

    /*
        Fire next tick
        */
    let isInterrupted = true;

    try {
        handleNextTick.fire({ time, fps, delta: frameDelta });
        isInterrupted = false;
    } finally {
        if (isInterrupted) useNextLoop(nextTickFn);
    }

    /**
     * Get next callback
     */
    const nextFrames = handleNextFrame.get();
    for (const nextFrame of nextFrames) {
        callback.push(nextFrame);
    }

    /**
     * Next frame condition
     */

    /**
     * RequestAnimationFrame is ended, ready for another
     */
    isFrameRunning = false;

    if (
        callback.length > 0 ||
        handleFrameIndex.getAmountOfFrameToFire() > 0 ||
        handleCache.getCacheCounter() > 0 ||
        time < firstRunDuration
    ) {
        /**
         * Call Next animationFrame
         */
        initFrame();
    } else {
        isStopped = true;

        /**
         * - Non ci sono piu frame futuri.
         * - PerformReset non é necessario ( non abbiamo callback in coda da riallineare ) ).
         * - Avendo una cosa vuota basta resettare currentFrame per poter partire da un counter 0.
         */
        currentFrame = 0;
        setCurrentFrame(currentFrame);
        handleFrameIndex.resetFiredFrame();
        handleCache.resetFiredFrame();
    }
};

/**
 * Esegue le funzioni di `useFrame`, poi svuota la lista.
 *
 * - Le funzioni aggiunte durante il ciclo girano nello stesso frame.
 * - La lista si svuota qui e non a fine frame: le funzioni aggiunte dai callback di handleFrameIndex / handleCache (per
 *   esempio un tween avviato da un elemento dello stagger) restano per il frame successivo.
 * - Se una funzione lancia restano in lista quelle dopo di lei, per la ripresa (vedi `runFrame`).
 *
 * @returns {void}
 */
const fireCallback = () => {
    let fired = 0;

    try {
        for (const item of callback) {
            fired++;
            item({ time, fps, delta: frameDelta });
        }
    } finally {
        callback.splice(0, fired);
    }
};

/**
 * Code del frame, nell'ordine in cui girano.
 *
 * @type {(() => void)[]}
 */
const frameSteps = [
    fireCallback,
    () => handleFrameIndex.fire({ currentFrame, time, fps, delta: frameDelta }),
    () => handleCache.fire(currentFrame),
];

/**
 * Prossima coda da eseguire: diversa da 0 solo in un frame interrotto da un errore.
 *
 * @type {number}
 */
let currentStep = 0;

/**
 * Esegue le code del frame, poi passa al next tick.
 *
 * `try/finally`, non `try/catch`: un errore in una funzione non viene intercettato, resta visibile come errore non
 * gestito. Il frame però va finito, altrimenti `isFrameRunning` resta `true` e il loop non riparte più per tutta la
 * pagina (INCOERENZA 100).
 *
 * - Riprende al loop successivo, dalla coda interrotta e con le funzioni rimaste: stessi `currentFrame`, `time`, `fps` e
 *   `delta`.
 * - Non al rAF successivo: una funzione che lancia a ogni frame dimezzerebbe la frequenza di tutte le animazioni.
 * - Ogni coda toglie la funzione che ha lanciato, quindi la ripresa va sempre avanti. Un errore per loop.
 *
 * @returns {void}
 */
const runFrame = () => {
    let isInterrupted = true;

    try {
        for (const step of frameSteps.slice(currentStep)) {
            step();
            currentStep++;
        }

        isInterrupted = false;
    } finally {
        if (isInterrupted) useNextLoop(runFrame);
    }

    currentStep = 0;

    /**
     * Update currentFrame
     */
    currentFrame++;
    setCurrentFrame(currentFrame);

    const deferredNextTick = eventStore.getProp('deferredNextTick');

    if (deferredNextTick) {
        useNextLoop(nextTickFn);
    } else {
        nextTickFn();
    }
};

/**
 * @param {number} timestamp
 * @returns {void}
 */
const render = (timestamp) => {
    /**
     * Tempo del loop: somma dei delta reali, con due eccezioni.
     *
     * - IsStopped (ripartenza del loop o tab tornata visibile): il tempo trascorso non conta.
     * - Lag oltre `lagThreshold` (main thread bloccato, cambio di workspace del Mac, app in background senza
     *   visibilitychange): conta come un solo frame. Il tempo perso è assorbito e non recuperato: dal frame successivo
     *   il tempo torna a scorrere come quello reale, senza accelerazioni né salti successivi.
     *
     * Versione precedente: forzava il tempo a `tempo precedente + round(1000 / fps)` finché lo scarto superava 100ms, con velocità
     * falsata per tutta la sessione del loop (x2 al primo avvio a 120Hz). INCOERENZE §8 in test/docs.
     */
    timeElapsed = timestamp - rawTime;
    rawTime = timestamp;
    const isInterruption = timeElapsed > lagThreshold;
    const frameDuration = Math.round(1000 / fps);
    let delta = timeElapsed;
    if (isStopped) {
        delta = 0;
    } else if (isInterruption) {
        delta = frameDuration;
    }
    loopTime += delta;
    time = Math.round(loopTime);

    /**
     * Update frame counter for fps or reset id tab change.
     */
    if (isStopped) {
        fpsPrevTime = time;
        frames = 0;
        fps = eventStore.getProp('instantFps');
    } else {
        frames++;
    }

    frameDelta = isStopped ? 1000 / fps : delta;

    /**
     * Real fps:
     *
     * - TimeElapsed é la durata reale del frame (non arrotondata, non compensata).
     * - Primi 2s esclusi (caricamento pagina), come per `fps`.
     * - Interruzioni escluse: è la stessa regola con cui il tempo le assorbe. Copre anche i casi senza evento (cambio di
     *   workspace) e il ritorno alla tab quando `visibilitychange` arriva prima del frame.
     */
    if (isStopped || time <= firstRunDuration) {
        resetRealFps();
    } else if (!isInterruption) {
        updateRealFps(timeElapsed);
    }

    /**
     * - Calcolo FPS ogni secondo.
     * - Condizione time > fpsPrevTime + 1000 garantisce timeDelta > 1000,
     * - Quindi divisione sempre sicura.
     */
    if (!isStopped && time > fpsPrevTime + 1000) {
        /**
         * Calc fps Set fps when stable after 2 seconds otherwise use instantFps
         */
        fps =
            time > firstRunDuration
                ? Math.round((frames * 1000) / (time - fpsPrevTime))
                : eventStore.getProp('instantFps');
        fpsPrevTime = time;
        frames = 0;
    }

    if (fps > maxFps) maxFps = fps;

    /**
     * Start frame check for mustMakeSomething methods.
     */
    startRequiresMakeSomething();

    /**
     * Start frame check for shouldMakeSomething methods.
     */
    startShouldMakeSomething();

    /**
     * Reset props
     */
    isStopped = false;

    runFrame();
};

/**
 * Init new frame if is not running
 *
 * @returns {void}
 */
const initFrame = () => {
    if (isFrameRunning) return;

    requestAnimationFrame(render);
    isFrameRunning = true;
};

/**
 * Execute a callback within the first available request animation frame. Use this method to modify elements of the DOM
 */
export const handleFrame = (() => {
    /**
     * Calculate a precise fps
     */
    loadFps();

    /**
     * Stop timer when user change tab
     */
    handleVisibilityChange(({ visibilityState }) => {
        isStopped = visibilityState !== 'visible';
    });

    catchAnimationReject();

    // Call new requestAnimationFrame on event emit
    eventStore.watch('requestFrame', () => {
        initFrame();
    });

    /**
     * Get current fps
     *
     * @returns {number}
     */
    const getFps = () => fps;

    /**
     * Segnale di calo forte (sotto i 3/5 del riferimento), alzato per 4 secondi.
     *
     * @returns {boolean}
     */
    const mustMakeSomething = () => requiresMakeSomethingState; // eslint-disable-line unicorn/consistent-boolean-name -- public MobCore API name

    /**
     * Segnale di calo medio (sotto i 4/5 del riferimento), alzato per 4 secondi.
     *
     * @returns {boolean}
     */
    const shouldMakeSomething = () => shouldMakeSomethingState;

    /**
     * Add callback
     *
     * @example
     *     ```javascript
     *     handleFrame.add(({ fps, time, delta }) => {
     *         // code ...
     *     });
     *
     *     ```;
     *
     * @param {import('./type.js').HandleFrameCallback} cb - Callback function
     * @returns {void}
     */
    const add = (cb) => {
        callback.push(cb);
        initFrame();
    };

    return {
        add,
        getFps,
        mustMakeSomething,
        shouldMakeSomething,
    };
})();
