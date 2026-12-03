import { computeGroupBevel } from './bevel';
import { getCorrectionsKey } from './bevel-corrections';

/**
 * Bevel side of the mesh build (`./extrude.js`): the bevel of every ring group (cached) and the wall rings it is built
 * on.
 */

/**
 * Bevel of every ring group of a shape, by radius (svg units), corner tolerance, closing radius (`prepare.close`: its
 * arcs are not junctions) and corrections (`bevel.corrections`, `getCorrectionsKey`). A prepared shape is another
 * object (`./prepare.js`), so another entry. It does not depend on the screen size: a resize builds the mesh again
 * (depth and normals are in px) but reuses it.
 *
 * @type {WeakMap<object, Map<string, (import('./bevel').GroupBevel | null)[]>>}
 */
const bevelCache = new WeakMap();

/**
 * Bevel of a ring group, computed once per shape, group, radius, corner tolerance and corrections.
 *
 * @param {object} params
 * @param {object} params.geometry - Triangulated shape, the cache key.
 * @param {number} params.groupIndex
 * @param {import('./bevel').BevelInputRing[]} params.rings - Rings of the group.
 * @param {number} params.radius - Svg units.
 * @param {number} params.cornerTolerance - `bevel.cornerTolerance`, fraction of `radius`.
 * @param {import('./bevel-corrections').BevelCorrections} params.corrections - Other corrections, another entry.
 * @param {number} [params.close] - Radius of the closing of the outline (svg units, `prepare.close`).
 * @returns {import('./bevel').GroupBevel | null}
 */
export const getGroupBevel = ({
    geometry,
    groupIndex,
    rings,
    radius,
    cornerTolerance,
    corrections,
    close = 0,
}) => {
    let byKey = bevelCache.get(geometry);
    if (!byKey) {
        byKey = new Map();
        bevelCache.set(geometry, byKey);
    }

    const key = `${radius}:${cornerTolerance}:${close}:${getCorrectionsKey(corrections)}`;
    let bevels = byKey.get(key);
    if (!bevels) {
        bevels = [];
        byKey.set(key, bevels);
    }

    if (bevels[groupIndex] === undefined)
        bevels[groupIndex] = computeGroupBevel({
            rings,
            radius,
            cornerTolerance,
            corrections,
            close,
        });

    return bevels[groupIndex];
};

/**
 * Wall ring on the outline of the bevel: split where a junction is cut (`./bevel-corrections/cut.js`: the cut is a zero length edge
 * with the normal of the cut), the ring itself otherwise.
 *
 * @param {import('./extrude').WallRing} ring
 * @param {import('./bevel').BevelRing} bevelRing
 * @returns {import('./extrude').WallRing}
 */
export const getBevelWallRing = (ring, bevelRing) => {
    const { source, edgeSource } = bevelRing;
    if (!source || !edgeSource) return ring;

    return {
        x: bevelRing.x,
        y: bevelRing.y,
        edgeNormals: bevelRing.edgeNormals,
        startNormals: bevelRing.edgeNormals.map((normal, edge) =>
            edgeSource[edge] >= 0 ? ring.startNormals[edgeSource[edge]] : normal
        ),
        endNormals: bevelRing.edgeNormals.map((normal, edge) =>
            edgeSource[edge] >= 0 ? ring.endNormals[edgeSource[edge]] : normal
        ),
        source,
        original: ring,
    };
};
