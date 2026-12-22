/**
 * @type {{ priority: number; cb: import('./type').HandleFrameCallback }[]}
 */
const callbacks = [];

/**
 * Add callback
 *
 * @example
 *     ```javascript
 *     handleFrame.add(() => {
 *         handleNextTick.add(({ fps, time, delta }) => {
 *             // code
 *         });
 *     });
 *
 *     Loop request animation frame using handleNextTick:
 *     const loop = () => {
 *         handleNextTick.add(() => {
 *             // read from DOM
 *
 *             handleFrame.add(() => {
 *                 // write to the DOM
 *                 loop();
 *             });
 *         });
 *     };
 *
 *     handleFrame.add(() => loop());
 *
 *     To tick exactly after the request animation frame:
 *     mobbu.default('set', { deferredNextTick: true });
 *     ```;
 *
 * @param {import('./type.js').HandleFrameCallback} cb - Callback function
 * @param {number} [priority]
 */
const add = (cb = () => {}, priority = 100) => {
    callbacks.push({ cb, priority });
};

/**
 * Fire callback.
 *
 * Se una funzione lancia l'errore non è intercettato: quelle dopo di lei restano in coda e `nextTickFn`
 * (handle-frame.js) le riprende al loop successivo.
 *
 * @example
 *     ```javascript
 *        handleNextTick.fire({ time, fps, delta });
 *
 *     ```;
 *
 * @param {import('./type.js').HandleFrame} cb - Callback function
 */
const fire = ({ time, fps, delta }) => {
    if (callbacks.length === 0) return;

    callbacks.sort((a, b) => a.priority - b.priority);

    let fired = 0;

    try {
        for (const { cb } of callbacks) {
            fired++;
            cb({ time, fps, delta });
        }
    } finally {
        callbacks.splice(0, fired);
    }
};

/**
 * Execute callbacks after scheduling the request animation frame. Use this method to read data from the DOM. To execute
 * callbacks exactly after the request animation frame, set the global property deferredNextTick to true.
 *
 * @module handleNextTick
 */
export const handleNextTick = (() => {
    return { add, fire };
})();
