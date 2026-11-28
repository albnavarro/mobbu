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
 * @returns {{
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     bounds: Map<number, Bounds>;
 *     ranges: Map<number, { first: number; count: number }>;
 * }} Ranges: contiguous vertices of every node (items are emitted in order).
 */
export const buildMesh = ({ items, center }) => {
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

    for (const { nodeIndex, extrude, shapes } of items) {
        const nodeBounds = bounds.get(nodeIndex) ?? createEmptyBounds();
        bounds.set(nodeIndex, nodeBounds);

        const depth = Math.max(0, extrude);
        const first = data.length / FLOATS_PER_VERTEX;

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

            if (depth === 0) continue;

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

    return {
        vertices: new Float32Array(data),
        vertexCount: data.length / FLOATS_PER_VERTEX,
        bounds,
        ranges,
    };
};
