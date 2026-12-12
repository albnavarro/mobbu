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
