/**
 * JS twin of `deformVertex` in `../shader.js` (`DEFORM.md` §4): the same formulas, for the few points the CPU needs
 * (center of a glass node for the sorting, samples of a caster for the shadow map: `deformInto`) and for the checks
 * (`deformPoint`).
 *
 * Space: the local space of the node in px (`xy × scale`, z in px), the one the model matrix receives.
 *
 * Parameters of a node (`DEFORM_FLOATS` floats, the `Deform` struct of the shader):
 *
 * - 0..3 bend line: origin xy (px, space of the bend owner), unit direction xy. Direction `(0, 0)`: spherical bend
 *   (`direction: 'both'`), the direction is the radial one, from the origin point to the vertex.
 * - 4..7 bend offset: position of the node in the space of the bend owner xyz (px), curvature (rad / px, 0 = no bend).
 *
 * Spherical bend: the cylinder formula along the radial direction (`s` = distance from the origin point), every line
 * through the origin becomes a meridian of the sphere. The circles around the origin are scaled by
 * `(1 + κ z) × sinc(φ)` (radius `(R + z) sin φ` instead of `s`): only the tangential part of the normal changes.
 */

export const DEFORM_FLOATS = 8;

/**
 * Below this `|x|` the series of sin(x) / x: no division by ~0.
 */
const SINC_EPSILON = 1e-4;

/**
 * Smallest `1 + curvature × z` of the normals of a bend: behind the axis of the cylinder the solid turns inside out
 * (`DEFORM.md` §8), the normal stays finite.
 */
const MIN_BEND_STRETCH = 1e-3;

/**
 * Below this distance from the origin point (px) the radial direction of a spherical bend is any direction: there
 * `φ = 0`, position and normal do not depend on it.
 */
const MIN_RADIAL_LENGTH = 1e-6;

/**
 * `sin(x) / x` from a sine already computed.
 *
 * @param {number} x
 * @param {number} sinX - `Math.sin(x)`.
 * @returns {number}
 */
const sincOf = (x, sinX) =>
    Math.abs(x) < SINC_EPSILON ? 1 - (x * x) / 6 : sinX / x;

/**
 * @param {number} x
 * @returns {number}
 */
export const sinc = (x) => sincOf(x, Math.sin(x));

/**
 * @param {ArrayLike<number>} deforms
 * @param {number} node
 * @returns {boolean}
 */
export const isDeformed = (deforms, node) =>
    deforms[node * DEFORM_FLOATS + 7] !== 0;

/**
 * Bent position and normal of a point of `node`, written into `out` (position xyz, normal xyz) without allocations:
 * the form for the points computed every frame (`computeShadowProjection`, `sortTransparentNodes`). A node without
 * bend: the point as it is.
 *
 * @param {ArrayLike<number>} deforms
 * @param {number} node
 * @param {number} x - Px, local space of the node.
 * @param {number} y
 * @param {number} z
 * @param {number} nx - Normal.
 * @param {number} ny
 * @param {number} nz
 * @param {Float64Array | number[]} out - 6 floats.
 */
export const deformInto = (deforms, node, x, y, z, nx, ny, nz, out) => {
    const base = node * DEFORM_FLOATS;
    const curvature = deforms[base + 7];

    if (curvature === 0) {
        out[0] = x;
        out[1] = y;
        out[2] = z;
        out[3] = nx;
        out[4] = ny;
        out[5] = nz;
        return;
    }

    const originX = deforms[base];
    const originY = deforms[base + 1];
    const offsetX = deforms[base + 4];
    const offsetY = deforms[base + 5];
    const offsetZ = deforms[base + 6];

    // Space of the bend owner.
    const px = x + offsetX - originX;
    const py = y + offsetY - originY;
    const pz = z + offsetZ;
    const isSpherical = deforms[base + 2] === 0 && deforms[base + 3] === 0;
    const radial = isSpherical ? Math.hypot(px, py) : 0;
    const hasRadial = radial > MIN_RADIAL_LENGTH;
    const dx = isSpherical ? (hasRadial ? px / radial : 1) : deforms[base + 2];
    const dy = isSpherical ? (hasRadial ? py / radial : 0) : deforms[base + 3];
    const s = px * dx + py * dy;
    const t = -px * dy + py * dx;
    const phi = curvature * s;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const sinHalf = Math.sin(phi / 2);

    // Every sine once: `sinc` from the sines already computed.
    const sincPhi = sincOf(phi, sin);
    const bentS = s * sincPhi + pz * sin;
    const bentZ = pz * cos - s * sinHalf * sincOf(phi / 2, sinHalf);

    // n' = rot(φ) (n.s / (1 + κ z), n.t / tangential stretch, n.z): stretch 1 on a cylinder, (1 + κ z) sinc(φ) on a
    // sphere.
    const stretch = Math.max(MIN_BEND_STRETCH, 1 + curvature * pz);
    const tangentialStretch = isSpherical
        ? Math.max(MIN_BEND_STRETCH, stretch * sincPhi)
        : 1;
    const ns = (nx * dx + ny * dy) / stretch;
    const nt = (-nx * dy + ny * dx) / tangentialStretch;
    const bentNs = ns * cos + nz * sin;

    out[0] = originX + dx * bentS - dy * t - offsetX;
    out[1] = originY + dy * bentS + dx * t - offsetY;
    out[2] = bentZ - offsetZ;
    out[3] = dx * bentNs - dy * nt;
    out[4] = dy * bentNs + dx * nt;
    out[5] = -ns * sin + nz * cos;
};

/**
 * Bent position (and normal) of a point of `node`: `deformInto` with arrays, for the checks.
 *
 * @param {object} params
 * @param {ArrayLike<number>} params.deforms
 * @param {number} params.node
 * @param {[number, number, number]} params.position - Px, local space of the node.
 * @param {[number, number, number]} [params.normal]
 * @returns {{ position: [number, number, number]; normal: [number, number, number] }}
 */
export const deformPoint = ({
    deforms,
    node,
    position,
    normal = [0, 0, 1],
}) => {
    /**
    @type {number[]}
    */
    const out = [];
    deformInto(deforms, node, ...position, ...normal, out);

    return {
        position: [out[0], out[1], out[2]],
        normal: [out[3], out[4], out[5]],
    };
};
