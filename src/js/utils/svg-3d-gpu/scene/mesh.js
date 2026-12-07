import { buildMesh, createEmptyBounds } from '../gpu/extrude';
import {
    getBoxPoint,
    getDeformSetup,
    getStaticMaxBendAngle,
} from '../gpu/deform/index';
import { sliceMesh } from '../gpu/deform/mesh';
import { taperMesh } from '../gpu/deform/taper';
import { buildMaterialBuffer } from '../gpu/materials';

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
 * Build the scene mesh and compute every node pivot (anchor point on the bounds of the node subtree).
 *
 * @param {object} params
 * @param {import('./nodes').SceneNode[]} params.nodes
 * @param {import('../gpu/svg-to-shapes').ParsedSvg} params.parsedSvg
 * @param {number} params.svgScale - Svg units -> css px: bevel depth and normals are in px, a beveled scene is built
 *   again when the scale changes.
 * @param {number} params.drawingScale - Svg units -> css px with the drawing at `maxWidth`: the bevel radius and the
 *   preparation of the outline are given at this scale (proportional to the drawing).
 * @param {(bend: import('../gpu/deform/index').ResolvedBend) => number} [params.getMaxBendAngle] - Largest absolute
 *   angle (degrees) a bend can reach while the scene moves: sizes the slicing of the bent solids. Default: the bend
 *   does not move (`getStaticMaxBendAngle`, `range` not used). A component that animates `NodeValues.bend` passes its
 *   own.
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
 *     deformSetup: import('../gpu/deform/index').DeformSetup;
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
    getMaxBendAngle = getStaticMaxBendAngle,
}) => {
    const { viewBox } = parsedSvg;

    /**
    @type {import('../gpu/extrude').MeshItem[]}
    */
    const items = [];

    for (const node of nodes) {
        if (!node.props.layer) continue;

        const layer = parsedSvg.getLayer(node.props.layer, node.props.detail);
        if (!layer) {
            console.warn(`svg-3d-gpu: layer "${node.props.layer}" not found`);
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
        getMaxBendAngle,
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
