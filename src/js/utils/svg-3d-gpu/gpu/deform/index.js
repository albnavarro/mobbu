import { DEFORM_FLOATS } from './point';

/**
 * Bend of the solids (`DEFORM.md`): the slab wraps around a cylinder, or a sphere with `direction: 'both'`. Off by default: without it no slicing, no data,
 * the mesh and the frame of today.
 *
 * - Resolution of the prop (defaults, limits), value at rest. The animated angle (`NodeValues.bend`) and its largest
 *   value (`getMaxBendAngle` of `getDeformSetup`) come from the component that moves the scene: the formula with
 *   `range` is its own (Move3DGPU: `angle + range × delta / factor`).
 * - Owners: a bend bends its node and every descendant as one space (`DEFORM.md` §2, _Ereditarietà_). A descendant
 *   with its own bend replaces the inherited one for its subtree. On the root node: the whole drawing.
 * - Per frame data of the shader (`computeDeforms`), see `./point.js` for the layout.
 *
 * Slicing of the mesh: `./mesh.js`. Formulas: `./point.js` (JS) and `deformVertex` in `../shader.js` (WGSL).
 */

const DEGREES_TO_RADIANS = Math.PI / 180;

/**
 * Owner of a node without bend.
 */
export const NO_OWNER = -1;

const DEFAULT_BEND_STEP = 3;
const MIN_STEP = 0.5;
const MAX_STEP = 90;
const MAX_BEND_ANGLE = 360;

/**
 * @typedef {import('../../type').Svg3DDeformOrigin} DeformOrigin
 */

/**
 * @typedef {object} ResolvedBend
 * @property {boolean} isActive - `angle` or `range` not 0.
 * @property {boolean} isExcluded - `bend: false`: the node and its subtree leave the inherited bend.
 * @property {number} angle - Degrees of curvature on the whole reference length.
 * @property {number} range - Degrees added by the interaction (its formula belongs to the component).
 * @property {number} direction - Degrees from the horizontal (css: clockwise on screen), 0 when spherical.
 * @property {boolean} isSpherical - `direction: 'both'`: the slab wraps around a sphere.
 * @property {DeformOrigin} origin - Fixed line: only its position along `direction` counts. Spherical: fixed point.
 * @property {number} max - Degrees, limit of the absolute animated value (at most 360).
 * @property {number} step - Degrees between two planes of the slicing.
 */

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
const toNumber = (value, fallback) => {
    if (value === undefined || value === null) return fallback;
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
};

/**
 * @param {unknown} origin
 * @returns {DeformOrigin}
 */
const resolveOrigin = (origin) => {
    // Any string: parsed like `anchorPoint` (unknown words give the center).
    if (typeof origin === 'string') return /** @type {DeformOrigin} */ (origin);

    if (origin && typeof origin === 'object') {
        const { x, y } = /** @type {{ x?: unknown; y?: unknown }} */ (origin);
        return { x: toNumber(x, 0.5), y: toNumber(y, 0.5) };
    }

    return 'center';
};

/**
 * @param {import('../../type').Svg3DBend['direction']} direction
 * @returns {number}
 */
const resolveDirection = (direction) => {
    if (direction === undefined || direction === 'horizontal') return 0;
    if (direction === 'vertical') return 90;
    if (typeof direction === 'number' && Number.isFinite(direction))
        return direction;

    console.warn(`svg-3d-gpu: unknown bend direction "${direction}"`);
    return 0;
};

/**
 * `false` excludes the node (and its descendants without a bend of their own) from the inherited bend, e.g. a
 * background far behind the axis of the cylinder, which would turn inside out.
 *
 * @param {import('../../type').Svg3DBend | false} [value]
 * @returns {ResolvedBend}
 */
export const resolveBend = (value) => {
    const isExcluded = value === false;
    const bend = isExcluded ? undefined : value;
    const angle = toNumber(bend?.angle, 0);
    const range = toNumber(bend?.range, 0);
    const isSpherical = bend?.direction === 'both';
    const max = Math.min(
        MAX_BEND_ANGLE,
        Math.max(0, toNumber(bend?.max, MAX_BEND_ANGLE))
    );

    return {
        isActive: (angle !== 0 || range !== 0) && max > 0,
        isExcluded,
        angle,
        range,
        direction: isSpherical ? 0 : resolveDirection(bend?.direction),
        isSpherical,
        origin: resolveOrigin(bend?.origin),
        max,
        step: Math.min(
            MAX_STEP,
            Math.max(MIN_STEP, toNumber(bend?.step, DEFAULT_BEND_STEP))
        ),
    };
};

/**
 * Value of the bend at rest: `angle`, within `±max`. The component that moves the scene animates it from here
 * (`NodeValues.bend`, e.g. Move3DGPU adds `range × delta / factor`).
 *
 * @param {ResolvedBend} bend
 * @returns {number} Degrees, 0 when off.
 */
export const getRestBendAngle = (bend) =>
    bend.isActive ? Math.min(bend.max, Math.max(-bend.max, bend.angle)) : 0;

/**
 * Largest absolute value of a bend that does not move (`range` not used): the default of `getMaxBendAngle` in
 * `getDeformSetup` / `buildSceneMesh`. A component that animates the bend passes its own.
 *
 * @param {ResolvedBend} bend
 * @returns {number} Degrees.
 */
export const getStaticMaxBendAngle = (bend) => {
    return bend.isActive ? Math.min(bend.max, Math.abs(bend.angle)) : 0;
};

/**
 * Point of a box: anchor vocabulary (`center`, `left`, `top-right`, ...) or fractions of the box (`{ x: 0..1, y: 0..1
 * }`). Center of an empty box: the origin.
 *
 * @param {import('../extrude').Bounds} bounds
 * @param {DeformOrigin} origin
 * @returns {{ x: number; y: number }}
 */
export const getBoxPoint = (bounds, origin) => {
    if (!Number.isFinite(bounds.minX)) return { x: 0, y: 0 };

    if (typeof origin === 'object') {
        return {
            x: bounds.minX + (bounds.maxX - bounds.minX) * origin.x,
            y: bounds.minY + (bounds.maxY - bounds.minY) * origin.y,
        };
    }

    const anchor = origin.toLowerCase();

    const x = (() => {
        if (anchor.includes('left')) return bounds.minX;
        if (anchor.includes('right')) return bounds.maxX;
        return (bounds.minX + bounds.maxX) / 2;
    })();

    const y = (() => {
        if (anchor.includes('top')) return bounds.minY;
        if (anchor.includes('bottom')) return bounds.maxY;
        return (bounds.minY + bounds.maxY) / 2;
    })();

    return { x, y };
};

/**
 * Bend owner of every node: the first of the node itself and its ancestors with an active bend. A node with
 * `bend: false` has no owner and passes none to its descendants (a descendant with its own bend owns its subtree).
 *
 * @param {import('../../scene/nodes').SceneNode[]} nodes - Parents first.
 * @returns {number[]} Node index or `NO_OWNER`.
 */
export const getBendOwners = (nodes) => {
    /**
    @type {number[]}
    */
    const owners = [];

    for (const { index, parent, props } of nodes) {
        if (props.bend.isActive) {
            owners[index] = index;
        } else if (props.bend.isExcluded) {
            owners[index] = NO_OWNER;
        } else {
            owners[index] = parent >= 0 ? owners[parent] : NO_OWNER;
        }
    }

    return owners;
};

/**
 * Position of a node in the space of its bend owner (px): the sum of `offsetX`, `offsetY` and depth (animated +
 * `initialDepth`) from the owner (excluded) to the node. The rotations in between are left out (light inheritance,
 * `DEFORM.md` §4).
 *
 * @param {import('../../scene/nodes').SceneNode[]} nodes
 * @param {number} node
 * @param {number} owner
 * @returns {{ x: number; y: number; z: number }}
 */
const getOwnerOffset = (nodes, node, owner) => {
    const offset = { x: 0, y: 0, z: 0 };
    let current = node;

    while (current !== owner && current >= 0) {
        const { props, values, parent } = nodes[current];
        offset.x += props.offsetX;
        offset.y += props.offsetY;
        offset.z += values.depth + props.initialDepth;
        current = parent;
    }

    return offset;
};

/**
 * Bend of an owner, in centered svg units: fixed line and reference length on the box of the owner (node and
 * descendants, at rest, not deformed: the box of `anchorPoint`).
 *
 * Spherical: fixed point, direction `(0, 0)` (the radial one, see `./point.js`), reference length the longer side of
 * the box: on a wide drawing the horizontal profile is the one of `direction: 'horizontal'`.
 *
 * @typedef {object} BendFrame
 * @property {ResolvedBend} bend
 * @property {{ x: number; y: number }} origin - Svg units.
 * @property {[number, number]} direction - Unit vector, `(0, 0)` when spherical.
 * @property {number} length - Svg units, size of the box along `direction` (spherical: the longer side).
 * @property {number} reach - Svg units, distance from the origin of the farthest corner of the box (spherical only,
 *   for the warning on the back pole of the sphere).
 */

/**
 * @param {ResolvedBend} bend
 * @param {import('../extrude').Bounds} bounds
 * @returns {BendFrame}
 */
export const getBendFrame = (bend, bounds) => {
    const origin = getBoxPoint(bounds, bend.origin);

    if (bend.isSpherical) {
        if (!Number.isFinite(bounds.minX))
            return { bend, origin, direction: [0, 0], length: 0, reach: 0 };

        return {
            bend,
            origin,
            direction: [0, 0],
            length: Math.max(
                bounds.maxX - bounds.minX,
                bounds.maxY - bounds.minY
            ),
            reach: Math.hypot(
                Math.max(origin.x - bounds.minX, bounds.maxX - origin.x),
                Math.max(origin.y - bounds.minY, bounds.maxY - origin.y)
            ),
        };
    }

    const angle = bend.direction * DEGREES_TO_RADIANS;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const length = Number.isFinite(bounds.minX)
        ? Math.abs(dx) * (bounds.maxX - bounds.minX) +
          Math.abs(dy) * (bounds.maxY - bounds.minY)
        : 0;

    return { bend, origin, direction: [dx, dy], length, reach: 0 };
};

/**
 * Families of planes of the slicing of a node of the owner (`./mesh.js`), every `length × step / maxAngle`: the bend
 * turns at most `step` between two planes. Cylinder: planes across `direction`. Sphere: the bend depends on both x and
 * y, a grid of planes across x, then across y (the diagonal of a cell turns at most `step × √2`).
 *
 * @param {BendFrame} frame
 * @param {number} maxAngle - Degrees.
 * @returns {import('./mesh').NodeSlicing}
 */
const getBendSlicing = (frame, maxAngle) => {
    const spacing = (frame.length * frame.bend.step) / maxAngle;

    if (frame.bend.isSpherical)
        return [
            { direction: [1, 0], origin: frame.origin.x, spacing },
            { direction: [0, 1], origin: frame.origin.y, spacing },
        ];

    const [dx, dy] = frame.direction;
    return [
        {
            direction: frame.direction,
            origin: frame.origin.x * dx + frame.origin.y * dy,
            spacing,
        },
    ];
};

/**
 * Static data of the bend, from the scene build: everything the frame needs except the animated values.
 *
 * @typedef {object} DeformSetup
 * @property {boolean} hasDeform - Some node is bent.
 * @property {number[]} bendOwners - By node index (`getBendOwners`).
 * @property {Map<number, BendFrame>} bendFrames - By owner: only the bends that can leave the plane (a box with a
 *   length, an angle that can differ from 0).
 */

/**
 * @returns {DeformSetup}
 */
export const createEmptyDeformSetup = () => ({
    hasDeform: false,
    bendOwners: [],
    bendFrames: new Map(),
});

/**
 * Static data of the bend and slicing of the bent nodes, once the mesh and the bounds are known.
 *
 * @param {object} params
 * @param {import('../../scene/nodes').SceneNode[]} params.nodes
 * @param {import('../extrude').Bounds[]} params.subtreeBounds - Node and descendants, by node index.
 * @param {import('./mesh').ShapeRange[]} params.shapes
 * @param {(bend: ResolvedBend) => number} params.getMaxBendAngle - Largest absolute angle (degrees) the bend of an
 *   owner can reach while the scene moves: the slicing is sized on it.
 * @param {number} params.svgScale - Only for the warning on a bend tighter than the thickness.
 * @returns {{ setup: DeformSetup; slicing: Map<number, import('./mesh').NodeSlicing> }}
 */
export const getDeformSetup = ({
    nodes,
    subtreeBounds,
    shapes,
    getMaxBendAngle,
    svgScale,
}) => {
    const setup = createEmptyDeformSetup();

    /**
    @type {Map<number, import('./mesh').NodeSlicing>}
    */
    const slicing = new Map();

    const solids = new Set(shapes.map(({ nodeIndex }) => nodeIndex));
    setup.bendOwners = getBendOwners(nodes);

    /**
     * Largest angle of every owner, degrees.
     *
     * @type {Map<number, number>}
     */
    const maxAngles = new Map();

    const owners = new Set(setup.bendOwners);
    for (const owner of owners) {
        if (owner === NO_OWNER) continue;

        const frame = getBendFrame(
            nodes[owner].props.bend,
            subtreeBounds[owner]
        );
        const maxAngle = getMaxBendAngle(frame.bend);
        if (maxAngle === 0 || frame.length === 0) continue;

        setup.bendFrames.set(owner, frame);
        maxAngles.set(owner, maxAngle);

        /**
         * Sphere: past 180° from the origin the plane wraps beyond the back pole and overlaps itself.
         */
        const cornerAngle = (maxAngle * frame.reach) / frame.length;
        if (cornerAngle > 180)
            console.warn(
                `svg-3d-gpu: spherical bend of "${nodes[owner].props.layer || owner}" reaches ${cornerAngle.toFixed(0)}° at the corners (over 180°), the shape overlaps itself: lower \`max\``
            );
    }

    setup.hasDeform = setup.bendFrames.size > 0;

    for (const node of nodes) {
        const { extrude } = node.props;
        const owner = setup.bendOwners[node.index];
        const frame = setup.bendFrames.get(owner);
        const maxAngle = maxAngles.get(owner);
        if (!frame || !maxAngle) continue;

        if (extrude > 0 && svgScale > 0) {
            const radius =
                (frame.length * svgScale) / (maxAngle * DEGREES_TO_RADIANS);
            if (radius <= extrude)
                console.warn(
                    `svg-3d-gpu: bend radius (${radius.toFixed(0)}px) below the thickness of "${node.props.layer || node.index}" (${extrude}px), the solid turns inside out`
                );
        }

        if (solids.has(node.index))
            slicing.set(node.index, getBendSlicing(frame, maxAngle));
    }

    return { setup, slicing };
};

/**
 * Parameters of every node for the shader (`DEFORM_FLOATS` per node, `./point.js`), written into `out`. A node without
 * bend gets zeros: the shader takes the path of today. The parameters of the owner are copied on each descendant,
 * with the offset of the node in the space of the owner (`getOwnerOffset`).
 *
 * @param {object} params
 * @param {import('../../scene/nodes').SceneNode[]} params.nodes
 * @param {DeformSetup} params.setup
 * @param {number} params.scale - Svg units -> px.
 * @param {Float32Array} params.out
 * @returns {Float32Array}
 */
export const computeDeforms = ({ nodes, setup, scale, out }) => {
    out.fill(0);
    if (!setup.hasDeform) return out;

    for (const node of nodes) {
        const owner = setup.bendOwners[node.index];
        const frame = setup.bendFrames.get(owner);
        if (!frame) continue;

        const base = node.index * DEFORM_FLOATS;
        const offset = getOwnerOffset(nodes, node.index, owner);

        out[base] = frame.origin.x * scale;
        out[base + 1] = frame.origin.y * scale;
        out[base + 2] = frame.direction[0];
        out[base + 3] = frame.direction[1];
        out[base + 4] = offset.x;
        out[base + 5] = offset.y;
        out[base + 6] = offset.z;
        out[base + 7] =
            (nodes[owner].values.bend * DEGREES_TO_RADIANS) /
            (frame.length * scale);
    }

    return out;
};
