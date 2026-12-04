/**
 * Growable float buffer: the output of the slicing (`./slice.js`, `./mesh.js`). A typed array written by index and
 * doubled when full, instead of a `number[]` filled one `push` at a time and converted at the end.
 *
 * - `Float32Array`: the final buffers, the ones of the GPU.
 * - `Float64Array`: the intermediate result between two families of planes (spherical bend). The second family cuts the
 *   exact values of the first one, rounded to float32 only once, at the end.
 */

/**
 * @typedef {object} FloatBuffer
 * @property {Float32Array | Float64Array} data - Valid up to `length`.
 * @property {number} length - Floats written.
 */

/**
 * @param {Float32ArrayConstructor | Float64ArrayConstructor} ArrayType
 * @param {number} [capacity] - Floats.
 * @returns {FloatBuffer}
 */
export const createFloatBuffer = (ArrayType, capacity = 1024) => ({
    data: new ArrayType(Math.max(1, capacity)),
    length: 0,
});

/**
 * Room for `count` more floats.
 *
 * @param {FloatBuffer} buffer
 * @param {number} count
 */
export const reserveFloats = (buffer, count) => {
    const needed = buffer.length + count;
    if (needed <= buffer.data.length) return;

    const ArrayType =
        /** @type {Float32ArrayConstructor | Float64ArrayConstructor} */ (
            buffer.data.constructor
        );
    const data = new ArrayType(Math.max(needed, buffer.data.length * 2));
    data.set(buffer.data.subarray(0, buffer.length));
    buffer.data = data;
};

/**
 * Floats `from .. to` of `source`, appended.
 *
 * @param {FloatBuffer} buffer
 * @param {Float32Array | Float64Array} source
 * @param {number} from
 * @param {number} to
 */
export const appendFloats = (buffer, source, from, to) => {
    reserveFloats(buffer, to - from);
    buffer.data.set(source.subarray(from, to), buffer.length);
    buffer.length += to - from;
};
