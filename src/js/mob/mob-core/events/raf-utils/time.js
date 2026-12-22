/**
 * Tempo monotono in ms, stessa origine dei timestamp di `requestAnimationFrame`.
 *
 * @returns {number}
 */
export const getTime = () => performance.now();
