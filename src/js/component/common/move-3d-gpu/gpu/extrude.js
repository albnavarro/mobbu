/**
 * Build the interleaved vertex buffer from triangulated shapes.
 *
 * Vertex layout (10 x float32 = 40 bytes): position.xyz, normal.xyz, color.rgb, nodeIndex.
 *
 * - Position.xy is in svg user units centered on the viewBox center (scaled to px in the vertex shader), position.z is
 *   in px.
 * - Front cap lies on z = 0 facing the viewer (+z, css convention), back cap on z = -extrude.
 */

const FLOATS_PER_VERTEX = 10;
export const VERTEX_STRIDE = FLOATS_PER_VERTEX * 4;

/**
 * Wireframe segment (one instance, expanded to a quad in the vertex shader): start.xyz, end.xyz, nodeIndex.
 */
const FLOATS_PER_LINE = 7;
export const LINE_STRIDE = FLOATS_PER_LINE * 4;

/**
 * Svg paints elements in document order, a depth buffer does not: overlapping shapes on the same plane (same layer,
 * or sibling nodes with the same depth) would z-fight. Every shape is pushed toward the viewer by its paint order,
 * small enough to be invisible, big enough for the depth buffer precision (see `cssPerspective` near plane).
 */
const PAINT_ORDER_STEP = 0.02;

/**
 * @typedef {object} MeshItem
 * @property {number} nodeIndex
 * @property {number} extrude - Px.
 * @property {import('./svg-to-shapes').SvgShape[]} shapes
 * @property {import('./materials').ResolvedWireframe} wireframe
 * @property {boolean} hasSolid - False: no vertices (bounds and wireframe lines only).
 */

/**
 * @typedef {object} Bounds
 * @property {number} minX
 * @property {number} minY
 * @property {number} maxX
 * @property {number} maxY
 */

/**
 * @returns {Bounds}
 */
export const createEmptyBounds = () => ({
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
});

/**
 * Max angle between adjacent wall edges that gets a smooth (shared) normal.
 */
const SMOOTH_ANGLE_COS = Math.cos((40 * Math.PI) / 180);

/**
 * Wireframe corners: a vertical edge is drawn where the outline turns (either way: convex or concave) at least
 * `wireframe.cornerAngle` within a short stretch (`CORNER_WINDOW_SEGMENTS` flattening segments). Tight curves made of
 * many small steps count as corners, broad curves do not.
 */
const CORNER_WINDOW_SEGMENTS = 4;

/**
 * One flag per vertex: true where a wireframe vertical edge goes.
 *
 * - Every vertex turning at least `cornerAngle` by itself is a corner (crisp corners).
 * - Every vertex where the turning accumulated within `window / 2` on both sides reaches `cornerAngle` is a candidate;
 *   consecutive candidates form a tight curve, which gets one edge at its sharpest vertex (unless it already has a
 *   crisp corner).
 *
 * @param {number[]} x
 * @param {number[]} y
 * @param {number} window - Svg units.
 * @param {number} cornerAngle - Radians.
 * @returns {boolean[]}
 */
const getCornerFlags = (x, y, window, cornerAngle) => {
    const count = x.length;
    const halfWindow = window / 2;

    /**
     * Length of edge index -> index + 1 and turning angle at every vertex.
     */
    const lengths = x.map((_, index) => {
        const next = (index + 1) % count;
        return Math.hypot(x[next] - x[index], y[next] - y[index]);
    });

    const turns = x.map((_, index) => {
        const previous = (index - 1 + count) % count;
        const next = (index + 1) % count;
        const ax = x[index] - x[previous];
        const ay = y[index] - y[previous];
        const bx = x[next] - x[index];
        const by = y[next] - y[index];
        return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
    });

    const isCandidate = turns.map((turn, index) => {
        let sum = turn;

        // Forward.
        let distance = 0;
        let current = index;
        for (let step = 1; step < count; step++) {
            distance += lengths[current];
            current = (current + 1) % count;
            if (distance > halfWindow) break;
            sum += turns[current];
        }

        // Backward.
        distance = 0;
        current = index;
        for (let step = 1; step < count; step++) {
            current = (current - 1 + count) % count;
            distance += lengths[current];
            if (distance > halfWindow) break;
            sum += turns[current];
        }

        return sum >= cornerAngle;
    });

    const flags = turns.map((turn) => turn >= cornerAngle);

    /**
     * Two consecutive candidates belong to the same tight curve only when the edge between them is short: a long
     * straight edge separates two corners (e.g. a rectangle with small rounded corners has only arc vertices).
     *
     * @param {number} index
     * @returns {boolean}
     */
    const isLinkedToNext = (index) =>
        isCandidate[index] === true &&
        isCandidate[(index + 1) % count] === true &&
        lengths[index] <= halfWindow;

    /**
     * Start right after a break of the chain (a fully linked ring is a single run).
     */
    let start = 0;
    for (let index = 0; index < count; index++) {
        if (!isLinkedToNext(index)) {
            start = (index + 1) % count;
            break;
        }
    }

    let visited = 0;
    while (visited < count) {
        const index = (start + visited) % count;
        visited++;
        if (isCandidate[index] === false) continue;

        const run = [index];
        while (
            run.length < count &&
            visited < count &&
            isLinkedToNext(/** @type {number} */ (run.at(-1)))
        ) {
            run.push((start + visited) % count);
            visited++;
        }

        if (run.some((vertex) => flags[vertex])) continue;

        let sharpest = run[0];
        for (const vertex of run) {
            if (turns[vertex] > turns[sharpest]) sharpest = vertex;
        }

        flags[sharpest] = true;
    }

    return flags;
};

/**
 * Centered ring without zero length edges, with per edge start / end normals.
 *
 * @param {number[]} points
 * @param {{ x: number; y: number }} center
 * @returns {{
 *     x: number[];
 *     y: number[];
 *     startNormals: [number, number][];
 *     endNormals: [number, number][];
 * }}
 */
const getWallRing = (points, center) => {
    /**
    @type {number[]}
    */
    const x = [];

    /**
    @type {number[]}
    */
    const y = [];

    for (let index = 0; index < points.length; index += 2) {
        const px = points[index] - center.x;
        const py = points[index + 1] - center.y;
        const last = x.length - 1;
        if (last >= 0 && x[last] === px && y[last] === py) continue;
        x.push(px);
        y.push(py);
    }

    if (x.length > 1 && x[0] === x.at(-1) && y[0] === y.at(-1)) {
        x.pop();
        y.pop();
    }

    const count = x.length;

    /**
     * Flat normal of every edge (index -> index + 1).
     *
     * @type {[number, number][]}
     */
    const edgeNormals = [];
    for (let index = 0; index < count; index++) {
        const next = (index + 1) % count;
        const dx = x[next] - x[index];
        const dy = y[next] - y[index];
        const length = Math.hypot(dx, dy) || 1;
        edgeNormals.push([dy / length, -dx / length]);
    }

    /**
     * Smoothed normal at every vertex, null when the corner is sharp.
     *
     * @type {([number, number] | null)[]}
     */
    const vertexNormals = [];
    for (let index = 0; index < count; index++) {
        const previous = edgeNormals[(index - 1 + count) % count];
        const current = edgeNormals[index];
        const dot = previous[0] * current[0] + previous[1] * current[1];

        if (dot < SMOOTH_ANGLE_COS) {
            vertexNormals.push(null);
            continue;
        }

        const nx = previous[0] + current[0];
        const ny = previous[1] + current[1];
        const length = Math.hypot(nx, ny) || 1;
        vertexNormals.push([nx / length, ny / length]);
    }

    return {
        x,
        y,
        startNormals: edgeNormals.map(
            (normal, index) => vertexNormals[index] ?? normal
        ),
        endNormals: edgeNormals.map(
            (normal, index) => vertexNormals[(index + 1) % count] ?? normal
        ),
    };
};

/**
 * @param {object} params
 * @param {MeshItem[]} params.items
 * @param {{ x: number; y: number }} params.center - Svg user space point mapped to the origin.
 * @param {number} params.segmentLength - Curve flattening resolution (svg units), sizes the wireframe corner detection.
 * @returns {{
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     bounds: Map<number, Bounds>;
 *     ranges: Map<number, { first: number; count: number }>;
 *     lines: Float32Array;
 *     testedLineCount: number;
 *     xrayLineCount: number;
 * }}
 *   Ranges: contiguous vertices of every node (items are emitted in order). Lines: depth tested segments first
 *   (`overlay` / `hidden`), then `xray` segments.
 */
export const buildMesh = ({ items, center, segmentLength }) => {
    const cornerWindow = segmentLength * CORNER_WINDOW_SEGMENTS;

    /**
    @type {number[]}
    */
    const data = [];

    /**
    @type {Map<number, Bounds>}
    */
    const bounds = new Map();

    let paintOrder = 0;

    /**
    @type {number[]}
    */
    const testedLines = [];

    /**
    @type {number[]}
    */
    const xrayLines = [];

    /**
    @type {Map<number, { first: number; count: number }>}
    */
    const ranges = new Map();

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} z
     * @param {number} nx
     * @param {number} ny
     * @param {number} nz
     * @param {[number, number, number]} color
     * @param {number} nodeIndex
     */
    const pushVertex = (x, y, z, nx, ny, nz, color, nodeIndex) => {
        data.push(
            x,
            y,
            z + paintOrder * PAINT_ORDER_STEP,
            nx,
            ny,
            nz,
            color[0],
            color[1],
            color[2],
            nodeIndex
        );
    };

    /**
     * Same paint order offset of the solid: lines lie exactly on its surfaces.
     *
     * @param {number[]} target
     * @param {number} ax
     * @param {number} ay
     * @param {number} az
     * @param {number} bx
     * @param {number} by
     * @param {number} bz
     * @param {number} nodeIndex
     */
    const pushLine = (target, ax, ay, az, bx, by, bz, nodeIndex) => {
        const offset = paintOrder * PAINT_ORDER_STEP;
        target.push(ax, ay, az + offset, bx, by, bz + offset, nodeIndex);
    };

    for (const { nodeIndex, extrude, shapes, wireframe, hasSolid } of items) {
        const nodeBounds = bounds.get(nodeIndex) ?? createEmptyBounds();
        bounds.set(nodeIndex, nodeBounds);

        const depth = Math.max(0, extrude);
        const first = data.length / FLOATS_PER_VERTEX;

        /**
         * Wireframe: outline at the front, at the back and at every cut (rings), vertical edges on sharp corners only
         * (smooth curves would turn into a dense comb). `edges: 'front'` and flat nodes keep only the front outline.
         */
        const lineTarget = wireframe.mode === 'xray' ? xrayLines : testedLines;
        const hasDepthEdges = wireframe.edges !== 'front' && depth > 0;

        /**
         * Z of every outline copy: front, cuts, back.
         */
        const levels = [0];
        if (hasDepthEdges) {
            for (let ring = 1; ring <= wireframe.rings; ring++) {
                levels.push((-depth * ring) / (wireframe.rings + 1));
            }

            levels.push(-depth);
        }

        for (const { color, geometry } of shapes) {
            paintOrder++;
            const { positions, indices, rings } = geometry;

            /**
             * Bounds (centered svg units).
             */
            for (let index = 0; index < positions.length; index += 2) {
                const x = positions[index] - center.x;
                const y = positions[index + 1] - center.y;
                nodeBounds.minX = Math.min(nodeBounds.minX, x);
                nodeBounds.minY = Math.min(nodeBounds.minY, y);
                nodeBounds.maxX = Math.max(nodeBounds.maxX, x);
                nodeBounds.maxY = Math.max(nodeBounds.maxY, y);
            }

            /**
             * Front cap.
             */
            if (hasSolid) {
                for (const index of indices) {
                    pushVertex(
                        positions[index * 2] - center.x,
                        positions[index * 2 + 1] - center.y,
                        0,
                        0,
                        0,
                        1,
                        color,
                        nodeIndex
                    );
                }
            }

            if (wireframe.mode !== 'none') {
                for (const { points } of rings) {
                    const ring = getWallRing(points, center);
                    const count = ring.x.length;
                    if (count < 3) continue;

                    const corners = hasDepthEdges
                        ? getCornerFlags(
                              ring.x,
                              ring.y,
                              cornerWindow,
                              (wireframe.cornerAngle * Math.PI) / 180
                          )
                        : [];

                    for (let index = 0; index < count; index++) {
                        const next = (index + 1) % count;
                        const ax = ring.x[index];
                        const ay = ring.y[index];
                        const bx = ring.x[next];
                        const by = ring.y[next];

                        for (const z of levels) {
                            pushLine(
                                lineTarget,
                                ax,
                                ay,
                                z,
                                bx,
                                by,
                                z,
                                nodeIndex
                            );
                        }

                        if (corners[index] === true) {
                            pushLine(
                                lineTarget,
                                ax,
                                ay,
                                0,
                                ax,
                                ay,
                                -depth,
                                nodeIndex
                            );
                        }
                    }
                }
            }

            if (depth === 0 || !hasSolid) continue;

            /**
             * Back cap.
             */
            for (const index of indices) {
                pushVertex(
                    positions[index * 2] - center.x,
                    positions[index * 2 + 1] - center.y,
                    -depth,
                    0,
                    0,
                    -1,
                    color,
                    nodeIndex
                );
            }

            /**
             * Side walls: rings are oriented (outer positive area, holes negative), so (dy, -dx) is always the outward
             * normal of the solid. Normals are smoothed between adjacent edges below `SMOOTH_ANGLE` (curves look round
             * under specular light), sharper corners keep their crisp edge.
             */
            for (const { points } of rings) {
                const ring = getWallRing(points, center);
                const count = ring.x.length;
                if (count < 3) continue;

                for (let index = 0; index < count; index++) {
                    const next = (index + 1) % count;
                    const ax = ring.x[index];
                    const ay = ring.y[index];
                    const bx = ring.x[next];
                    const by = ring.y[next];
                    const [anx, any] = ring.startNormals[index];
                    const [bnx, bny] = ring.endNormals[index];

                    pushVertex(ax, ay, 0, anx, any, 0, color, nodeIndex);
                    pushVertex(bx, by, 0, bnx, bny, 0, color, nodeIndex);
                    pushVertex(bx, by, -depth, bnx, bny, 0, color, nodeIndex);

                    pushVertex(ax, ay, 0, anx, any, 0, color, nodeIndex);
                    pushVertex(bx, by, -depth, bnx, bny, 0, color, nodeIndex);
                    pushVertex(ax, ay, -depth, anx, any, 0, color, nodeIndex);
                }
            }
        }

        ranges.set(nodeIndex, {
            first,
            count: data.length / FLOATS_PER_VERTEX - first,
        });
    }

    const lines = new Float32Array(testedLines.length + xrayLines.length);
    lines.set(testedLines, 0);
    lines.set(xrayLines, testedLines.length);

    return {
        vertices: new Float32Array(data),
        vertexCount: data.length / FLOATS_PER_VERTEX,
        bounds,
        ranges,
        lines,
        testedLineCount: testedLines.length / FLOATS_PER_LINE,
        xrayLineCount: xrayLines.length / FLOATS_PER_LINE,
    };
};
