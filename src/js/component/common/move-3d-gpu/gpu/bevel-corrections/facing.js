import { THICKNESS_FRACTION } from '../bevel-measure';
import { isOwnEdge } from '../bevel-segments';

/**
 * CORRECTION: thickness from the nearest facing side.
 *
 * - Problem: the measure (`../bevel-measure.js`) casts one ray per vertex, along its bisector. Where the ray slips past
 *   the end of a part in front (a stroke that ends, the tip of a piece) the measured thickness jumps (3.6 -> 13.5 from
 *   one vertex to the next, while the real clearance grows from 3.9 to 4.7). The inset climbs towards the full radius,
 *   its outline crosses the bevel of the part in front, and the validation halves the crossing vertices one by one: a
 *   jagged bevel. It grows with the radius (more vertices are limited by the thickness): on `letter_r` the validation
 *   lowered 13 vertices with radius 6 px, 73 with 30 px.
 * - Case: `letter_r` (rdp), the big body on the left, `radius` from 15 px up.
 * - Fix: a second bound, continuous along the outline: `THICKNESS_FRACTION` of the distance to the nearest point of a
 *   side that faces the vertex (outward normals almost opposite, `FACING_FROM` / `FACING_FULL`; the point in front of the
 *   vertex and the vertex inside the side). It only lowers the measure. The sides of the own corners never face the
 *   vertex (a convex corner, a rounded one): the corners keep the full radius.
 * - Off: `bevel.corrections.facing: false` (skipped by `computeGroupBevel`, `../bevel.js`; listed in `./index.js`): the
 *   measure along the bisector alone.
 * - See `BEVEL.md` §5.
 */

/**
 * Angle between the outward normals of the vertex and of a side: from `FACING_FROM` the side starts to count as facing,
 * from `FACING_FULL` it counts in full. In between the distance is divided by a weight going from 0 to 1 (a side turning
 * slowly into facing never makes a step in the measure). Only sides almost opposite: the part in front whose end the
 * ray slips past is parallel or nearly so. Sides at a wider angle are the business of the ray: on a compact shape (a
 * pentagon, `Mstone_1_block`) the side after the next corner is at ~144°, and its nearest point, next to the corner,
 * shrank and waved the bevel (with 120°: 15% less bevel on `Mstone_1_block`, radius 20 px).
 */
const FACING_FROM = Math.cos((145 * Math.PI) / 180);
const FACING_FULL = Math.cos((165 * Math.PI) / 180);

/**
 * Lower the insets of the ring (not on the junctions: their sides have their own measure) to `THICKNESS_FRACTION` of
 * the distance to the nearest facing side, divided by the miter as the measure along the bisector.
 *
 * @param {import('../bevel-measure').MeasureContext} context - The whole group: the facing side can be on a hole.
 * @param {import('../bevel').RingInset} inset - Changed in place.
 */
export const measureFacing = ({ rings, ring, item, miters, query }, inset) => {
    const { x, y } = item;
    const { dIn, dOut, junctionOf } = inset;
    const count = x.length;

    for (let index = 0; index < count; index++) {
        if (junctionOf[index] >= 0) continue;

        const miter = miters.length[index];
        if (miter === 0) continue;

        // Outward bisector.
        const nx = -miters.ux[index];
        const ny = -miters.uy[index];

        const ox = x[index];
        const oy = y[index];
        const reach = (miter * dIn[index]) / THICKNESS_FRACTION;
        if (!(reach > 0)) continue;

        let distance = Infinity;
        query(ox - reach, oy - reach, ox + reach, oy + reach, (segment) => {
            if (isOwnEdge(segment, ring, index, count)) return;

            const [snx, sny] = rings[segment.ring].edgeNormals[segment.index];
            const weight = Math.min(
                1,
                (FACING_FROM - (snx * nx + sny * ny)) /
                    (FACING_FROM - FACING_FULL)
            );
            if (weight <= 0) return;

            const { ax, ay, bx, by } = segment;
            const ex = bx - ax;
            const ey = by - ay;
            const lengthSq = ex * ex + ey * ey;
            const t =
                lengthSq > 0
                    ? Math.min(
                          1,
                          Math.max(
                              0,
                              ((ox - ax) * ex + (oy - ay) * ey) / lengthSq
                          )
                      )
                    : 0;
            const qx = ax + ex * t - ox;
            const qy = ay + ey * t - oy;

            // Facing each other: the point in front of the vertex (inward of its bisector) and the vertex inside the
            // side (inward of its line). Across a curved slit the other wall can be in front of the vertex, but the
            // vertex is outside it.
            if (
                qx * nx + qy * ny >= 0 ||
                (ox - ax) * snx + (oy - ay) * sny >= 0
            )
                return;

            distance = Math.min(distance, Math.hypot(qx, qy) / weight);
        });

        if (distance === Infinity) continue;

        const value = Math.min(
            dIn[index],
            (THICKNESS_FRACTION * distance) / miter
        );
        dIn[index] = value;
        dOut[index] = value;
    }
};
