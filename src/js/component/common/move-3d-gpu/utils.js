import {
    getRotate,
    getRotateFromPosition,
} from '@commonComponent/move-3d/move-3d-item/utils';
import { buildMesh, createEmptyBounds } from './gpu/extrude';
import {
    buildMaterialBuffer,
    resolveMaterial,
    resolveWireframe,
} from './gpu/materials';
import {
    multiply,
    multiplyAt,
    rotationX,
    rotationY,
    translation,
} from './gpu/mat4';

/**
 * Matrices reused by `computeModels` (synchronous, so every instance can share them): a frame allocates nothing.
 */
const SCENE_MATRIX = new Float32Array(16);
const LOCAL_MATRIX = new Float32Array(16);
const OPERAND_MATRIX = new Float32Array(16);
const SCRATCH_MATRIX_A = new Float32Array(16);
const SCRATCH_MATRIX_B = new Float32Array(16);

/**
 * @typedef {object} Move3DGpuNode
 * @property {number} index
 * @property {number} parent - -1 for root nodes.
 * @property {Required<
 *     Omit<
 *         import('./type').Move3DGPUNodeProps,
 *         'layer' | 'extrude' | 'id' | 'material' | 'wireframe'
 *     >
 * > & {
 *     layer: string;
 *     extrude: number;
 *     material: import('./gpu/materials').ResolvedMaterial;
 *     wireframe: import('./gpu/materials').ResolvedWireframe;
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
 * @property {number} worldZ - Z of the center in world space, updated every frame by `sortTransparentNodes`.
 */

/**
 * Copy of a schema with a wireframe on every node that has a layer: `wireframe` is shared, `byLayer` merges per layer
 * overrides on top of it (e.g. more rings on a thicker solid), `propsByLayer` overrides other node props of the variant
 * (e.g. a different material). Every other prop comes unchanged from `shape`, so a wireframe variant needs no copy of
 * the schema.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {import('./type').Move3DGPUWireframe} params.wireframe
 * @param {Record<string, import('./type').Move3DGPUWireframe>} [params.byLayer]
 * @param {Record<string, import('./type').Move3DGPUNodeProps>} [params.propsByLayer]
 * @returns {import('./type').Move3DGPUChildren[]}
 */
export const withWireframe = ({
    shape,
    wireframe,
    byLayer = {},
    propsByLayer = {},
}) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? {
                  ...props,
                  ...propsByLayer[props.layer],
                  wireframe: { ...wireframe, ...byLayer[props.layer] },
              }
            : props,
        children: withWireframe({
            shape: children ?? [],
            wireframe,
            byLayer,
            propsByLayer,
        }),
    }));
};

/**
 * Flatten the schema tree, parents always precede their children.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {number} params.extrude - Default thickness.
 * @param {import('./type').Move3DGPUMaterial} params.material - Default material.
 * @param {import('./type').Move3DGPUWireframe} params.wireframe - Default wireframe.
 * @returns {Move3DGpuNode[]}
 */
export const flattenShape = ({ shape, extrude, material, wireframe }) => {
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
                    wireframe: resolveWireframe(props.wireframe ?? wireframe),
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
 *     hiddenRange: { first: number; count: number };
 *     transparentNodes: TransparentNodeRange[];
 *     materials: Float32Array;
 *     lines: Float32Array;
 *     testedLineCount: number;
 *     xrayLineCount: number;
 * }}
 *   Solids in contiguous groups: opaque, `hidden` wireframe (depth only), transparent (opacity < 1, one range per
 *   node). `xray` wireframe nodes have no solid (lines and bounds only).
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
            wireframe: node.props.wireframe,
            // `xray` shows lines only: its solid is never drawn, only its bounds are needed.
            hasSolid: node.props.wireframe.mode !== 'xray',
        });
    }

    /**
     * Draw group of a node solid: wireframe `hidden` / `xray` replace the material.
     *
     * @param {number} nodeIndex
     * @returns {number} 0 opaque, 1 depth only, 2 no solid, 3 transparent.
     */
    const getGroup = (nodeIndex) => {
        const { material, wireframe } = nodes[nodeIndex].props;
        if (wireframe.mode === 'hidden') return 1;
        if (wireframe.mode === 'xray') return 2;
        return material.opacity < 1 ? 3 : 0;
    };

    items.sort((a, b) => getGroup(a.nodeIndex) - getGroup(b.nodeIndex));

    const {
        vertices,
        vertexCount,
        bounds,
        ranges,
        lines,
        testedLineCount,
        xrayLineCount,
    } = buildMesh({
        items,
        segmentLength: parsedSvg.segmentLength,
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
        nodes.map(({ props }) => ({
            material: props.material,
            wireframe: props.wireframe,
        }))
    );

    /**
    @type {TransparentNodeRange[]}
    */
    const transparentNodes = [];
    let opaqueVertexCount = 0;
    const hiddenRange = { first: 0, count: 0 };

    for (const { nodeIndex } of items) {
        const range = ranges.get(nodeIndex);
        if (!range || range.count === 0) continue;

        const group = getGroup(nodeIndex);

        if (group === 0) {
            opaqueVertexCount = range.first + range.count;
            continue;
        }

        if (group === 1) {
            if (hiddenRange.count === 0) hiddenRange.first = range.first;
            hiddenRange.count = range.first + range.count - hiddenRange.first;
            continue;
        }

        if (group === 2) continue;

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
            worldZ: 0,
        });
    }

    return {
        vertices,
        vertexCount,
        opaqueVertexCount,
        hiddenRange,
        transparentNodes,
        materials,
        lines,
        testedLineCount,
        xrayLineCount,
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
    multiply(
        rotationY(ax, SCRATCH_MATRIX_A),
        rotationX(ay, SCRATCH_MATRIX_B),
        SCENE_MATRIX
    );

    for (const node of nodes) {
        const { offsetX, offsetY, initialDepth } = node.props;
        const { depth, rotateX, rotateY } = node.values;

        translation(offsetX, offsetY, depth + initialDepth, LOCAL_MATRIX);

        if (rotateX !== 0 || rotateY !== 0) {
            const pivotX = node.pivot.x * scale;
            const pivotY = node.pivot.y * scale;

            // local = translate * pivot * rotateX * rotateY * -pivot
            multiply(
                LOCAL_MATRIX,
                translation(pivotX, pivotY, 0, OPERAND_MATRIX),
                SCRATCH_MATRIX_A
            );
            multiply(
                SCRATCH_MATRIX_A,
                rotationX(rotateX, OPERAND_MATRIX),
                SCRATCH_MATRIX_B
            );
            multiply(
                SCRATCH_MATRIX_B,
                rotationY(rotateY, OPERAND_MATRIX),
                SCRATCH_MATRIX_A
            );
            multiply(
                SCRATCH_MATRIX_A,
                translation(-pivotX, -pivotY, 0, OPERAND_MATRIX),
                LOCAL_MATRIX
            );
        }

        /**
         * World = parent world * local. Parents precede their children, so the parent matrix is already in `out`.
         */
        if (node.parent === -1) {
            multiplyAt(SCENE_MATRIX, 0, LOCAL_MATRIX, 0, out, node.index * 16);
        } else {
            multiplyAt(
                out,
                node.parent * 16,
                LOCAL_MATRIX,
                0,
                out,
                node.index * 16
            );
        }
    }
};

/**
 * Transparent draws sorted back to front by the node center in world space (css space: lower z = farther).
 *
 * Sorts `transparentNodes` in place and returns it: no allocation per frame.
 *
 * @param {object} params
 * @param {TransparentNodeRange[]} params.transparentNodes
 * @param {Float32Array} params.models - Current world matrices (16 floats per node).
 * @param {number} params.scale - Svg units -> px.
 * @returns {TransparentNodeRange[]}
 */
export const sortTransparentNodes = ({ transparentNodes, models, scale }) => {
    for (const item of transparentNodes) {
        const offset = item.nodeIndex * 16;
        item.worldZ =
            models[offset + 2] * item.center.x * scale +
            models[offset + 6] * item.center.y * scale +
            models[offset + 10] * item.center.z +
            models[offset + 14];
    }

    /**
     * Insertion sort in place: few items, almost sorted from the previous frame.
     */
    for (let index = 1; index < transparentNodes.length; index++) {
        const item = transparentNodes[index];
        let position = index - 1;

        while (
            position >= 0 &&
            transparentNodes[position].worldZ > item.worldZ
        ) {
            transparentNodes[position + 1] = transparentNodes[position];
            position--;
        }

        transparentNodes[position + 1] = item;
    }

    return transparentNodes;
};
