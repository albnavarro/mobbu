import {
    forEachCandidatePair,
    getContacts,
    getHotPixelSplits,
    getPointKey,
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
 * 3. Winding number on the two sides of every piece: a ray cast from the midpoint of one piece of every connected
 *    part, exact on the grid, then spread to the others through the nodes (`getWindings`).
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

    /**
     * Pieces made by the pass before: from the second pass on, the only segments that can meet another one.
     *
     * @type {Uint8Array | undefined}
     */
    let freshFlags;

    for (let pass = 0; pass < MAX_PASSES; pass++) {
        /**
         * Crossing points rounded to the grid and touching points: hot pixels, with the vertices around them.
         *
         * @type {number[]}
         */
        const points = [];

        forEachCandidatePair(
            segments,
            (i, j) => {
                const contacts = getContacts(segments[i], segments[j]);
                if (contacts) points.push(...contacts.onS, ...contacts.onT);
            },
            freshFlags
        );

        if (points.length === 0) break;
        const splits = getHotPixelSplits(segments, points);
        if (splits.size === 0) break;

        /**
        @type {import('./crossings').Segment[]}
        */
        const next = [];

        /**
        @type {number[]}
        */
        const nextFresh = [];

        for (const [index, segment] of segments.entries()) {
            const points = splits.get(index);
            if (!points) {
                next.push(segment);
                nextFresh.push(0);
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
            // Along the segment; two pixels at the same projection in a fixed order, whatever the order of the search.
            stops.sort((a, b) => a.t - b.t || a.x - b.x || a.y - b.y);

            let fromX = ax;
            let fromY = ay;
            for (const { x, y } of [...stops, { x: bx, y: by }]) {
                if (x === fromX && y === fromY) continue;
                next.push(createSegment(fromX, fromY, x, y));
                nextFresh.push(1);
                fromX = x;
                fromY = y;
            }
        }

        segments = next;
        freshFlags = Uint8Array.from(nextFresh);
    }

    return segments;
};

/**
 * @typedef {object} Edge
 * @property {number} ax
 * @property {number} ay
 * @property {number} bx
 * @property {number} by
 * @property {number} a - Node of (ax, ay).
 * @property {number} b - Node of (bx, by).
 * @property {number} w - Net count of the segments that go a -> b (minus the ones that go b -> a).
 */

/**
 * Nodes per graph: an edge is keyed by its two node ids (`a * MAX_NODES + b`, exact below 2^53).
 */
const MAX_NODES = 2 ** 26;

/**
 * Step 2: the planar graph. Equal pieces merged, a -> b in lexicographic order, pieces that cancel out dropped. Points
 * and edges are keyed by numbers (a string key per piece was a tenth of the time of the union).
 *
 * @param {import('./crossings').Segment[]} segments
 * @returns {{ edges: Edge[]; nodeXY: number[] }} `nodeXY`: flat coordinates of the nodes.
 */
const mergeEdges = (segments) => {
    /**
    @type {Map<number, number>}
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
        const key = getPointKey(x, y);
        let id = nodeIds.get(key);
        if (id === undefined) {
            id = nodeXY.length / 2;
            nodeIds.set(key, id);
            nodeXY.push(x, y);
        }

        return id;
    };

    /**
    @type {Map<number, Edge>}
    */
    const edges = new Map();

    for (const { ax, ay, bx, by } of segments) {
        const isForward = ax < bx || (ax === bx && ay < by);
        const from = getNode(ax, ay);
        const to = getNode(bx, by);
        const a = isForward ? from : to;
        const b = isForward ? to : from;
        const key = a * MAX_NODES + b;
        const current = edges.get(key);

        if (current) {
            current.w += isForward ? 1 : -1;
            continue;
        }

        edges.set(
            key,
            isForward
                ? { ax, ay, bx, by, a, b, w: 1 }
                : { ax: bx, ay: by, bx: ax, by: ay, a, b, w: -1 }
        );
    }

    return {
        edges: edges
            .values()
            .filter(({ w }) => w !== 0)
            .toArray(),
        nodeXY,
    };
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
 * Seeds of the propagation cast against every edge, before the strips are worth building.
 */
const BRUTE_SEEDS = 4;

/**
 * Step 3 for the whole graph: winding number on the left and on the right of every edge.
 *
 * The winding is constant on a face and changes by `w` across an edge, so it does not need a ray per edge: one ray
 * for an edge of every connected component (`getSideWindings`), then it spreads through the nodes. Around a node the
 * edges are taken counter clockwise: the sector after an edge is the sector before the next one, and crossing an edge
 * that leaves the node as a -> b adds its `w` (subtracts it for b -> a).
 *
 * Every edge is set from one of its nodes and checked from the other one. On a graph that is not planar (a crossing
 * left by `MAX_PASSES`) the two disagree: every edge is then cast on its own, as before the propagation, so the result
 * is always the one of the rays.
 *
 * @param {Edge[]} edges
 * @param {number[]} nodeXY
 * @returns {{ left: Int32Array; right: Int32Array }} By edge index.
 */
const getWindings = (edges, nodeXY) => {
    const edgeCount = edges.length;
    const nodeCount = nodeXY.length / 2;
    const left = new Int32Array(edgeCount);
    const right = new Int32Array(edgeCount);

    /**
     * Rays: against every edge for the first seeds, through the strips from there on.
     *
     * @type {{ byY: (value: number) => Edge[]; byX: (value: number) => Edge[] } | undefined}
     */
    let strips;
    const getAll = () => edges;

    /**
     * @param {number} index
     * @param {boolean} isIndexed
     */
    const cast = (index, isIndexed) => {
        if (isIndexed)
            strips ??= {
                byY: createStrips(edges, 'y'),
                byX: createStrips(edges, 'x'),
            };

        const sides = getSideWindings(
            edges[index],
            isIndexed && strips ? strips.byY : getAll,
            isIndexed && strips ? strips.byX : getAll
        );
        left[index] = sides.left;
        right[index] = sides.right;
    };

    /**
     * Half edges by node: `edge * 2` at its node a, `edge * 2 + 1` at its node b.
     */
    const starts = new Int32Array(nodeCount + 1);
    for (const { a, b } of edges) {
        starts[a + 1]++;
        starts[b + 1]++;
    }
    for (let node = 0; node < nodeCount; node++)
        starts[node + 1] += starts[node];

    const halves = new Int32Array(edgeCount * 2);
    const fill = starts.slice(0, nodeCount);
    for (const [index, { a, b }] of edges.entries()) {
        halves[fill[a]++] = index * 2;
        halves[fill[b]++] = index * 2 + 1;
    }

    /**
     * Counter clockwise order of two half edges around their node, exact on the grid: upper half plane first (angle in
     * [0, π)), then by cross product.
     *
     * @param {number} first
     * @param {number} second
     * @returns {number}
     */
    const compareHalves = (first, second) => {
        const e1 = edges[first >> 1];
        const e2 = edges[second >> 1];
        const sign1 = (first & 1) === 0 ? 1 : -1;
        const sign2 = (second & 1) === 0 ? 1 : -1;
        const x1 = (e1.bx - e1.ax) * sign1;
        const y1 = (e1.by - e1.ay) * sign1;
        const x2 = (e2.bx - e2.ax) * sign2;
        const y2 = (e2.by - e2.ay) * sign2;
        const half1 = y1 > 0 || (y1 === 0 && x1 > 0) ? 0 : 1;
        const half2 = y2 > 0 || (y2 === 0 && x2 > 0) ? 0 : 1;
        if (half1 !== half2) return half1 - half2;

        const cross = x1 * y2 - y1 * x2;
        if (cross > 0) return -1;
        return cross < 0 ? 1 : 0;
    };

    // Two half edges are in order as they are: only the nodes where more edges meet are sorted.
    for (let node = 0; node < nodeCount; node++) {
        const from = starts[node];
        const to = starts[node + 1];
        if (to - from > 2) halves.subarray(from, to).sort(compareHalves);
    }

    const knownFlags = new Uint8Array(edgeCount);
    const queuedFlags = new Uint8Array(nodeCount);
    const queue = new Int32Array(nodeCount);
    let queueLength = 0;

    /**
     * @param {number} node
     */
    const enqueue = (node) => {
        if (queuedFlags[node] === 1) return;
        queuedFlags[node] = 1;
        queue[queueLength++] = node;
    };

    /**
     * Around a node from an edge that is known: the others are set, the known ones checked (the starting one too, after
     * the full turn).
     *
     * @param {number} node
     * @returns {boolean} False: the windings around the node do not agree.
     */
    const isSpread = (node) => {
        const from = starts[node];
        const degree = starts[node + 1] - from;

        let known = 0;
        while (known < degree && knownFlags[halves[from + known] >> 1] === 0)
            known++;
        if (known === degree) return false;

        const first = halves[from + known];
        let winding = (first & 1) === 0 ? left[first >> 1] : right[first >> 1];

        for (let step = 1; step <= degree; step++) {
            const half = halves[from + ((known + step) % degree)];
            const index = half >> 1;
            const edge = edges[index];
            const isFromA = (half & 1) === 0;
            const before = winding;
            winding = isFromA ? before + edge.w : before - edge.w;
            const edgeLeft = isFromA ? winding : before;
            const edgeRight = isFromA ? before : winding;

            if (knownFlags[index] === 1) {
                if (left[index] !== edgeLeft || right[index] !== edgeRight)
                    return false;
                continue;
            }

            left[index] = edgeLeft;
            right[index] = edgeRight;
            knownFlags[index] = 1;
            enqueue(isFromA ? edge.b : edge.a);
        }

        return true;
    };

    let seeds = 0;
    let head = 0;
    let isPlanar = true;

    for (let seed = 0; isPlanar && seed < edgeCount; seed++) {
        if (knownFlags[seed] === 1) continue;

        cast(seed, seeds >= BRUTE_SEEDS);
        seeds++;
        knownFlags[seed] = 1;
        enqueue(edges[seed].a);
        enqueue(edges[seed].b);

        while (isPlanar && head < queueLength)
            isPlanar = isSpread(queue[head++]);
    }

    // Not planar: every edge on its own ray.
    if (!isPlanar)
        for (let index = 0; index < edgeCount; index++) cast(index, true);

    return { left, right };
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
 * @param {number[]} nodeXY - Flat coordinates of the nodes of the edges.
 * @param {FillRule} fillRule
 * @returns {number[][]}
 */
const traceBoundary = (edges, nodeXY, fillRule) => {
    const { left, right } = getWindings(edges, nodeXY);

    /**
     * Directed boundary edges: from, to.
     *
     * @type {number[]}
     */
    const directed = [];

    /**
     * Directed boundary edges that leave every node.
     *
     * @type {(number[] | undefined)[]}
     */
    const outgoing = Array.from({ length: nodeXY.length / 2 });

    for (const [index, edge] of edges.entries()) {
        const isLeftFilled = isFilled(left[index], fillRule);
        if (isLeftFilled === isFilled(right[index], fillRule)) continue;

        const from = isLeftFilled ? edge.a : edge.b;
        const to = isLeftFilled ? edge.b : edge.a;
        const id = directed.length / 2;
        directed.push(from, to);

        const list = outgoing[from];
        if (list) list.push(id);
        else outgoing[from] = [id];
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

            const candidates = outgoing[node] ?? [];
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
    const { edges, nodeXY } = mergeEdges(splitSegments(getRingSegments(rings)));
    return traceBoundary(edges, nodeXY, fillRule);
};
