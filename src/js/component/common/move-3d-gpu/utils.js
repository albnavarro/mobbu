import {
    getRotate,
    getRotateFromPosition,
} from '@commonComponent/move-3d/move-3d-item/utils';
import { buildMesh, createEmptyBounds } from './gpu/extrude';
import { buildMaterialBuffer, resolveMaterial } from './gpu/materials';
import {
    identity,
    multiply,
    rotationX,
    rotationY,
    translation,
} from './gpu/mat4';

/**
 * @typedef {object} Move3DGpuNode
 * @property {number} index
 * @property {number} parent - -1 for root nodes.
 * @property {Required<
 *     Omit<
 *         import('./type').Move3DGPUNodeProps,
 *         'layer' | 'extrude' | 'id' | 'material'
 *     >
 * > & {
 *     layer: string;
 *     extrude: number;
 *     material: import('./gpu/materials').ResolvedMaterial;
 * }} props
 * @property {{ depth: number; rotateX: number; rotateY: number }} values - Current animated values.
 * @property {{ x: number; y: number }} pivot - Centered svg units.
 */

/**
 * @typedef {object} TransparentNodeRange
 * @property {number} nodeIndex
 * @property {number} first - First vertex.
 * @property {number} count - Vertex count.
 * @property {{ x: number; y: number; z: number }} center - Local center (x / y centered svg units, z px), used to sort.
 */

/**
 * Flatten the schema tree, parents always precede their children.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {number} params.extrude - Default thickness.
 * @param {import('./type').Move3DGPUMaterial} params.material - Default material.
 * @returns {Move3DGpuNode[]}
 */
export const flattenShape = ({ shape, extrude, material }) => {
    /**
    @type {Move3DGpuNode[]}
    */
    const nodes = [];

    /**
     * @param {import('./type').Move3DGPUChildren[]} items
     * @param {number} parent
     */
    const visit = (items, parent) => {
        for (const { props, children } of items) {
            const index = nodes.length;

            nodes.push({
                index,
                parent,
                props: {
                    layer: props.layer ?? '',
                    extrude: props.extrude ?? extrude,
                    material: resolveMaterial(props.material ?? material),
                    depth: props.depth ?? 0,
                    initialDepth: props.initialDepth ?? 0,
                    rotate: props.rotate ?? 'x',
                    range: props.range ?? 20,
                    initialRotate: props.initialRotate ?? 0,
                    anchorPoint: props.anchorPoint ?? 'center',
                    animate: props.animate ?? true,
                    offsetX: Number(props.offsetX ?? 0) || 0,
                    offsetY: Number(props.offsetY ?? 0) || 0,
                },
                values: { depth: 0, rotateX: 0, rotateY: 0 },
                pivot: { x: 0, y: 0 },
            });

            visit(children ?? [], index);
        }
    };

    visit(shape, -1);

    return nodes;
};

/**
 * @param {import('./gpu/extrude').Bounds} bounds
 * @param {string} anchorPoint
 * @returns {{ x: number; y: number }}
 */
const getAnchor = (bounds, anchorPoint) => {
    if (!Number.isFinite(bounds.minX)) return { x: 0, y: 0 };

    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const anchor = anchorPoint.toLowerCase();

    const x = (() => {
        if (anchor.includes('left')) return bounds.minX;
        if (anchor.includes('right')) return bounds.maxX;
        return centerX;
    })();

    const y = (() => {
        if (anchor.includes('top')) return bounds.minY;
        if (anchor.includes('bottom')) return bounds.maxY;
        return centerY;
    })();

    return { x, y };
};

/**
 * Build the scene mesh and compute every node pivot (anchor point on the bounds of the node subtree).
 *
 * @param {object} params
 * @param {Move3DGpuNode[]} params.nodes
 * @param {import('./gpu/svg-to-shapes').ParsedSvg} params.parsedSvg
 * @returns {{
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     opaqueVertexCount: number;
 *     transparentNodes: TransparentNodeRange[];
 *     materials: Float32Array;
 * }}
 *   Opaque nodes first, transparent nodes (opacity < 1) after, each one in a contiguous range.
 */
export const buildSceneMesh = ({ nodes, parsedSvg }) => {
    const { viewBox, layers } = parsedSvg;

    /**
    @type {import('./gpu/extrude').MeshItem[]}
    */
    const items = [];

    for (const node of nodes) {
        if (!node.props.layer) continue;

        const shapes = layers.get(node.props.layer);
        if (!shapes) {
            console.warn(`Move3DGPU: layer "${node.props.layer}" not found`);
            continue;
        }

        items.push({
            nodeIndex: node.index,
            extrude: node.props.extrude,
            shapes,
        });
    }

    /**
     * Opaque first: the transparent pass draws after them, node by node.
     */
    const isTransparent = (/** @type {number} */ nodeIndex) =>
        nodes[nodeIndex].props.material.opacity < 1;

    items.sort(
        (a, b) =>
            Number(isTransparent(a.nodeIndex)) -
            Number(isTransparent(b.nodeIndex))
    );

    const { vertices, vertexCount, bounds, ranges } = buildMesh({
        items,
        center: {
            x: viewBox.x + viewBox.width / 2,
            y: viewBox.y + viewBox.height / 2,
        },
    });

    /**
     * Subtree bounds: children follow parents, so a reverse loop merges children first.
     */
    /**
     * Copies: the merge below must not change the own bounds of a node (used to sort transparent nodes).
     */
    const subtreeBounds = nodes.map((node) => ({
        ...(bounds.get(node.index) ?? createEmptyBounds()),
    }));

    for (let index = nodes.length - 1; index >= 0; index--) {
        const node = nodes[index];
        const current = subtreeBounds[index];
        node.pivot = getAnchor(current, node.props.anchorPoint);

        if (node.parent === -1) continue;

        const parentBounds = subtreeBounds[node.parent];
        parentBounds.minX = Math.min(parentBounds.minX, current.minX);
        parentBounds.minY = Math.min(parentBounds.minY, current.minY);
        parentBounds.maxX = Math.max(parentBounds.maxX, current.maxX);
        parentBounds.maxY = Math.max(parentBounds.maxY, current.maxY);
    }

    const materials = buildMaterialBuffer(
        nodes.map(({ props }) => props.material)
    );

    /**
    @type {TransparentNodeRange[]}
    */
    const transparentNodes = [];
    let opaqueVertexCount = 0;

    for (const { nodeIndex } of items) {
        const range = ranges.get(nodeIndex);
        if (!range || range.count === 0) continue;

        if (!isTransparent(nodeIndex)) {
            opaqueVertexCount = range.first + range.count;
            continue;
        }

        const nodeBounds = bounds.get(nodeIndex) ?? createEmptyBounds();
        transparentNodes.push({
            nodeIndex,
            first: range.first,
            count: range.count,
            center: {
                x: (nodeBounds.minX + nodeBounds.maxX) / 2,
                y: (nodeBounds.minY + nodeBounds.maxY) / 2,
                z: -nodes[nodeIndex].props.extrude / 2,
            },
        });
    }

    return {
        vertices,
        vertexCount,
        opaqueVertexCount,
        transparentNodes,
        materials,
    };
};

/**
 * Same math of `Move3DItem` move(): target values for a node lerp.
 *
 * @param {object} params
 * @param {Move3DGpuNode} params.node
 * @param {number} params.delta
 * @param {number} params.factor
 * @returns {{ depth: number; rotateX: number; rotateY: number }}
 */
export const getNodeTarget = ({ node, delta, factor }) => {
    const { depth, initialRotate, range, rotate, anchorPoint } = node.props;

    const baseRotate = getRotate({
        startRotation: initialRotate,
        range,
        delta,
        limit: factor,
    });

    const { rotateX, rotateY } = getRotateFromPosition({
        rotate,
        anchorPoint,
        baseRotateX: baseRotate,
        baseRotateY: baseRotate,
    });

    return {
        depth: Math.round((depth * delta) / factor),
        rotateX,
        rotateY,
    };
};

/**
 * Compute every node model matrix into `out` (16 floats per node).
 *
 * Css equivalent:
 *
 * - Scene container: rotateY(ax) rotateX(ay)
 * - Node: translate3d(offsetX, offsetY, depth + initialDepth) rotateX() rotateY() around the anchor pivot.
 *
 * @param {object} params
 * @param {Move3DGpuNode[]} params.nodes
 * @param {number} params.ax
 * @param {number} params.ay
 * @param {number} params.scale - Svg units -> px.
 * @param {Float32Array} params.out
 */
export const computeModels = ({ nodes, ax, ay, scale, out }) => {
    const sceneMatrix = multiply(rotationY(ax), rotationX(ay));

    /**
    @type {Float32Array[]}
    */
    const worldMatrices = [];

    for (const node of nodes) {
        const { offsetX, offsetY, initialDepth } = node.props;
        const { depth, rotateX, rotateY } = node.values;
        const pivotX = node.pivot.x * scale;
        const pivotY = node.pivot.y * scale;

        const parentMatrix =
            node.parent === -1 ? sceneMatrix : worldMatrices[node.parent];

        let local = translation(offsetX, offsetY, depth + initialDepth);

        if (rotateX !== 0 || rotateY !== 0) {
            local = multiply(local, translation(pivotX, pivotY, 0));
            local = multiply(local, rotationX(rotateX));
            local = multiply(local, rotationY(rotateY));
            local = multiply(local, translation(-pivotX, -pivotY, 0));
        }

        const world = multiply(parentMatrix ?? identity(), local);
        worldMatrices[node.index] = world;
        out.set(world, node.index * 16);
    }
};

/**
 * Transparent draws sorted back to front by the node center in world space (css space: lower z = farther).
 *
 * @param {object} params
 * @param {TransparentNodeRange[]} params.transparentNodes
 * @param {Float32Array} params.models - Current world matrices (16 floats per node).
 * @param {number} params.scale - Svg units -> px.
 * @returns {{ first: number; count: number }[]}
 */
export const sortTransparentNodes = ({ transparentNodes, models, scale }) => {
    if (transparentNodes.length === 0) return [];

    return transparentNodes
        .map(({ nodeIndex, first, count, center }) => {
            const offset = nodeIndex * 16;
            const x = center.x * scale;
            const y = center.y * scale;
            const worldZ =
                models[offset + 2] * x +
                models[offset + 6] * y +
                models[offset + 10] * center.z +
                models[offset + 14];

            return { first, count, worldZ };
        })
        .toSorted((a, b) => a.worldZ - b.worldZ)
        .map(({ first, count }) => ({ first, count }));
};
