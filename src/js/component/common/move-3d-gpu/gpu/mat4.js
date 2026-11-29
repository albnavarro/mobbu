/**
 * Minimal column-major 4x4 matrices.
 *
 * Coordinate system is the css one: x right, y down, z toward the viewer. Rotations follow css `rotateX` / `rotateY`,
 * so values computed for the dom version can be used as they are.
 *
 * Every function takes an optional `out`: the render loop passes reused matrices, so a frame allocates nothing.
 */

/**
 * @typedef {Float32Array} Mat4
 */

/**
 * @param {Mat4} out
 * @returns {Mat4}
 */
const setIdentity = (out) => {
    out.fill(0);
    out[0] = 1;
    out[5] = 1;
    out[10] = 1;
    out[15] = 1;
    return out;
};

/**
 * @returns {Mat4}
 */
export const identity = () => setIdentity(new Float32Array(16));

/**
 * Out = a * b, every matrix read / written at an offset of its array (16 floats per matrix).
 *
 * The 16 floats of `out` must not overlap the ones of `a` or `b`.
 *
 * @param {Float32Array} a
 * @param {number} aOffset
 * @param {Float32Array} b
 * @param {number} bOffset
 * @param {Float32Array} out
 * @param {number} outOffset
 * @returns {Float32Array}
 */
export const multiplyAt = (a, aOffset, b, bOffset, out, outOffset) => {
    for (let column = 0; column < 4; column++) {
        const b0 = b[bOffset + column * 4];
        const b1 = b[bOffset + column * 4 + 1];
        const b2 = b[bOffset + column * 4 + 2];
        const b3 = b[bOffset + column * 4 + 3];

        for (let row = 0; row < 4; row++) {
            out[outOffset + column * 4 + row] =
                a[aOffset + row] * b0 +
                a[aOffset + 4 + row] * b1 +
                a[aOffset + 8 + row] * b2 +
                a[aOffset + 12 + row] * b3;
        }
    }

    return out;
};

/**
 * Out = a * b. `out` must not be `a` or `b`.
 *
 * @param {Mat4} a
 * @param {Mat4} b
 * @param {Mat4} [out]
 * @returns {Mat4}
 */
export const multiply = (a, b, out = new Float32Array(16)) => {
    return multiplyAt(a, 0, b, 0, out, 0);
};

/**
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {Mat4} [out]
 * @returns {Mat4}
 */
export const translation = (x, y, z, out = new Float32Array(16)) => {
    setIdentity(out);
    out[12] = x;
    out[13] = y;
    out[14] = z;
    return out;
};

/**
 * Css rotateX(deg).
 *
 * @param {number} degrees
 * @param {Mat4} [out]
 * @returns {Mat4}
 */
export const rotationX = (degrees, out = new Float32Array(16)) => {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    setIdentity(out);
    out[5] = cos;
    out[6] = sin;
    out[9] = -sin;
    out[10] = cos;
    return out;
};

/**
 * Css rotateY(deg).
 *
 * @param {number} degrees
 * @param {Mat4} [out]
 * @returns {Mat4}
 */
export const rotationY = (degrees, out = new Float32Array(16)) => {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    setIdentity(out);
    out[0] = cos;
    out[2] = -sin;
    out[8] = sin;
    out[10] = cos;
    return out;
};

/**
 * Depth range of `cssPerspective`: depth buffer value = k * (1 - near / distance), distance from the camera plane in
 * css px. Shared with the shader (intersection lines read the depth buffer back as distances).
 *
 * A far near plane keeps depth precision high around z = 0 (where the scene lives): with perspective 1000 the
 * resolution at z = 0 is ~0.0003px. Geometry closer than `near` to the camera is clipped.
 *
 * @param {number} perspective - Css px.
 * @returns {{ near: number; k: number }}
 */
export const getCssPerspectiveDepth = (perspective) => {
    const near = perspective * 0.25;
    const far = perspective + 5000;
    return { near, k: far / (far - near) };
};

/**
 * Projection equivalent to css `perspective: <perspective>px` with perspective-origin at the viewport center: a point
 * at z = 0 keeps its css px size, a point at z moves as `scale = perspective / (perspective - z)`.
 *
 * @param {object} params
 * @param {number} params.width - Viewport css px.
 * @param {number} params.height - Viewport css px.
 * @param {number} params.perspective - Css px.
 * @param {Mat4} [params.out]
 * @returns {Mat4}
 */
export const cssPerspective = ({
    width,
    height,
    perspective,
    out = new Float32Array(16),
}) => {
    const { near, k } = getCssPerspectiveDepth(perspective);

    out.fill(0);
    out[0] = (2 * perspective) / width;
    out[5] = (-2 * perspective) / height;
    out[10] = -k;
    out[11] = -1;
    out[14] = k * (perspective - near);
    out[15] = perspective;

    return out;
};
