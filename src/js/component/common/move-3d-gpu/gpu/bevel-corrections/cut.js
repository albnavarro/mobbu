/**
 * CORRECTION: cut of the junction corner points.
 *
 * - Problem: the corner point of a sharp junction (the meeting point of its two shifted sides) goes far away when the
 *   turn is tight or the two insets are very different: deep into the opposite side at the end of a narrow notch, a
 *   long spike along a thin part. Scaling both sides down to shorten it (the earlier fix) left the notch walls almost
 *   without bevel.
 * - Case: `letter_r_fill` (rdp), bottom left notch and centre of the R, `radius: 20`.
 * - Fix: beyond a limit the point is cut. The corner vertex is doubled; the zero length edge between the two copies
 *   (normal against the corner direction, inset = the limit) is the cut. The offset does the rest: a corner point closer
 *   than the cut consumes it and the full miter comes back. The mesh is built on the split ring (`GroupBevel.rings`).
 * - Today: the levels of the profile are kept nested mostly by `../bevel-flat-sides.js`; the cut keeps the bevel wide
 *   where the corner point would go too far. Off, the validation shrinks the sides there instead: on rdp and mob-01 the
 *   cap moves up to ~1 × radius (`U1_block`, `letter_r_fill`), 1–4% less bevel overall, and the levels cross again in
 *   `letter_r_fill` with `radius: 20` (12 crossings).
 * - Off: `bevel.corrections.cut: false` (`computeGroupBevel`, `../bevel.js`, skips `measureCuts`: `cutRing` returns the
 *   ring as it is).
 * - See `BEVEL.md` §5.
 */

/**
 * Max part of the distance to the opposite side (along the corner direction) reached by the corner point of a sharp
 * junction: a narrow notch puts it far behind the corner, the rest is left to the bevel of the opposite side.
 */
const CORNER_FRACTION = 0.5;

/**
 * Max distance of the corner point of a sharp junction, times its larger inset. Above √2: a square corner with equal
 * insets keeps its miter.
 */
const MITER_LIMIT = 1.5;

/**
 * Corner point of a sharp junction and its cut, null when the point is within the limit.
 *
 * Limit: `CORNER_FRACTION` of the distance to the opposite side along the corner direction, and `MITER_LIMIT` times the
 * larger inset.
 *
 * @param {object} params
 * @param {import('../bevel').RayCaster} params.castRay
 * @param {import('../bevel').BevelInputRing} params.item
 * @param {number} params.ring
 * @param {number} params.vertex
 * @param {number} params.insetIn - Inset of the edge that ends at the corner.
 * @param {number} params.insetOut - Inset of the edge that starts there.
 * @returns {import('../bevel-junctions').JunctionCut | null}
 */
const getCornerCut = ({ castRay, item, ring, vertex, insetIn, insetOut }) => {
    const { x, y, edgeNormals } = item;
    const count = x.length;
    const before = (vertex - 1 + count) % count;
    const after = (vertex + 1) % count;
    const [pnx, pny] = edgeNormals[before];
    const [cnx, cny] = edgeNormals[vertex];
    const ex = x[after] - x[vertex];
    const ey = y[after] - y[vertex];
    const px = x[vertex] - x[before];
    const py = y[vertex] - y[before];
    const cross = px * ey - py * ex;
    if (Math.abs(cross) <= 1e-12) return null;

    const ax = x[vertex] - pnx * insetIn;
    const ay = y[vertex] - pny * insetIn;
    const bx = x[vertex] - cnx * insetOut;
    const by = y[vertex] - cny * insetOut;
    const t = ((bx - ax) * ey - (by - ay) * ex) / cross;
    const cornerX = ax + t * px - x[vertex];
    const cornerY = ay + t * py - y[vertex];
    const excursion = Math.hypot(cornerX, cornerY);
    if (excursion === 0) return null;

    const ux = cornerX / excursion;
    const uy = cornerY / excursion;
    const limit = Math.min(
        MITER_LIMIT * Math.max(insetIn, insetOut),
        CORNER_FRACTION *
            castRay(
                ring,
                vertex,
                x[vertex],
                y[vertex],
                ux,
                uy,
                excursion / CORNER_FRACTION
            )
    );

    // Outward normal of the cut: against the corner direction.
    return excursion > limit ? { nx: -ux, ny: -uy, distance: limit } : null;
};

/**
 * The cut of every sharp junction of a ring (`junction.cut`), from the insets of its sides as measured: call it right
 * after `measureRing`, before the slope changes them.
 *
 * @param {object} params
 * @param {import('../bevel').BevelInputRing} params.item
 * @param {number} params.ring
 * @param {import('../bevel').RingInset} params.inset
 * @param {import('../bevel').RayCaster} params.castRay
 */
export const measureCuts = ({ item, ring, inset, castRay }) => {
    for (const junction of inset.junctions) {
        const { start, end } = junction;
        junction.cut =
            start === end
                ? getCornerCut({
                      castRay,
                      item,
                      ring,
                      vertex: start,
                      insetIn: inset.dIn[start],
                      insetOut: inset.dOut[end],
                  })
                : null;
    }
};

/**
 * Split the cut junctions of a ring (see `BevelRing`): the corner vertex is doubled, the first copy keeps the inset of
 * the side before (`dIn`), the second one the inset of the side after (`dOut`), the edge between them is shifted by the
 * cut distance.
 *
 * @param {import('../bevel').BevelInputRing} item
 * @param {import('../bevel').RingInset} inset
 * @returns {{ ring: import('../bevel').BevelRing; inset: import('../bevel').RingInset }} The input itself without cuts.
 */
export const cutRing = (item, inset) => {
    const { x, y, edgeNormals } = item;
    const count = x.length;
    const cutOf = new Map(
        inset.junctions
            .filter(({ isActive, cut }) => isActive && cut)
            .map((junction) => [junction.start, junction])
    );
    if (cutOf.size === 0) return { ring: item, inset };

    const total = count + cutOf.size;

    /**
    @type {number[]}
    */
    const outX = [];

    /**
    @type {number[]}
    */
    const outY = [];

    /**
    @type {[number, number][]}
    */
    const outNormals = [];
    const source = new Int32Array(total);
    const edgeSource = new Int32Array(total);
    const newIndex = new Int32Array(count);
    const dIn = new Float64Array(total);
    const dOut = new Float64Array(total);

    for (let vertex = 0; vertex < count; vertex++) {
        newIndex[vertex] = outX.length;
        const cut = cutOf.get(vertex)?.cut;

        if (cut) {
            const index = outX.length;
            outX.push(x[vertex], x[vertex]);
            outY.push(y[vertex], y[vertex]);
            outNormals.push([cut.nx, cut.ny], edgeNormals[vertex]);
            source[index] = vertex;
            source[index + 1] = vertex;
            edgeSource[index] = -1;
            edgeSource[index + 1] = vertex;
            dIn[index] = inset.dIn[vertex];
            dOut[index] = cut.distance;
            dIn[index + 1] = cut.distance;
            dOut[index + 1] = inset.dOut[vertex];
            continue;
        }

        const index = outX.length;
        outX.push(x[vertex]);
        outY.push(y[vertex]);
        outNormals.push(edgeNormals[vertex]);
        source[index] = vertex;
        edgeSource[index] = vertex;
        dIn[index] = inset.dIn[vertex];
        dOut[index] = inset.dOut[vertex];
    }

    const junctionOf = new Int32Array(total).fill(-1);
    const junctions = inset.junctions.map((junction, junctionIndex) => {
        const start = newIndex[junction.start];
        const end = newIndex[junction.end] + (cutOf.has(junction.end) ? 1 : 0);
        for (let vertex = start; ; vertex = (vertex + 1) % total) {
            junctionOf[vertex] = junctionIndex;
            if (vertex === end) break;
        }

        return {
            ...junction,
            start,
            end,
            isCut: cutOf.get(junction.start) === junction,
        };
    });

    return {
        ring: { x: outX, y: outY, edgeNormals: outNormals, source, edgeSource },
        inset: { dIn, dOut, junctions, junctionOf },
    };
};
