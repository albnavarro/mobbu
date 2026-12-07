import {
    getRotate,
    getRotateFromPosition,
} from '@commonComponent/move-3d/move-3d-item/utils';
import { multiply, rotationX, rotationY } from '@utils/svg-3d-gpu';

/**
 * Orbit of Move3DGPU: how the pointer moves the scene built by `@utils/svg-3d-gpu`. Same math of Move3D / Move3DItem.
 */

/**
 * Orbit props of a node (`Move3DGPUNodeProps`), defaults applied.
 *
 * @typedef {object} NodeMotion
 * @property {number} depth - Px at the largest orbit distance.
 * @property {'x' | 'y' | 'xy' | ''} rotate
 * @property {number} range
 * @property {number} initialRotate
 * @property {boolean} animate
 */

/**
 * Matrices reused by `getOrbitMatrix` (synchronous): a frame allocates nothing.
 */
const ROTATION_Y = new Float32Array(16);
const ROTATION_X = new Float32Array(16);

/**
 * @param {import('./type').Move3DGPUNodeProps} props
 * @returns {NodeMotion}
 */
export const resolveNodeMotion = (props) => ({
    depth: props.depth ?? 0,
    rotate: props.rotate ?? 'x',
    range: props.range ?? 20,
    initialRotate: props.initialRotate ?? 0,
    animate: props.animate ?? true,
});

/**
 * Scene matrix of the orbit, css equivalent of the scene container: `rotateY(ax) rotateX(ay)`.
 *
 * @param {object} params
 * @param {number} params.ax - Degrees.
 * @param {number} params.ay - Degrees.
 * @param {Float32Array} params.out
 * @returns {Float32Array}
 */
export const getOrbitMatrix = ({ ax, ay, out }) =>
    multiply(rotationY(ax, ROTATION_Y), rotationX(ay, ROTATION_X), out);

/**
 * Animated value of the bend: `angle + range × delta / factor`, within `±max`.
 *
 * @param {import('@utils/svg-3d-gpu/gpu/deform/index').ResolvedBend} bend
 * @param {number} delta - Orbit distance (as the rotation of the nodes).
 * @param {number} factor
 * @returns {number} Degrees, 0 when off.
 */
export const getBendAngle = (bend, delta, factor) => {
    if (!bend.isActive) return 0;
    const value = bend.angle + (bend.range * delta) / factor;
    return Math.min(bend.max, Math.max(-bend.max, value));
};

/**
 * Largest absolute value the bend can reach with the orbit: the slicing of the mesh is sized on it
 * (`getMaxBendAngle` of `buildSceneMesh`).
 *
 * @param {import('@utils/svg-3d-gpu/gpu/deform/index').ResolvedBend} bend
 * @param {number} maxDelta - Largest orbit distance (`hypot(xLimit, yLimit)`).
 * @param {number} factor
 * @returns {number} Degrees.
 */
export const getMaxBendAngle = (bend, maxDelta, factor) => {
    return bend.isActive
        ? Math.min(
              bend.max,
              Math.abs(bend.angle) + (Math.abs(bend.range) * maxDelta) / factor
          )
        : 0;
};

/**
 * Same math of `Move3DItem` move(): target values for a node lerp.
 *
 * @param {object} params
 * @param {import('@utils/svg-3d-gpu/scene/nodes').SceneNode} params.node
 * @param {NodeMotion} params.motion
 * @param {number} params.delta
 * @param {number} params.factor
 * @returns {import('@utils/svg-3d-gpu/scene/nodes').NodeValues}
 */
export const getNodeTarget = ({ node, motion, delta, factor }) => {
    const { depth, initialRotate, range, rotate } = motion;

    const baseRotate = getRotate({
        startRotation: initialRotate,
        range,
        delta,
        limit: factor,
    });

    const { rotateX, rotateY } = getRotateFromPosition({
        rotate,
        anchorPoint: node.props.anchorPoint,
        baseRotateX: baseRotate,
        baseRotateY: baseRotate,
    });

    return {
        depth: Math.round((depth * delta) / factor),
        rotateX,
        rotateY,
        bend: getBendAngle(node.props.bend, delta, factor),
    };
};
