import {
    getRotate,
    getRotateFromPosition,
} from '@commonComponent/move-3d/move-3d-item/utils';
import { buildMesh, createEmptyBounds } from './gpu/extrude';
import {
    getBoxPoint,
    getBendAngle,
    getDeformSetup,
    resolveBend,
} from './gpu/deform/index';
import { sliceMesh } from './gpu/deform/mesh';
import { deformInto, isDeformed } from './gpu/deform/point';
import { resolveTaper, taperMesh } from './gpu/deform/taper';
import {
    buildMaterialBuffer,
    resolveBevel,
    resolveMaterial,
    resolvePrepare,
    resolveWireframe,
} from './gpu/materials';
import {
    multiply,
    multiplyAt,
    rotationX,
    rotationY,
    translation,
} from './gpu/mat4';
import { DEFAULT_DETAIL } from './gpu/svg-to-shapes';

/**
 * Matrices reused by `computeModels` (synchronous, so every instance can share them): a frame allocates nothing.
 */
const SCENE_MATRIX = new Float32Array(16);
const LOCAL_MATRIX = new Float32Array(16);
const OPERAND_MATRIX = new Float32Array(16);
const SCRATCH_MATRIX_A = new Float32Array(16);
const SCRATCH_MATRIX_B = new Float32Array(16);

/**
 * Bent point of the frame (`deformInto`: position xyz, normal xyz), float64 as the points it comes from.
 */
const DEFORMED = new Float64Array(6);

/**
 * @typedef {object} Move3DGpuNode
 * @property {number} index
 * @property {number} parent - -1 for root nodes.
 * @property {Required<
 *     Omit<
 *         import('./type').Move3DGPUNodeProps,
 *         | 'layer'
 *         | 'extrude'
 *         | 'id'
 *         | 'material'
 *         | 'wireframe'
 *         | 'bevel'
 *         | 'prepare'
 *         | 'taper'
 *         | 'castShadow'
 *         | 'receiveShadow'
 *         | 'bend'
 *     >
 * > & {
 *     layer: string;
 *     extrude: number;
 *     material: import('./gpu/materials').ResolvedMaterial;
 *     wireframe: import('./gpu/materials').ResolvedWireframe;
 *     bevel: import('./gpu/materials').ResolvedBevel;
 *     prepare: import('./gpu/materials').ResolvedPrepare;
 *     taper: import('./gpu/deform/taper').ResolvedTaper;
 *     castShadow: boolean;
 *     receiveShadow: boolean;
 *     bend: import('./gpu/deform/index').ResolvedBend;
 * }} props
 * @property {NodeValues} values - Current animated values.
 * @property {{ x: number; y: number }} pivot - Centered svg units.
 */

/**
 * @typedef {object} NodeValues
 * @property {number} depth - Px.
 * @property {number} rotateX - Degrees.
 * @property {number} rotateY - Degrees.
 * @property {number} bend - Degrees, 0 = no bend (of the subtree when the node owns a bend).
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
 * @typedef {object} ShadowCaster
 * @property {number} nodeIndex
 * @property {number} minX - Centered svg units.
 * @property {number} minY
 * @property {number} maxX
 * @property {number} maxY
 * @property {number} minZ - Px (back cap).
 * @property {number} maxZ - Px (front cap + paint order steps).
 */

/**
 * Copy of a schema with per layer node props merged on top (e.g. `castShadow: false` on a layer, a different
 * material): every other prop comes unchanged from `shape`, a variant needs no copy of the schema.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {Record<string, import('./type').Move3DGPUNodeProps>} params.propsByLayer
 * @returns {import('./type').Move3DGPUChildren[]}
 */
export const withLayerProps = ({ shape, propsByLayer }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer ? { ...props, ...propsByLayer[props.layer] } : props,
        children: withLayerProps({ shape: children ?? [], propsByLayer }),
    }));
};

/**
 * Copy of a schema with `props` merged into the nodes at the top level (the roots of the tree), e.g. a `bend` that the
 * whole tree inherits. Children are shared with `shape`.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {import('./type').Move3DGPUNodeProps} params.props
 * @returns {import('./type').Move3DGPUChildren[]}
 */
export const withRootProps = ({ shape, props }) =>
    shape.map((node) => ({ ...node, props: { ...node.props, ...props } }));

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
 * Copy of a schema with a bevel on every node that has a layer: `bevel` is shared, `byLayer` merges per layer overrides
 * on top of it (e.g. no bevel on a thin layer: `{ segments: 0 }`). Every other prop comes unchanged from `shape`.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {import('./type').Move3DGPUBevel} params.bevel
 * @param {Record<string, import('./type').Move3DGPUBevel>} [params.byLayer]
 * @returns {import('./type').Move3DGPUChildren[]}
 */
export const withBevel = ({ shape, bevel, byLayer = {} }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? { ...props, bevel: { ...bevel, ...byLayer[props.layer] } }
            : props,
        children: withBevel({ shape: children ?? [], bevel, byLayer }),
    }));
};

/**
 * Copy of a schema with a preparation of the outline (`close` / `open`) on every node that has a layer: `prepare` is
 * shared, the `prepare` the node already has in `shape` goes on top of it, then `byLayer` (e.g. an opening on one layer
 * only: `{ open: 3 }`). Every other prop comes unchanged from `shape`.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {import('./type').Move3DGPULayerPrepare} params.prepare
 * @param {Record<string, import('./type').Move3DGPULayerPrepare>} [params.byLayer]
 * @returns {import('./type').Move3DGPUChildren[]}
 */
export const withPrepare = ({ shape, prepare, byLayer = {} }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? {
                  ...props,
                  prepare: {
                      ...prepare,
                      ...props.prepare,
                      ...byLayer[props.layer],
                  },
              }
            : props,
        children: withPrepare({ shape: children ?? [], prepare, byLayer }),
    }));
};

/**
 * Copy of a schema with a taper on every node that has a layer: `taper` is shared, `byLayer` merges per layer overrides
 * on top of it (e.g. a bulge on one layer only, or `{ scale: 1 }` to leave a layer straight). Every other prop comes
 * unchanged from `shape`.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {import('./type').Move3DGPUTaper} params.taper
 * @param {Record<string, import('./type').Move3DGPUTaper>} [params.byLayer]
 * @returns {import('./type').Move3DGPUChildren[]}
 */
export const withTaper = ({ shape, taper, byLayer = {} }) => {
    return shape.map(({ props, children }) => ({
        props: props.layer
            ? { ...props, taper: { ...taper, ...byLayer[props.layer] } }
            : props,
        children: withTaper({ shape: children ?? [], taper, byLayer }),
    }));
};

/**
 * Color that follows the `theme` prop of Move3DGPU (e.g. a wireframe black on light, white on dark): a color function
 * (`Move3DGPUColor`), resolved when the scene is built and again on every theme change.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUColorValue} params.light
 * @param {import('./type').Move3DGPUColorValue} params.dark
 * @returns {import('./type').Move3DGPUColor}
 */
export const byTheme =
    ({ light, dark }) =>
    ({ theme }) =>
        theme === 'dark' ? dark : light;

/**
 * Copy of a schema with a curve resolution (`detail`) on every node that has a layer: `detail` for the whole shape,
 * `byLayer` on top of it (e.g. fewer triangles on a small layer: `{ letter_p_pieces: 150 }`). Without `detail` the
 * nodes not in `byLayer` keep their own value (or the component prop). Every other prop comes unchanged from `shape`.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {number} [params.detail]
 * @param {Record<string, number>} [params.byLayer]
 * @returns {import('./type').Move3DGPUChildren[]}
 */
export const withDetail = ({ shape, detail, byLayer = {} }) => {
    return shape.map(({ props, children }) => {
        const value = props.layer
            ? (byLayer[props.layer] ?? detail ?? props.detail)
            : undefined;

        return {
            props: value === undefined ? props : { ...props, detail: value },
            children: withDetail({ shape: children ?? [], detail, byLayer }),
        };
    });
};

/**
 * Curve resolution of a node: segments along the viewBox width, rounded, limits of the component prop (60..2400),
 * `DEFAULT_DETAIL` when not a number.
 *
 * @param {number} value
 * @returns {number}
 */
const resolveDetail = (value) =>
    Number.isFinite(value)
        ? Math.min(2400, Math.max(60, Math.round(value)))
        : DEFAULT_DETAIL;

/**
 * Flatten the schema tree, parents always precede their children.
 *
 * @param {object} params
 * @param {import('./type').Move3DGPUChildren[]} params.shape
 * @param {number} params.extrude - Default thickness.
 * @param {import('./type').Move3DGPUMaterial} params.material - Default material.
 * @param {import('./type').Move3DGPUWireframe} params.wireframe - Default wireframe.
 * @param {import('./type').Move3DGPUBevel} [params.bevel] - Default bevel.
 * @param {import('./type').Move3DGPULayerPrepare} [params.prepare] - Default preparation of the outline.
 * @param {import('./type').Move3DGPUTaper} [params.taper] - Default taper.
 * @param {number} [params.detail] - Default curve resolution (segments along the viewBox width).
 * @param {import('./type').Move3DGPUTheme} [params.theme] - Theme passed to the color functions.
 * @returns {Move3DGpuNode[]}
 */
export const flattenShape = ({
    shape,
    extrude,
    material,
    wireframe,
    bevel = {},
    prepare = {},
    taper = {},
    detail = DEFAULT_DETAIL,
    theme = 'light',
}) => {
    /**
     * @type {import('./type').Move3DGPUColorContext}
     */
    const colorContext = { theme };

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
            const resolvedMaterial = resolveMaterial(
                props.material ?? material
            );
            const resolvedWireframe = resolveWireframe(
                props.wireframe ?? wireframe,
                colorContext
            );

            /**
             * Default caster: a visible opaque solid (glass lets the light through, `hidden` / `xray` solids are not
             * drawn).
             */
            const isVisibleOpaque =
                resolvedMaterial.opacity >= 1 &&
                (resolvedWireframe.mode === 'none' ||
                    resolvedWireframe.mode === 'overlay');

            const resolvedBend = resolveBend(props.bend);

            nodes.push({
                index,
                parent,
                props: {
                    layer: props.layer ?? '',
                    extrude: props.extrude ?? extrude,
                    material: resolvedMaterial,
                    wireframe: resolvedWireframe,
                    bevel: resolveBevel(props.bevel ?? bevel),
                    prepare: resolvePrepare(props.prepare ?? prepare),
                    taper: resolveTaper(props.taper ?? taper),
                    detail: resolveDetail(props.detail ?? detail),
                    castShadow: props.castShadow ?? isVisibleOpaque,
                    receiveShadow: props.receiveShadow ?? true,
                    depth: props.depth ?? 0,
                    initialDepth: props.initialDepth ?? 0,
                    rotate: props.rotate ?? 'x',
                    range: props.range ?? 20,
                    initialRotate: props.initialRotate ?? 0,
                    anchorPoint: props.anchorPoint ?? 'center',
                    animate: props.animate ?? true,
                    offsetX: Number(props.offsetX ?? 0) || 0,
                    offsetY: Number(props.offsetY ?? 0) || 0,
                    bend: resolvedBend,
                },
                // At rest (delta 0) the bend has its `angle`.
                values: {
                    depth: 0,
                    rotateX: 0,
                    rotateY: 0,
                    bend: getBendAngle(resolvedBend, 0, 1),
                },
                pivot: { x: 0, y: 0 },
            });

            visit(children ?? [], index);
        }
    };

    visit(shape, -1);

    return nodes;
};

/**
 * Build the scene mesh and compute every node pivot (anchor point on the bounds of the node subtree).
 *
 * @param {object} params
 * @param {Move3DGpuNode[]} params.nodes
 * @param {import('./gpu/svg-to-shapes').ParsedSvg} params.parsedSvg
 * @param {number} params.svgScale - Svg units -> css px: bevel depth and normals are in px, a beveled scene is built
 *   again when the scale changes.
 * @param {number} params.drawingScale - Svg units -> css px with the drawing at `maxWidth`: the bevel radius and the
 *   preparation of the outline are given at this scale (proportional to the drawing).
 * @param {number} [params.maxDelta] - Largest orbit distance (`hypot(xLimit, yLimit)`): sizes the slicing of the
 *   deformations with a `range`.
 * @param {number} [params.factor]
 * @returns {{
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     opaqueVertexCount: number;
 *     hiddenRange: { first: number; count: number };
 *     transparentNodes: TransparentNodeRange[];
 *     shadowCasters: ShadowCaster[];
 *     materials: Float32Array;
 *     lines: Float32Array;
 *     testedLineCount: number;
 *     xrayLineCount: number;
 *     intersectionLineWidth: number;
 *     hasSilhouettes: boolean;
 *     deformSetup: import('./gpu/deform/index').DeformSetup;
 * }}
 *   Solids in contiguous groups: opaque, `hidden` wireframe (depth only), transparent (opacity < 1, one range per
 *   node). `xray` wireframe nodes have no solid (lines and bounds only). `intersectionLineWidth`: widest line (css px)
 *   of the solids that draw intersection or silhouette lines, 0 = none (opaque and `hidden` solids only: glass writes no
 *   depth). `hasSilhouettes`: one of them draws silhouette lines.
 */
export const buildSceneMesh = ({
    nodes,
    parsedSvg,
    svgScale,
    drawingScale,
    maxDelta = 0,
    factor = 1,
}) => {
    const { viewBox } = parsedSvg;

    /**
    @type {import('./gpu/extrude').MeshItem[]}
    */
    const items = [];

    for (const node of nodes) {
        if (!node.props.layer) continue;

        const layer = parsedSvg.getLayer(node.props.layer, node.props.detail);
        if (!layer) {
            console.warn(`Move3DGPU: layer "${node.props.layer}" not found`);
            continue;
        }

        items.push({
            nodeIndex: node.index,
            extrude: node.props.extrude,
            shapes: layer.shapes,
            segmentLength: layer.segmentLength,
            wireframe: node.props.wireframe,
            bevel: node.props.bevel,
            prepare: node.props.prepare,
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

    const builtMesh = buildMesh({
        items,
        svgScale,
        drawingScale,
        center: {
            x: viewBox.x + viewBox.width / 2,
            y: viewBox.y + viewBox.height / 2,
        },
    });
    const { bounds } = builtMesh;

    /**
     * Taper (`docs/TAPER.md`), before the bend: the bend slices and bends the tapered solids. Without taper the mesh of
     * `buildMesh` as it is.
     */
    const tapers = new Map(
        nodes
            .filter(({ props }) => props.layer && props.taper.isActive)
            .map(({ index, props }) => [index, props.taper])
    );
    const { extents: taperExtents, ...mesh } =
        tapers.size > 0
            ? taperMesh({ ...builtMesh, tapers, svgScale })
            : { ...builtMesh, extents: new Map() };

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
        node.pivot = getBoxPoint(current, node.props.anchorPoint);

        if (node.parent === -1) continue;

        const parentBounds = subtreeBounds[node.parent];
        parentBounds.minX = Math.min(parentBounds.minX, current.minX);
        parentBounds.minY = Math.min(parentBounds.minY, current.minY);
        parentBounds.maxX = Math.max(parentBounds.maxX, current.maxX);
        parentBounds.maxY = Math.max(parentBounds.maxY, current.maxY);
    }

    /**
     * Deformations (`DEFORM.md`): the deformed nodes are sliced, the others keep the mesh of `buildMesh` (no
     * deformation: the same buffers).
     */
    const { setup: deformSetup, slicing } = getDeformSetup({
        nodes,
        subtreeBounds,
        shapes: mesh.shapes,
        maxDelta,
        factor,
        svgScale,
    });

    const {
        vertices,
        vertexCount,
        ranges,
        lines,
        testedLineCount,
        xrayLineCount,
    } = slicing.size > 0 ? sliceMesh({ ...mesh, slicing }) : mesh;

    const materials = buildMaterialBuffer(
        nodes.map(({ props }) => ({
            material: props.material,
            wireframe: props.wireframe,
            castShadow: props.castShadow,
            receiveShadow: props.receiveShadow,
        }))
    );

    /**
    @type {TransparentNodeRange[]}
    */
    const transparentNodes = [];
    let opaqueVertexCount = 0;
    const hiddenRange = { first: 0, count: 0 };

    /**
    @type {ShadowCaster[]}
    */
    const shadowCasters = [];
    let intersectionLineWidth = 0;
    let hasSilhouettes = false;

    for (const { nodeIndex } of items) {
        const range = ranges.get(nodeIndex);
        if (!range || range.count === 0) continue;

        const { props } = nodes[nodeIndex];
        const ownBounds = bounds.get(nodeIndex);

        if (ownBounds && props.castShadow && Number.isFinite(ownBounds.minX)) {
            // A taper above 1 goes out of the flat box.
            const extent = taperExtents.get(nodeIndex);
            shadowCasters.push({
                nodeIndex,
                minX: Math.min(ownBounds.minX, extent?.minX ?? Infinity),
                minY: Math.min(ownBounds.minY, extent?.minY ?? Infinity),
                maxX: Math.max(ownBounds.maxX, extent?.maxX ?? -Infinity),
                maxY: Math.max(ownBounds.maxY, extent?.maxY ?? -Infinity),
                minZ: -props.extrude,
                // Front cap at z = 0, shapes pushed forward by the paint order (a fraction of px each).
                maxZ: 1,
            });
        }

        const group = getGroup(nodeIndex);

        if (
            (group === 0 || group === 1) &&
            (props.wireframe.intersections || props.wireframe.silhouette)
        ) {
            intersectionLineWidth = Math.max(
                intersectionLineWidth,
                props.wireframe.width
            );
            hasSilhouettes ||= props.wireframe.silhouette;
        }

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
        shadowCasters,
        materials,
        lines,
        testedLineCount,
        xrayLineCount,
        intersectionLineWidth,
        hasSilhouettes,
        deformSetup,
    };
};

/**
 * Same math of `Move3DItem` move(): target values for a node lerp.
 *
 * @param {object} params
 * @param {Move3DGpuNode} params.node
 * @param {number} params.delta
 * @param {number} params.factor
 * @returns {NodeValues}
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
        bend: getBendAngle(node.props.bend, delta, factor),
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
 * @param {Float32Array} [params.deforms] - Deformations of the frame (`computeDeforms`): the center of a deformed node
 *   is deformed too.
 * @returns {TransparentNodeRange[]}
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

/**
 * Shadow map: fit margin (css px) around the casters, and the step the map size is rounded up to. Fitted every frame,
 * the map would move by fractions of a texel as the scene rotates and the shadow edges would shimmer: the size changes
 * only by whole steps, the center moves by whole texels.
 */
const SHADOW_FIT_MARGIN = 16;
const SHADOW_SIZE_STEP = 64;

/**
 * Result of `computeShadowProjection`, reused (synchronous, read right after the call): a frame allocates nothing.
 */
const SHADOW_PROJECTION = { size: 0, depthRange: 0 };

/**
 * Samples per axis of the box of a deformed caster (`computeShadowProjection`).
 */
const SHADOW_DEFORM_SAMPLES = 9;

/**
 * Sample `index` of `count` evenly spaced values from `min` to `max`. The two ends are `min` and `max` themselves, not
 * an interpolation: with 2 samples the corners of the box, the same floats of a scene without bend.
 *
 * @param {number} min
 * @param {number} max
 * @param {number} index
 * @param {number} count
 * @returns {number}
 */
const getBoxSample = (min, max, index, count) => {
    if (index === 0) return min;
    if (index === count - 1) return max;
    return min + (max - min) * (index / (count - 1));
};

/**
 * Orthographic light projection fitted on the casters of the current frame (world space, css px).
 *
 * Light space: `right` / `up` span the map, `forward` is the light direction (toward the light). Depth 0 = closest to
 * the light.
 *
 * @param {object} params
 * @param {ShadowCaster[]} params.casters
 * @param {Float32Array} params.models - Current world matrices (16 floats per node).
 * @param {number} params.scale - Svg units -> px.
 * @param {[number, number, number]} params.lightDirection - Toward the light, not normalized.
 * @param {number} params.mapSize - Texels.
 * @param {number} params.fitDepth - Css px: casters are fitted only up to this depth from their front face (Infinity
 *   = whole solid). What is beyond falls outside the map: it casts no shadow.
 * @param {Float32Array} params.out - Light view projection.
 * @param {Float32Array} [params.deforms] - Deformations of the frame (`computeDeforms`): a deformed caster is fitted
 *   on a grid of deformed points of its box instead of its 8 corners.
 * @returns {{ size: number; depthRange: number } | null} Map side and depth range in css px (shared object, valid
 *   until the next call), null without casters.
 */
export const computeShadowProjection = ({
    casters,
    models,
    scale,
    lightDirection,
    mapSize,
    fitDepth,
    out,
    deforms,
}) => {
    if (casters.length === 0) return null;

    const [lx, ly, lz] = lightDirection;
    const lightLength = Math.hypot(lx, ly, lz) || 1;
    const fx = lx / lightLength;
    const fy = ly / lightLength;
    const fz = lz / lightLength;

    // right = normalize(reference x forward), reference = y axis (x axis when the light is almost vertical).
    const isVertical = Math.abs(fy) > 0.99;
    const refX = isVertical ? 1 : 0;
    const refY = isVertical ? 0 : 1;
    let rx = refY * fz;
    let ry = -refX * fz;
    let rz = refX * fy - refY * fx;
    const rightLength = Math.hypot(rx, ry, rz) || 1;
    rx /= rightLength;
    ry /= rightLength;
    rz /= rightLength;

    // up = forward x right
    const ux = fy * rz - fz * ry;
    const uy = fz * rx - fx * rz;
    const uz = fx * ry - fy * rx;

    let minA = Infinity;
    let maxA = -Infinity;
    let minB = Infinity;
    let maxB = -Infinity;
    let minD = Infinity;
    let maxD = -Infinity;

    for (const caster of casters) {
        const offset = caster.nodeIndex * 16;
        const node = caster.nodeIndex;
        const isCasterDeformed =
            deforms !== undefined && isDeformed(deforms, node);
        const minZ = Math.max(caster.minZ, -fitDepth);

        /**
         * Samples of the box: the 8 corners, a grid in xy when bent (the extremes of an arc can fall inside the box).
         */
        const samplesXY = isCasterDeformed ? SHADOW_DEFORM_SAMPLES : 2;

        for (let sample = 0; sample < samplesXY * samplesXY * 2; sample++) {
            const indexX = sample % samplesXY;
            const indexY = Math.floor(sample / samplesXY) % samplesXY;
            let x =
                getBoxSample(caster.minX, caster.maxX, indexX, samplesXY) *
                scale;
            let y =
                getBoxSample(caster.minY, caster.maxY, indexY, samplesXY) *
                scale;
            let z = sample < samplesXY * samplesXY ? minZ : caster.maxZ;

            if (isCasterDeformed) {
                deformInto(deforms, node, x, y, z, 0, 0, 1, DEFORMED);
                x = DEFORMED[0];
                y = DEFORMED[1];
                z = DEFORMED[2];
            }

            const wx =
                models[offset] * x +
                models[offset + 4] * y +
                models[offset + 8] * z +
                models[offset + 12];
            const wy =
                models[offset + 1] * x +
                models[offset + 5] * y +
                models[offset + 9] * z +
                models[offset + 13];
            const wz =
                models[offset + 2] * x +
                models[offset + 6] * y +
                models[offset + 10] * z +
                models[offset + 14];

            const a = rx * wx + ry * wy + rz * wz;
            const b = ux * wx + uy * wy + uz * wz;
            const d = fx * wx + fy * wy + fz * wz;

            minA = Math.min(minA, a);
            maxA = Math.max(maxA, a);
            minB = Math.min(minB, b);
            maxB = Math.max(maxB, b);
            minD = Math.min(minD, d);
            maxD = Math.max(maxD, d);
        }
    }

    if (!Number.isFinite(minA)) return null;

    const size =
        Math.ceil(
            (Math.max(maxA - minA, maxB - minB) + SHADOW_FIT_MARGIN * 2) /
                SHADOW_SIZE_STEP
        ) * SHADOW_SIZE_STEP;
    const texel = size / mapSize;
    const centerA = Math.round((minA + maxA) / 2 / texel) * texel;
    const centerB = Math.round((minB + maxB) / 2 / texel) * texel;
    const near = maxD + SHADOW_FIT_MARGIN;
    const depthRange = near - minD + SHADOW_FIT_MARGIN;

    const sx = 2 / size;
    const sz = 1 / depthRange;

    // clip.x = (a - centerA) * sx, clip.y = (b - centerB) * sx, clip.z = (near - d) * sz.
    out[0] = rx * sx;
    out[4] = ry * sx;
    out[8] = rz * sx;
    out[12] = -centerA * sx;
    out[1] = ux * sx;
    out[5] = uy * sx;
    out[9] = uz * sx;
    out[13] = -centerB * sx;
    out[2] = -fx * sz;
    out[6] = -fy * sz;
    out[10] = -fz * sz;
    out[14] = near * sz;
    out[3] = 0;
    out[7] = 0;
    out[11] = 0;
    out[15] = 1;

    SHADOW_PROJECTION.size = size;
    SHADOW_PROJECTION.depthRange = depthRange;

    return SHADOW_PROJECTION;
};
