/**
 * Offset with round joins (as ClipperOffset): every edge becomes a parallel copy at `delta`, the copies are joined
 * vertex by vertex. The raw result crosses itself (concave corners, parts thinner than the offset): the union with the
 * `positive` fill rule (`./union.js`) keeps the true outline.
 *
 * - Corner convex for the offset (it opens a gap between the two copies): an arc around the vertex. The arc is made of
 *   segments tangent to the circle (its vertices at `|delta| / cos(step / 2)`): offset back by the same amount, every
 *   segment passes through the vertex again, so an offset there and back gives the original corner (no chamfer).
 *   Steps: at most `MAX_ARC_STEP` and `arcLength` long. A turn within one step is a plain miter point (smooth curves).
 * - Corner concave for the offset: the two copies are joined through the vertex (Clipper: the only simple way to clean
 *   out reversals of over-shrunk parts with the union; without it, at any angle, a small shape shrunk beyond its
 *   size leaves spurious pieces). The miter point m, where the two copies meet, is added on both copies (`m -> copy
 *   end -> vertex -> copy start -> m`) when it lies on them: the same path for the union, but m is computed, not left
 *   to the union. Two nearly parallel copies cross at a point that the grid rounding moves by `unit / turn` along them
 *   (0.005 svg units for a 0.5° turn), beyond the snap back to the original; the vertices of a tangent arc, offset
 *   back, land this way exactly on its center.
 *
 * Rings must be oriented (outer positive area, holes negative): (dy, -dx) is the outward normal of the solid, a
 * positive `delta` grows the shape, a negative one shrinks it.
 */

/**
 * Max angle of an arc step. Below 30° (`SPLIT_ANGLE` of `../bevel-junctions.js`): a vertex of an arc is never a sharp
 * junction for the bevel.
 */
const MAX_ARC_STEP = (10 * Math.PI) / 180;

/**
 * Reversals: the outline goes back on itself (cos of the turn).
 */
const REVERSAL_COS = -0.999;

/**
 * Raw offset of every ring (crossing itself), rounded to the grid.
 *
 * @param {number[][]} rings - Grid units, oriented.
 * @param {number} delta - Grid units, positive outward.
 * @param {number} arcLength - Grid units, max length of an arc step.
 * @returns {number[][]}
 */
export const offsetRings = (rings, delta, arcLength) => {
    const maxStep = Math.min(
        MAX_ARC_STEP,
        arcLength > 0 ? arcLength / Math.abs(delta) : MAX_ARC_STEP
    );

    return rings.map((points) => {
        const count = points.length / 2;

        /**
         * Outward unit normal and length of every edge (index -> index + 1).
         */
        const normals = new Float64Array(count * 2);
        const lengths = new Float64Array(count);
        for (let index = 0; index < count; index++) {
            const next = (index + 1) % count;
            const dx = points[next * 2] - points[index * 2];
            const dy = points[next * 2 + 1] - points[index * 2 + 1];
            const length = Math.hypot(dx, dy) || 1;
            normals[index * 2] = dy / length;
            normals[index * 2 + 1] = -dx / length;
            lengths[index] = length;
        }

        /**
        @type {number[]}
        */
        const result = [];

        /**
         * @param {number} x
         * @param {number} y
         */
        const push = (x, y) => {
            const rx = Math.round(x);
            const ry = Math.round(y);
            const last = result.length - 2;
            if (last >= 0 && result[last] === rx && result[last + 1] === ry)
                return;
            result.push(rx, ry);
        };

        for (let index = 0; index < count; index++) {
            const previous = (index - 1 + count) % count;
            const px = points[index * 2];
            const py = points[index * 2 + 1];
            const n1x = normals[previous * 2];
            const n1y = normals[previous * 2 + 1];
            const n2x = normals[index * 2];
            const n2y = normals[index * 2 + 1];
            const cos = n1x * n2x + n1y * n2y;
            const sin = n1x * n2y - n1y * n2x;

            if (sin * delta < 0 && cos > REVERSAL_COS) {
                // Concave for the offset: through the vertex, the miter point on both copies when it lies on them.
                const overhang = (Math.abs(delta) * Math.abs(sin)) / (1 + cos);
                const miter = delta / (1 + cos);
                const hasMiter =
                    overhang <= Math.min(lengths[previous], lengths[index]);
                const mx = px + (n1x + n2x) * miter;
                const my = py + (n1y + n2y) * miter;

                if (hasMiter) push(mx, my);
                push(px + n1x * delta, py + n1y * delta);
                push(px, py);
                push(px + n2x * delta, py + n2y * delta);
                if (hasMiter) push(mx, my);
                continue;
            }

            // Convex (or a reversal): tangent arc from n1 to n2.
            const sweep =
                cos <= REVERSAL_COS
                    ? Math.PI * Math.sign(delta)
                    : Math.atan2(sin, cos);
            const steps = Math.max(1, Math.ceil(Math.abs(sweep) / maxStep));
            const step = sweep / steps;
            const radius = delta / Math.cos(step / 2);

            for (let arc = 1; arc <= steps; arc++) {
                const angle = (arc - 0.5) * step;
                const c = Math.cos(angle);
                const s = Math.sin(angle);
                push(
                    px + (n1x * c - n1y * s) * radius,
                    py + (n1x * s + n1y * c) * radius
                );
            }
        }

        return result;
    });
};
