/**
 * Minimal column-major 4x4 matrices.
 *
 * Coordinate system is the css one: x right, y down, z toward the viewer. Rotations follow css `rotateX` / `rotateY`,
 * so values computed for the dom version can be used as they are.
 */

/**
 * @typedef {Float32Array} Mat4
 */

/**
 * @returns {Mat4}
 */
export const identity = () => {
    const out = new Float32Array(16);
    out[0] = 1;
    out[5] = 1;
    out[10] = 1;
    out[15] = 1;
    return out;
};

/**
 * Out = a * b.
 *
 * @param {Mat4} a
 * @param {Mat4} b
 * @param {Mat4} [out]
 * @returns {Mat4}
 */
export const multiply = (a, b, out = new Float32Array(16)) => {
    for (let column = 0; column < 4; column++) {
        const b0 = b[column * 4];
        const b1 = b[column * 4 + 1];
        const b2 = b[column * 4 + 2];
        const b3 = b[column * 4 + 3];

        for (let row = 0; row < 4; row++) {
            out[column * 4 + row] =
                a[row] * b0 +
                a[4 + row] * b1 +
                a[8 + row] * b2 +
                a[12 + row] * b3;
        }
    }

    return out;
};

/**
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {Mat4}
 */
export const translation = (x, y, z) => {
    const out = identity();
    out[12] = x;
    out[13] = y;
    out[14] = z;
    return out;
};

/**
 * Css rotateX(deg).
 *
 * @param {number} degrees
 * @returns {Mat4}
 */
export const rotationX = (degrees) => {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const out = identity();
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
 * @returns {Mat4}
 */
export const rotationY = (degrees) => {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const out = identity();
    out[0] = cos;
    out[2] = -sin;
    out[8] = sin;
    out[10] = cos;
    return out;
};

/**
 * Projection equivalent to css `perspective: <perspective>px` with perspective-origin at the viewport center: a point
 * at z = 0 keeps its css px size, a point at z moves as `scale = perspective / (perspective - z)`.
 *
 * @param {object} params
 * @param {number} params.width - Viewport css px.
 * @param {number} params.height - Viewport css px.
 * @param {number} params.perspective - Css px.
 * @returns {Mat4}
 */
export const cssPerspective = ({ width, height, perspective }) => {
    /**
     * A far near plane keeps depth precision high around z = 0 (where the scene lives): with perspective 1000 the
     * resolution at z = 0 is ~0.0003px. Geometry closer than `near` to the camera is clipped.
     */
    const near = perspective * 0.25;
    const far = perspective + 5000;
    const k = far / (far - near);
    const out = new Float32Array(16);

    out[0] = (2 * perspective) / width;
    out[5] = (-2 * perspective) / height;
    out[10] = -k;
    out[11] = -1;
    out[14] = k * (perspective - near);
    out[15] = perspective;

    return out;
};
