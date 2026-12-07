import { getRestBendAngle, resolveBend } from '../gpu/deform/index';
import { resolveTaper } from '../gpu/deform/taper';
import {
    resolveBevel,
    resolveMaterial,
    resolvePrepare,
    resolveWireframe,
} from '../gpu/materials';
import { DEFAULT_DETAIL } from '../gpu/svg-to-shapes';

/**
 * Props of a node resolved by the library (defaults applied): what the mesh and the frame read.
 *
 * @typedef {object} SceneNodeProps
 * @property {string} layer - Svg layer id, '' for pure group nodes.
 * @property {number} extrude - Px.
 * @property {import('../gpu/materials').ResolvedMaterial} material
 * @property {import('../gpu/materials').ResolvedWireframe} wireframe
 * @property {import('../gpu/materials').ResolvedBevel} bevel
 * @property {import('../gpu/materials').ResolvedPrepare} prepare
 * @property {import('../gpu/deform/taper').ResolvedTaper} taper
 * @property {number} detail
 * @property {boolean} castShadow
 * @property {boolean} receiveShadow
 * @property {import('../gpu/deform/index').ResolvedBend} bend
 * @property {number} initialDepth - Px.
 * @property {import('../type').Svg3DAnchorPoint} anchorPoint
 * @property {number} offsetX - Px.
 * @property {number} offsetY - Px.
 */

/**
 * Node of the flattened schema. `P`: props of the schema as the component writes them (`Svg3DNodeProps` and its own).
 *
 * @template {import('../type').Svg3DNodeProps} [P=import('../type').Svg3DNodeProps]
 * @typedef {object} SceneNode
 * @property {number} index
 * @property {number} parent - -1 for root nodes.
 * @property {SceneNodeProps} props
 * @property {P} schema - Props of the schema node, untouched: the component reads its own here (e.g. how the node
 *   moves).
 * @property {NodeValues} values - Current animated values, written by the component that moves the scene.
 * @property {{ x: number; y: number }} pivot - Centered svg units.
 */

/**
 * Values of a node that the component animates (orbit, parallax, ...), read every frame by `computeModels` and
 * `computeDeforms`.
 *
 * @typedef {object} NodeValues
 * @property {number} depth - Px, added to `initialDepth`.
 * @property {number} rotateX - Degrees, around the pivot (`anchorPoint`).
 * @property {number} rotateY - Degrees, around the pivot (`anchorPoint`).
 * @property {number} bend - Degrees, 0 = no bend (of the subtree when the node owns a bend).
 */

/**
 * Curve resolution of a node: segments along the viewBox width, rounded, limits 60..2400, `DEFAULT_DETAIL` when not a
 * number.
 *
 * @param {number} value
 * @returns {number}
 */
const resolveDetail = (value) =>
    Number.isFinite(value)
        ? Math.min(2400, Math.max(60, Math.round(value)))
        : DEFAULT_DETAIL;

/**
 * Values of a node at rest: no depth, no rotation, the bend at its `angle`.
 *
 * @param {import('../gpu/deform/index').ResolvedBend} bend
 * @returns {NodeValues}
 */
export const getRestValues = (bend) => ({
    depth: 0,
    rotateX: 0,
    rotateY: 0,
    bend: getRestBendAngle(bend),
});

/**
 * Flatten the schema tree, parents always precede their children.
 *
 * @template {import('../type').Svg3DNodeProps} P
 * @param {object} params
 * @param {import('../type').Svg3DChildren<P>[]} params.shape
 * @param {number} params.extrude - Default thickness.
 * @param {import('../type').Svg3DMaterial} params.material - Default material.
 * @param {import('../type').Svg3DWireframe} params.wireframe - Default wireframe.
 * @param {import('../type').Svg3DBevel} [params.bevel] - Default bevel.
 * @param {import('../type').Svg3DLayerPrepare} [params.prepare] - Default preparation of the outline.
 * @param {import('../type').Svg3DTaper} [params.taper] - Default taper.
 * @param {number} [params.detail] - Default curve resolution (segments along the viewBox width).
 * @param {import('../type').Svg3DTheme} [params.theme] - Theme passed to the color functions.
 * @returns {SceneNode<P>[]}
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
     * @type {import('../type').Svg3DColorContext}
     */
    const colorContext = { theme };

    /**
    @type {SceneNode<P>[]}
    */
    const nodes = [];

    /**
     * @param {import('../type').Svg3DChildren<P>[]} items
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
                    initialDepth: props.initialDepth ?? 0,
                    anchorPoint: props.anchorPoint ?? 'center',
                    offsetX: Number(props.offsetX ?? 0) || 0,
                    offsetY: Number(props.offsetY ?? 0) || 0,
                    bend: resolvedBend,
                },
                schema: props,
                values: getRestValues(resolvedBend),
                pivot: { x: 0, y: 0 },
            });

            visit(children ?? [], index);
        }
    };

    visit(shape, -1);

    return nodes;
};
