/**
 * Build the interleaved vertex buffer from triangulated shapes.
 *
 * Vertex layout (10 x float32 = 40 bytes): position.xyz, normal.xyz, color.rgb, nodeIndex.
 *
 * - Position.xy is in svg user units centered on the viewBox center (scaled to px in the vertex shader), position.z is
 *   in px.
 * - Front cap lies on z = 0 facing the viewer (+z, css convention), back cap on z = -extrude.
 */

export const FLOATS_PER_VERTEX = 10;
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
 * @param {object} params
 * @param {MeshItem[]} params.items
 * @param {{ x: number; y: number }} params.center - Svg user space point mapped to the origin.
 * @returns {{ vertices: Float32Array; vertexCount: number; bounds: Map<number, Bounds> }}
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
             * normal of the solid.
             */
            for (const { points } of rings) {
                const length = points.length;

                for (let index = 0; index < length; index += 2) {
                    const next = (index + 2) % length;
                    const ax = points[index] - center.x;
                    const ay = points[index + 1] - center.y;
                    const bx = points[next] - center.x;
                    const by = points[next + 1] - center.y;
                    const dx = bx - ax;
                    const dy = by - ay;
                    const edgeLength = Math.hypot(dx, dy);
                    if (edgeLength === 0) continue;

                    const nx = dy / edgeLength;
                    const ny = -dx / edgeLength;

                    pushVertex(ax, ay, 0, nx, ny, 0, color, nodeIndex);
                    pushVertex(bx, by, 0, nx, ny, 0, color, nodeIndex);
                    pushVertex(bx, by, -depth, nx, ny, 0, color, nodeIndex);

                    pushVertex(ax, ay, 0, nx, ny, 0, color, nodeIndex);
                    pushVertex(bx, by, -depth, nx, ny, 0, color, nodeIndex);
                    pushVertex(ax, ay, -depth, nx, ny, 0, color, nodeIndex);
                }
            }
        }
    }

    return {
        vertices: new Float32Array(data),
        vertexCount: data.length / FLOATS_PER_VERTEX,
        bounds,
    };
};
