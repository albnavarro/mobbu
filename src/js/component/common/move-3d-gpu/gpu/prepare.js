import { closeRings, openRings } from './polygon/index';
import { triangulateContours } from './triangulate';

/**
 * Preparation of the outline of a layer (`prepare.open` / `prepare.close`, `PREPARE.md`), before the mesh: a step of
 * its own on the geometry of the drawing, independent of the bevel. The bevel, the walls, the caps and the wireframe get
 * the prepared shape as if it came from the svg.
 *
 * Order: opening (thin parts and bridges removed, convex corners rounded), then closing (concave corners rounded, gaps
 * filled). The other way round a filled gap would thicken a thin part and the opening would not remove it any more.
 */

/**
 * Prepared shape by open / close radius (svg units): computed once per shape, the same at every screen size.
 *
 * @type {WeakMap<object, Map<string, import('./triangulate').TriangulatedShape>>}
 */
const preparedCache = new WeakMap();

/**
 * Shape after the opening and the closing, the shape itself when both are 0. An opening can split a shape in more
 * pieces or remove it (no `indices`).
 *
 * @param {object} params
 * @param {import('./triangulate').TriangulatedShape} params.geometry - The cache key.
 * @param {number} params.open - Svg units, 0 = off.
 * @param {number} params.close - Svg units, 0 = off.
 * @param {number} params.arcLength - Svg units: max length of an arc step (the flattening resolution of the svg).
 * @param {number} params.minLength - Svg units: shorter edges are float noise (as in `getWallRing`, `./extrude.js`).
 * @returns {import('./triangulate').TriangulatedShape}
 */
export const getPreparedGeometry = ({
    geometry,
    open,
    close,
    arcLength,
    minLength,
}) => {
    if (!(open > 0) && !(close > 0)) return geometry;

    let byKey = preparedCache.get(geometry);
    if (!byKey) {
        byKey = new Map();
        preparedCache.set(geometry, byKey);
    }

    const key = `${open}:${close}`;
    const cached = byKey.get(key);
    if (cached) return cached;

    const options = { arcLength, minLength };
    const rings = geometry.rings.map(({ points }) => points);
    const prepared = triangulateContours(
        closeRings(openRings(rings, open, options), close, options),
        'nonzero'
    );

    byKey.set(key, prepared);
    return prepared;
};
