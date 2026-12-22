/**
 * @type {import('./type.js').HandleFrameCallback[]}
 */
const callbacks = [];

/**
 * Add callback
 *
 * @example
 *     ```javascript
 *     const loop = () => {
 *         handleNextFrame.add(({ fps, time, delta }) => {
 *             // code
 *             loop();
 *         });
 *     };
 *
 *     handleFrame.add(() => loop());
 *
 *     ```;
 *
 * @param {import('./type.js').HandleFrameCallback} callback - Callback function
 */
const add = (callback) => {
    callbacks.push(callback);
};

/**
 * Reset callback
 *
 * @returns {import('./type.js').HandleFrameArray}
 */
const get = () => {
    const callbackArray = [...callbacks];
    callbacks.length = 0;
    return callbackArray;
};

/**
 * Execute a callback to the next available frame allowing the creation of a request animation frame loop
 *
 * @module handleNextFrame
 */
export const handleNextFrame = (() => {
    return { add, get };
})();
