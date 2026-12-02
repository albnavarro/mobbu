import {
    forEachCandidatePair,
    getContacts,
    getHotPixelSplits,
    getRingSegments,
} from './crossings';
import { getDoubleArea } from './quantize';

/**
 * Union of rings with a fill rule: the outline of the filled area, rebuilt without crossings.
 *
 * 1. Snap rounding: crossing points are rounded to the grid; every segment that passes through the pixel of a crossing
 *    or of a vertex is split there (`getHotPixelSplits`): touching segments and collinear overlapping stretches are
 *    split at the endpoints of each other. The search runs again until nothing is split (one pass more, as a rule).
 * 2. Planar graph: equal pieces are merged with their net direction count (two opposite pieces cancel out).
 * 3. Winding number on the two sides of every piece: a ray cast from its midpoint, exact on the grid.
 * 4. Boundary pieces (filled on one side only) are kept, oriented with the filled side on the left: outer rings get a
 *    positive area, holes a negative one.
 * 5. They are stitched into rings taking at every node the sharpest left turn (the boundary of one face), then a ring
 *    that passes twice through a node is split there: every ring is simple.
 *
 * Changes of topology come out by themselves: gaps that close, holes that vanish or merge with the outside, shapes
 * that split. Fill rules: `nonzero` and `evenodd` (svg, normalization), `positive` (offsets: drops the spurious loops).
 */

/**
 * @typedef {'nonzero' | 'evenodd' | 'positive'} FillRule
 */

/**
 * Split passes before giving up (a crossing left: the result can cross itself there, nothing worse).
 */
const MAX_PASSES = 10;

/**
 * Edges per strip of the ray casting index.
 */
const EDGES_PER_STRIP = 8;
const MAX_STRIPS = 4096;

/**
 * @param {number} winding
 * @param {FillRule} fillRule
 * @returns {boolean}
 */
const isFilled = (winding, fillRule) => {
    if (fillRule === 'evenodd') return Math.abs(winding) % 2 === 1;
    if (fillRule === 'positive') return winding > 0;
    return winding !== 0;
};

/**
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @returns {import('./crossings').Segment}
 */
const createSegment = (ax, ay, bx, by) => ({
    ax,
    ay,
    bx,
    by,
    ring: -1,
    index: -1,
});

/**
 * Step 1: split every segment where it meets another, until nothing crosses.
 *
 * @param {import('./crossings').Segment[]} input
 * @returns {import('./crossings').Segment[]}
 */
const splitSegments = (input) => {
    let segments = input;

    for (let pass = 0; pass < MAX_PASSES; pass++) {
        /**
         * Crossing points rounded to the grid and touching points: hot pixels, with the vertices around them.
         *
         * @type {number[]}
         */
        const points = [];

        forEachCandidatePair(segments, (i, j) => {
            const contacts = getContacts(segments[i], segments[j]);
            if (contacts) points.push(...contacts.onS, ...contacts.onT);
        });

        if (points.length === 0) break;
        const splits = getHotPixelSplits(segments, points);
        if (splits.size === 0) break;

        /**
        @type {import('./crossings').Segment[]}
        */
        const next = [];

        for (const [index, segment] of segments.entries()) {
            const points = splits.get(index);
            if (!points) {
                next.push(segment);
                continue;
            }

            const { ax, ay, bx, by } = segment;
            const dx = bx - ax;
            const dy = by - ay;

            /**
             * Split points along the segment, by their projection.
             */
            const stops = [];
            for (let point = 0; point < points.length; point += 2) {
                const x = points[point];
                const y = points[point + 1];
                stops.push({ x, y, t: (x - ax) * dx + (y - ay) * dy });
            }
            stops.sort((a, b) => a.t - b.t);

            let fromX = ax;
            let fromY = ay;
            for (const { x, y } of [...stops, { x: bx, y: by }]) {
                if (x === fromX && y === fromY) continue;
                next.push(createSegment(fromX, fromY, x, y));
                fromX = x;
                fromY = y;
            }
        }

        segments = next;
    }

    return segments;
};

/**
 * @typedef {object} Edge
 * @property {number} ax
 * @property {number} ay
 * @property {number} bx
 * @property {number} by
 * @property {number} w - Net count of the segments that go a -> b (minus the ones that go b -> a).
 */

/**
 * Step 2: equal pieces merged, a -> b in lexicographic order, pieces that cancel out dropped.
 *
 * @param {import('./crossings').Segment[]} segments
 * @returns {Edge[]}
 */
const mergeEdges = (segments) => {
    /**
    @type {Map<string, Edge>}
    */
    const edges = new Map();

    for (const { ax, ay, bx, by } of segments) {
        const isForward = ax < bx || (ax === bx && ay < by);
        const edge = isForward
            ? { ax, ay, bx, by, w: 1 }
            : { ax: bx, ay: by, bx: ax, by: ay, w: -1 };
        const key = `${edge.ax},${edge.ay},${edge.bx},${edge.by}`;
        const current = edges.get(key);
        if (current) current.w += edge.w;
        else edges.set(key, edge);
    }

    return edges
        .values()
        .filter(({ w }) => w !== 0)
        .toArray();
};

/**
 * Index of the edges by strips along one axis: the edges a ray crossing that axis at `value` can meet.
 *
 * @param {Edge[]} edges
 * @param {'x' | 'y'} axis
 * @returns {(value: number) => Edge[]}
 */
const createStrips = (edges, axis) => {
    const from = axis === 'x' ? 'ax' : 'ay';
    const to = axis === 'x' ? 'bx' : 'by';

    let min = Infinity;
    let max = -Infinity;
    for (const edge of edges) {
        min = Math.min(min, edge[from], edge[to]);
        max = Math.max(max, edge[from], edge[to]);
    }

    const count = Math.max(
        1,
        Math.min(MAX_STRIPS, Math.ceil(edges.length / EDGES_PER_STRIP))
    );
    const size = (max - min) / count || 1;

    /**
    @type {Edge[][]}
    */
    const strips = Array.from({ length: count }, () => []);

    /**
     * @param {number} value
     * @returns {number}
     */
    const getStrip = (value) =>
        Math.min(count - 1, Math.max(0, Math.floor((value - min) / size)));

    for (const edge of edges) {
        // Parallel to the ray: never crossed.
        if (edge[from] === edge[to]) continue;
        const first = getStrip(Math.min(edge[from], edge[to]));
        const last = getStrip(Math.max(edge[from], edge[to]));
        for (let strip = first; strip <= last; strip++)
            strips[strip].push(edge);
    }

    return (value) => strips[getStrip(value)];
};

/**
 * Step 3: winding number on the left and on the right of an edge. Ray from the midpoint M, toward +x (+y for a
 * horizontal edge): the count is the winding just beside the edge on that side. Doubled coordinates keep M on the
 * grid; half open rule on the vertices the ray passes through.
 *
 * @param {Edge} edge
 * @param {(value: number) => Edge[]} byY
 * @param {(value: number) => Edge[]} byX
 * @returns {{ left: number; right: number }}
 */
const getSideWindings = (edge, byY, byX) => {
    const mx2 = edge.ax + edge.bx;
    const my2 = edge.ay + edge.by;
    let sum = 0;

    if (edge.ay !== edge.by) {
        const candidates = byY(my2 / 2);
        for (const other of candidates) {
            if (other === edge || 2 * other.ay > my2 === 2 * other.by > my2)
                continue;
            const dy = other.by - other.ay;
            const side =
                (2 * other.ax - mx2) * dy +
                (my2 - 2 * other.ay) * (other.bx - other.ax);
            if (side * dy > 0) sum += dy > 0 ? other.w : -other.w;
        }

        // +x is the right side of an upward edge, the left side of a downward one.
        return edge.by > edge.ay
            ? { left: sum + edge.w, right: sum }
            : { left: sum, right: sum - edge.w };
    }

    const candidates = byX(mx2 / 2);
    for (const other of candidates) {
        if (other === edge || 2 * other.ax > mx2 === 2 * other.bx > mx2)
            continue;
        const dx = other.bx - other.ax;
        const side =
            (2 * other.ay - my2) * dx +
            (mx2 - 2 * other.ax) * (other.by - other.ay);
        if (side * dx > 0) sum += dx < 0 ? other.w : -other.w;
    }

    // +y is the left side of an edge toward +x, the right side of one toward -x.
    return edge.bx > edge.ax
        ? { left: sum, right: sum - edge.w }
        : { left: sum + edge.w, right: sum };
};

/**
 * Order of the outgoing directions clockwise from `r` (the way back along the incoming edge): the first one is the
 * sharpest left turn. Classes: (0, π), π, (π, 2π), 2π (back along the incoming edge, last).
 *
 * @param {number} rx
 * @param {number} ry
 * @param {number} ox
 * @param {number} oy
 * @returns {number}
 */
const getTurnClass = (rx, ry, ox, oy) => {
    const cross = rx * oy - ry * ox;
    if (cross < 0) return 0;
    if (cross > 0) return 2;
    return rx * ox + ry * oy < 0 ? 1 : 3;
};

/**
 * Step 5: a closed walk split at the nodes it passes through twice.
 *
 * @param {number[]} walk - Node ids.
 * @returns {number[][]}
 */
const splitWalk = (walk) => {
    /**
    @type {number[][]}
    */
    const loops = [];

    /**
    @type {number[]}
    */
    const stack = [];

    /**
    @type {Map<number, number>}
    */
    const positions = new Map();

    for (const node of walk) {
        const position = positions.get(node);
        if (position !== undefined) {
            const loop = stack.splice(position);
            for (const item of loop) positions.delete(item);
            loops.push(loop);
        }

        positions.set(node, stack.length);
        stack.push(node);
    }

    if (stack.length > 0) loops.push(stack);
    return loops.filter((loop) => loop.length >= 3);
};

/**
 * Steps 4 and 5: boundary edges stitched into simple rings.
 *
 * @param {Edge[]} edges
 * @param {FillRule} fillRule
 * @returns {number[][]}
 */
const traceBoundary = (edges, fillRule) => {
    const byY = createStrips(edges, 'y');
    const byX = createStrips(edges, 'x');

    /**
    @type {Map<string, number>}
    */
    const nodeIds = new Map();

    /**
    @type {number[]}
    */
    const nodeXY = [];

    /**
     * @param {number} x
     * @param {number} y
     * @returns {number}
     */
    const getNode = (x, y) => {
        const key = `${x},${y}`;
        let id = nodeIds.get(key);
        if (id === undefined) {
            id = nodeXY.length / 2;
            nodeIds.set(key, id);
            nodeXY.push(x, y);
        }

        return id;
    };

    /**
     * Directed boundary edges: from, to.
     *
     * @type {number[]}
     */
    const directed = [];

    /**
    @type {Map<number, number[]>}
    */
    const outgoing = new Map();

    for (const edge of edges) {
        const { left, right } = getSideWindings(edge, byY, byX);
        const isLeftFilled = isFilled(left, fillRule);
        if (isLeftFilled === isFilled(right, fillRule)) continue;

        const a = getNode(edge.ax, edge.ay);
        const b = getNode(edge.bx, edge.by);
        const [from, to] = isLeftFilled ? [a, b] : [b, a];
        const id = directed.length / 2;
        directed.push(from, to);

        const list = outgoing.get(from);
        if (list) list.push(id);
        else outgoing.set(from, [id]);
    }

    const count = directed.length / 2;
    const usedFlags = new Uint8Array(count);

    /**
    @type {number[][]}
    */
    const rings = [];

    for (let start = 0; start < count; start++) {
        if (usedFlags[start] === 1) continue;
        usedFlags[start] = 1;

        const startNode = directed[start * 2];
        const walk = [startNode];
        let current = start;

        for (let step = 0; step < count; step++) {
            const from = directed[current * 2];
            const node = directed[current * 2 + 1];
            const rx = nodeXY[from * 2] - nodeXY[node * 2];
            const ry = nodeXY[from * 2 + 1] - nodeXY[node * 2 + 1];

            let best = -1;
            let bestClass = 4;
            let bestX = 0;
            let bestY = 0;

            const candidates = outgoing.get(node) ?? [];
            for (const candidate of candidates) {
                if (candidate !== start && usedFlags[candidate] === 1) continue;
                const to = directed[candidate * 2 + 1];
                const ox = nodeXY[to * 2] - nodeXY[node * 2];
                const oy = nodeXY[to * 2 + 1] - nodeXY[node * 2 + 1];
                const turnClass = getTurnClass(rx, ry, ox, oy);

                const isBetter =
                    turnClass < bestClass ||
                    (turnClass === bestClass &&
                        (turnClass === 0 || turnClass === 2) &&
                        // The best so far is further clockwise.
                        ox * bestY < oy * bestX);

                if (!isBetter) continue;
                best = candidate;
                bestClass = turnClass;
                bestX = ox;
                bestY = oy;
            }

            if (best === -1 || best === start) break;
            usedFlags[best] = 1;
            walk.push(node);
            current = best;
        }

        for (const loop of splitWalk(walk)) {
            const points = loop.flatMap((node) => [
                nodeXY[node * 2],
                nodeXY[node * 2 + 1],
            ]);
            if (getDoubleArea(points) !== 0) rings.push(points);
        }
    }

    return rings;
};

/**
 * Outline of the area filled by `rings` with `fillRule`, as simple rings: outer rings with a positive area, holes with
 * a negative one.
 *
 * @param {number[][]} rings - Grid units (`./quantize.js`).
 * @param {FillRule} fillRule
 * @returns {number[][]} Grid units.
 */
export const unionRings = (rings, fillRule) => {
    const segments = splitSegments(getRingSegments(rings));
    return traceBoundary(mergeEdges(segments), fillRule);
};
