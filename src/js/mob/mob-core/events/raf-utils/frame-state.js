/**
 * Contatore dei frame del loop: scritto da handle-frame.js, letto da handleFrameIndex e handleCache.
 *
 * - Scritto a ogni frame: una variabile di modulo con getter e setter, nessun osservatore (nessuno lo osserva).
 * - Modulo separato: handle-frame.js importa già handleFrameIndex e handleCache, un getter lì creerebbe un import
 *   circolare.
 * - Prima era la prop `currentFrame` di eventStore scritta con `quickSetProp` (rimosso dallo store,
 *   test/docs/INCOERENZE.md voce 57).
 */

/**
 * @type {number}
 */
let currentFrame = 0;

/**
 * @returns {number}
 */
export const getCurrentFrame = () => currentFrame;

/**
 * @param {number} value
 * @returns {void}
 */
export const setCurrentFrame = (value) => {
    currentFrame = value;
};

/**
 * Distanza in frame valida per una chiave di handleFrameIndex e handleCache (INCOERENZA 105).
 *
 * Le code cercano la chiave esatta: una distanza decimale, `NaN` o `Infinity` crea una chiave che il contatore non
 * raggiunge mai, la funzione non gira e il loop resta acceso per sempre.
 *
 * - Decimale: arrotondato all'intero più vicino, come fa lo stagger (`getEachByFps`).
 * - `NaN`, `Infinity`: prima distanza disponibile, con un warning. La funzione gira comunque.
 *
 * @param {number} frame
 * @param {number} minFrame - 0, oppure 1 se il frame corrente è già stato eseguito.
 * @returns {number}
 */
export const sanitizeFrame = (frame, minFrame) => {
    const rounded = Math.round(frame);
    if (Number.isFinite(rounded)) return Math.max(rounded, minFrame);

    console.warn(
        `MobCore raf-utils: frame must be a finite number, received ${frame}. The first available frame is used.`
    );

    return minFrame;
};
