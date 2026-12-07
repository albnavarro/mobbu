import { deformInto, isDeformed } from '../gpu/deform/point';
import {
    multiply,
    multiplyAt,
    rotationX,
    rotationY,
    translation,
} from '../gpu/mat4';

/**
 * Matrices reused by `computeModels` (synchronous, so every instance can share them): a frame allocates nothing.
 */
const LOCAL_MATRIX = new Float32Array(16);
const OPERAND_MATRIX = new Float32Array(16);
const SCRATCH_MATRIX_A = new Float32Array(16);
const SCRATCH_MATRIX_B = new Float32Array(16);

/**
 * Bent point of the frame (`deformInto`: position xyz, normal xyz), float64 as the points it comes from.
 */
const DEFORMED = new Float64Array(6);

/**
 * Compute every node model matrix into `out` (16 floats per node).
 *
 * Css equivalent:
 *
 * - Scene container: `sceneMatrix` (how the component moves the whole scene: the rotation of an orbit, the translation
 *   of a parallax, ...). Css px, origin at the center of the drawing.
 * - Node: translate3d(offsetX, offsetY, depth + initialDepth) rotateX() rotateY() around the anchor pivot.
 *
 * @param {object} params
 * @param {import('./nodes').SceneNode[]} params.nodes
 * @param {Float32Array} params.sceneMatrix - Column major 4x4 (`../gpu/mat4.js`).
 * @param {number} params.scale - Svg units -> px.
 * @param {Float32Array} params.out
 */
export const computeModels = ({ nodes, sceneMatrix, scale, out }) => {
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
            multiplyAt(sceneMatrix, 0, LOCAL_MATRIX, 0, out, node.index * 16);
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
 * @param {import('./mesh').TransparentNodeRange[]} params.transparentNodes
 * @param {Float32Array} params.models - Current world matrices (16 floats per node).
 * @param {number} params.scale - Svg units -> px.
 * @param {Float32Array} [params.deforms] - Deformations of the frame (`computeDeforms`): the center of a deformed node
 *   is deformed too.
 * @returns {import('./mesh').TransparentNodeRange[]}
 */
export const sortTransparentNodes = ({
    transparentNodes,
    models,
    scale,
    deforms,
}) => {
    for (const item of transparentNodes) {
        const offset = item.nodeIndex * 16;
        const { x, y, z } = item.center;

        // Same operations of a scene without bend when the node is not bent: the same floats.
        if (deforms && isDeformed(deforms, item.nodeIndex)) {
            deformInto(
                deforms,
                item.nodeIndex,
                x * scale,
                y * scale,
                z,
                0,
                0,
                1,
                DEFORMED
            );
            item.worldZ =
                models[offset + 2] * DEFORMED[0] +
                models[offset + 6] * DEFORMED[1] +
                models[offset + 10] * DEFORMED[2] +
                models[offset + 14];
            continue;
        }

        item.worldZ =
            models[offset + 2] * x * scale +
            models[offset + 6] * y * scale +
            models[offset + 10] * z +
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
