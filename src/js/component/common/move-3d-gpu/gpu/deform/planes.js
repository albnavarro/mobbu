/**
 * Planes of the slicing (`DEFORM.md` §3): how densely the mesh is cut for the bend. The mesh is cut once, for the
 * largest angle the bend can reach (`maxAngle`), so that between two planes it never turns more than `step`.
 */

/**
 * Most planes of one family: a safety limit against a tiny `step` on a huge angle.
 */
const MAX_PLANES = 2000;

/**
 * Evenly spaced planes (svg units), every `spacing` from `origin`, covering `min .. max`: planes
 * `dot(xy, direction) = constant` from the line of the origin. Children share the coordinates of the svg: their planes
 * fall on the same values.
 *
 * @param {object} params
 * @param {number} params.origin - Position of the origin line along the direction.
 * @param {number} params.spacing - Distance between two planes.
 * @param {number} params.min - Lowest value of the vertices to cut.
 * @param {number} params.max - Highest.
 * @returns {number[]} Sorted ascending.
 */
export const getUniformPlanes = ({ origin, spacing, min, max }) => {
    if (!(spacing > 0) || !Number.isFinite(min) || !Number.isFinite(max))
        return [];

    const first = Math.ceil((min - origin) / spacing);
    const last = Math.floor((max - origin) / spacing);
    const count = Math.min(MAX_PLANES, Math.max(0, last - first + 1));

    return Array.from(
        { length: count },
        (_, index) => origin + (first + index) * spacing
    );
};
