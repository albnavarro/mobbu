/**
 * Build the interleaved vertex buffer from triangulated shapes.
 *
 * Vertex layout (10 x float32 = 40 bytes): position.xyz, normal.xyz, color.rgb, nodeIndex.
 *
 * - Position.xy is in svg user units centered on the viewBox center (scaled to px in the vertex shader), position.z is
 *   in px.
 * - Front cap lies on z = 0 facing the viewer (+z, css convention), back cap on z = -extrude.
 */

import { getBevelWallRing, getGroupBevel } from './bevel-mesh';
import {
    getCapPoints,
    getProfileLevels,
    getProfileNormal,
} from './bevel-profile';
import { getPreparedGeometry } from './prepare';
import { triangulateRingGroup } from './triangulate';

export const FLOATS_PER_VERTEX = 10;
export const VERTEX_STRIDE = FLOATS_PER_VERTEX * 4;

/**
 * Wireframe segment (one instance, expanded to a quad in the vertex shader): start.xyz, end.xyz, nodeIndex.
 */
export const FLOATS_PER_LINE = 7;
export const LINE_STRIDE = FLOATS_PER_LINE * 4;

/**
 * Svg paints elements in document order, a depth buffer does not: overlapping shapes on the same plane (same layer,
 * or sibling nodes with the same depth) would z-fight. Every shape is pushed toward the viewer by its paint order,
 * small enough to be invisible, big enough for the depth buffer precision (see `cssPerspective` near plane).
 */
const PAINT_ORDER_STEP = 0.02;

/**
 * Px: below this the wall between two bevels has no height (not drawn).
 */
const WALL_EPSILON = 1e-4;

/**
 * @typedef {object} MeshItem
 * @property {number} nodeIndex
 * @property {number} extrude - Px.
 * @property {import('./svg-to-shapes').SvgShape[]} shapes
 * @property {number} segmentLength - Curve flattening resolution of the layer (svg units), sizes the wireframe corner
 *   detection, the float noise threshold and the arcs of the preparation.
 * @property {import('./materials').ResolvedWireframe} wireframe
 * @property {import('./materials').ResolvedBevel} bevel
 * @property {import('./materials').ResolvedPrepare} prepare
 * @property {boolean} hasSolid - False: no vertices (bounds and wireframe lines only).
 */

/**
 * @typedef {object} Bounds
 * @property {number} minX
 * @property {number} minY
 * @property {number} maxX
 * @property {number} maxY
 */

/**
 * Vertices and lines of one shape, in mesh order: what the taper and the slicing of the bend work on
 * (`./deform/taper.js`, `./deform/mesh.js`).
 *
 * @typedef {object} ShapeRange
 * @property {number} nodeIndex
 * @property {number} first - First vertex.
 * @property {number} count - Vertices.
 * @property {boolean} isXray - Lines in the `xray` part of the line buffer.
 * @property {number} lineFirst - First segment, within its part (depth tested or `xray`).
 * @property {number} lineCount
 * @property {number} zOffset - Px: paint order offset of the shape (z of its front cap).
 * @property {number} depth - Px: extrude of the node (back cap at `zOffset - depth`).
 * @property {number} centerX - Center of the box of the outline (centered svg units).
 * @property {number} centerY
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
 * Wireframe corners: a vertical edge is drawn where the outline turns (either way: convex or concave) at least
 * `wireframe.cornerAngle` within a short stretch (`CORNER_WINDOW_SEGMENTS` flattening segments). Tight curves made of
 * many small steps count as corners, broad curves do not.
 */
const CORNER_WINDOW_SEGMENTS = 4;

/**
 * Edges shorter than this fraction of the flattening resolution are float noise (see `getWallRing`).
 */
const MIN_EDGE_FRACTION = 1e-3;

/**
 * One flag per vertex: true where a wireframe vertical edge goes.
 *
 * - Every vertex turning at least `cornerAngle` by itself is a corner (crisp corners).
 * - Every vertex where the turning accumulated within `window / 2` on both sides reaches `cornerAngle` is a candidate;
 *   consecutive candidates form a tight curve, which gets one edge at its sharpest vertex (unless it already has a
 *   crisp corner).
 *
 * @param {number[]} x
 * @param {number[]} y
 * @param {number} window - Svg units.
 * @param {number} cornerAngle - Radians.
 * @returns {boolean[]}
 */
const getCornerFlags = (x, y, window, cornerAngle) => {
    const count = x.length;
    const halfWindow = window / 2;

    /**
     * Length of edge index -> index + 1 and turning angle at every vertex.
     */
    const lengths = x.map((_, index) => {
        const next = (index + 1) % count;
        return Math.hypot(x[next] - x[index], y[next] - y[index]);
    });

    const turns = x.map((_, index) => {
        const previous = (index - 1 + count) % count;
        const next = (index + 1) % count;
        const ax = x[index] - x[previous];
        const ay = y[index] - y[previous];
        const bx = x[next] - x[index];
        const by = y[next] - y[index];
        return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
    });

    const isCandidate = turns.map((turn, index) => {
        let sum = turn;

        // Forward.
        let distance = 0;
        let current = index;
        for (let step = 1; step < count; step++) {
            distance += lengths[current];
            current = (current + 1) % count;
            if (distance > halfWindow) break;
            sum += turns[current];
        }

        // Backward.
        distance = 0;
        current = index;
        for (let step = 1; step < count; step++) {
            current = (current - 1 + count) % count;
            distance += lengths[current];
            if (distance > halfWindow) break;
            sum += turns[current];
        }

        return sum >= cornerAngle;
    });

    const flags = turns.map((turn) => turn >= cornerAngle);

    /**
     * Two consecutive candidates belong to the same tight curve only when the edge between them is short: a long
     * straight edge separates two corners (e.g. a rectangle with small rounded corners has only arc vertices).
     *
     * @param {number} index
     * @returns {boolean}
     */
    const isLinkedToNext = (index) =>
        isCandidate[index] === true &&
        isCandidate[(index + 1) % count] === true &&
        lengths[index] <= halfWindow;

    /**
     * Start right after a break of the chain (a fully linked ring is a single run).
     */
    let start = 0;
    for (let index = 0; index < count; index++) {
        if (!isLinkedToNext(index)) {
            start = (index + 1) % count;
            break;
        }
    }

    let visited = 0;
    while (visited < count) {
        const index = (start + visited) % count;
        visited++;
        if (isCandidate[index] === false) continue;

        const run = [index];
        while (
            run.length < count &&
            visited < count &&
            isLinkedToNext(/** @type {number} */ (run.at(-1)))
        ) {
            run.push((start + visited) % count);
            visited++;
        }

        if (run.some((vertex) => flags[vertex])) continue;

        let sharpest = run[0];
        for (const vertex of run) {
            if (turns[vertex] > turns[sharpest]) sharpest = vertex;
        }

        flags[sharpest] = true;
    }

    return flags;
};

/**
 * Centered ring without zero length edges, with per edge start / end normals.
 *
 * Points closer than `minLength` to the previous one are dropped, the closing point too: svg paths often end a hair
 * away from their start (float noise before `z`), that micro edge has a random direction (a wrong normal, a spurious
 * wireframe corner, a broken bevel offset).
 *
 * @param {number[]} points
 * @param {{ x: number; y: number }} center
 * @param {number} minLength - Svg units.
 * @returns {{
 *     x: number[];
 *     y: number[];
 *     edgeNormals: [number, number][];
 *     startNormals: [number, number][];
 *     endNormals: [number, number][];
 * }}
 */
const getWallRing = (points, center, minLength) => {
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
        if (last >= 0 && Math.hypot(px - x[last], py - y[last]) <= minLength)
            continue;
        x.push(px);
        y.push(py);
    }

    while (
        x.length > 1 &&
        Math.hypot(
            x[0] - /** @type {number} */ (x.at(-1)),
            y[0] - /** @type {number} */ (y.at(-1))
        ) <= minLength
    ) {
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
        edgeNormals,
        startNormals: edgeNormals.map(
            (normal, index) => vertexNormals[index] ?? normal
        ),
        endNormals: edgeNormals.map(
            (normal, index) => vertexNormals[(index + 1) % count] ?? normal
        ),
    };
};

/**
 * A wall ring, optionally split where the bevel cuts a junction (`source`: vertex of `original` of every vertex).
 *
 * @typedef {ReturnType<typeof getWallRing> & { source?: Int32Array; original?: ReturnType<typeof getWallRing> }} WallRing
 */

/**
 * Rings of a shape grouped by outer ring (an outer is followed by its holes): the bevel and the caps of a group are
 * computed together, a hole bounds the inset of its outer.
 *
 * @param {import('./triangulate').TriangulatedShape['rings']} rings
 * @param {{ x: number; y: number }} center
 * @param {number} minEdgeLength
 * @returns {{ rings: WallRing[]; hasOuter: boolean }[]}
 */
const getRingGroups = (rings, center, minEdgeLength) => {
    /**
    @type {{ rings: WallRing[]; hasOuter: boolean }[]}
    */
    const groups = [];

    for (const { points, isHole } of rings) {
        const ring = getWallRing(points, center, minEdgeLength);
        if (!isHole || groups.length === 0)
            groups.push({ rings: [], hasOuter: !isHole && ring.x.length >= 3 });

        if (ring.x.length >= 3) groups.at(-1)?.rings.push(ring);
    }

    return groups;
};

const ORIGIN = { x: 0, y: 0 };

/**
 * @param {object} params
 * @param {MeshItem[]} params.items
 * @param {{ x: number; y: number }} params.center - Svg user space point mapped to the origin.
 * @param {number} params.svgScale - Svg units -> css px on screen.
 * @param {number} params.drawingScale - Svg units -> css px with the drawing at `maxWidth`: the scale of the sizes that
 *   are proportional to the drawing (`bevel.radius`, `prepare.open` / `prepare.close`), given at the max width.
 * @returns {{
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     bounds: Map<number, Bounds>;
 *     ranges: Map<number, { first: number; count: number }>;
 *     lines: Float32Array;
 *     testedLineCount: number;
 *     xrayLineCount: number;
 *     shapes: ShapeRange[];
 * }}
 *   Ranges: contiguous vertices of every node (items are emitted in order). Lines: depth tested segments first
 *   (`overlay` / `hidden`), then `xray` segments. Shapes: vertices and lines of every shape, for the taper and the
 *   slicing of the bend (`./deform/taper.js`, `./deform/mesh.js`).
 */
export const buildMesh = ({ items, center, svgScale, drawingScale }) => {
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
    @type {number[]}
    */
    const testedLines = [];

    /**
    @type {number[]}
    */
    const xrayLines = [];

    /**
    @type {Map<number, { first: number; count: number }>}
    */
    const ranges = new Map();

    /**
    @type {ShapeRange[]}
    */
    const shapeRanges = [];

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

    /**
     * Same paint order offset of the solid: lines lie exactly on its surfaces.
     *
     * @param {number[]} target
     * @param {number} ax
     * @param {number} ay
     * @param {number} az
     * @param {number} bx
     * @param {number} by
     * @param {number} bz
     * @param {number} nodeIndex
     */
    const pushLine = (target, ax, ay, az, bx, by, bz, nodeIndex) => {
        const offset = paintOrder * PAINT_ORDER_STEP;
        target.push(ax, ay, az + offset, bx, by, bz + offset, nodeIndex);
    };

    /**
     * Flat cap: front (z = 0, facing the viewer) or back.
     *
     * @param {object} params
     * @param {number[]} params.positions
     * @param {number[]} params.indices
     * @param {{ x: number; y: number }} params.origin - Subtracted from the positions.
     * @param {number} params.z
     * @param {1 | -1} params.side - 1 front, -1 back.
     * @param {[number, number, number]} params.color
     * @param {number} params.nodeIndex
     */
    const pushCap = ({
        positions,
        indices,
        origin,
        z,
        side,
        color,
        nodeIndex,
    }) => {
        for (const index of indices) {
            pushVertex(
                positions[index * 2] - origin.x,
                positions[index * 2 + 1] - origin.y,
                z,
                0,
                0,
                side,
                color,
                nodeIndex
            );
        }
    };

    /**
     * Band between two levels of a ring: a bevel face or the wall. Normals: smoothed along the outline
     * (`startNormals` / `endNormals`: curves look round under specular light, corners sharper than `SMOOTH_ANGLE` keep
     * their crisp edge), tilted across it by the profile of the bevel (walls: horizontal).
     *
     * @param {object} params
     * @param {WallRing} params.ring
     * @param {import('./bevel-profile').RingLevel} params.from
     * @param {import('./bevel-profile').RingLevel} params.to
     * @param {number} params.side - 1 front, -1 back.
     * @param {boolean} params.isFlat
     * @param {boolean} params.isWall
     * @param {number} params.bevelDepth - Px.
     * @param {[number, number, number]} params.color
     * @param {number} params.nodeIndex
     */
    const pushBand = ({
        ring,
        from,
        to,
        side,
        isFlat,
        isWall,
        bevelDepth,
        color,
        nodeIndex,
    }) => {
        const count = ring.x.length;

        /**
         * Vertex of the band: `vertex` of the ring on `level`, with the normal of the edge that starts (`isEnd` false)
         * or ends there.
         *
         * @param {number} vertex
         * @param {import('./bevel-profile').RingLevel} level
         * @param {boolean} isEnd
         * @param {[number, number]} outlineNormal
         * @returns {number[]} Position, normal.
         */
        const getVertex = (vertex, level, isEnd, [nx, ny]) => {
            const position = [level.x[vertex], level.y[vertex], level.z];
            if (isWall) return [...position, nx, ny, 0];

            const [horizontal, vertical] = getProfileNormal({
                fromTheta: from.theta,
                toTheta: to.theta,
                theta: level.theta,
                isFlat,
                width: isEnd
                    ? (from.widthIn[vertex] + to.widthIn[vertex]) / 2
                    : (from.widthOut[vertex] + to.widthOut[vertex]) / 2,
                height: bevelDepth,
            });

            return [
                ...position,
                nx * horizontal,
                ny * horizontal,
                side * vertical,
            ];
        };

        for (let index = 0; index < count; index++) {
            const next = (index + 1) % count;
            const startNormal = ring.startNormals[index];
            const endNormal = ring.endNormals[index];

            // a / b: start / end of the edge on `from`, c / d: on `to`.
            const a = getVertex(index, from, false, startNormal);
            const b = getVertex(next, from, true, endNormal);
            const c = getVertex(next, to, true, endNormal);
            const d = getVertex(index, to, false, startNormal);

            for (const [x, y, z, nx, ny, nz] of [a, b, c, a, c, d])
                pushVertex(x, y, z, nx, ny, nz, color, nodeIndex);
        }
    };

    for (const {
        nodeIndex,
        extrude,
        shapes,
        wireframe,
        bevel,
        prepare,
        hasSolid,
        segmentLength,
    } of items) {
        const cornerWindow = segmentLength * CORNER_WINDOW_SEGMENTS;
        const minEdgeLength = segmentLength * MIN_EDGE_FRACTION;
        const nodeBounds = bounds.get(nodeIndex) ?? createEmptyBounds();
        bounds.set(nodeIndex, nodeBounds);

        const depth = Math.max(0, extrude);
        const first = data.length / FLOATS_PER_VERTEX;

        /**
         * Wireframe: outline at the front, at the back and at every cut (rings), vertical edges on sharp corners only
         * (smooth curves would turn into a dense comb). `edges: 'front'` and flat nodes keep only the front outline.
         * With a bevel: the outline of the (smaller) caps, one copy on every edge between two bevel faces, the cuts
         * only along the wall, vertical edges that follow the profile.
         */
        const lineTarget = wireframe.mode === 'xray' ? xrayLines : testedLines;
        const hasDepthEdges = wireframe.edges !== 'front' && depth > 0;
        const hasLines = wireframe.mode !== 'none';
        const cornerAngle = (wireframe.cornerAngle * Math.PI) / 180;

        /**
         * Bevel proportional to the drawing: `radius` is its size (px) with the drawing at the max width, a fixed size
         * in svg units (width on the face), the same outline at every screen size. Depth: the radius on screen, never
         * deeper than the solid (half of it when both sides are beveled), the same on the whole layer: a larger radius
         * keeps growing on the face and gets flatter, a thin part of the shape gets a narrower, steeper bevel.
         */
        const hasFrontBevel = bevel.side !== 'back';
        const hasBackBevel = bevel.side !== 'front';
        const bevelRadius =
            bevel.segments > 0 && drawingScale > 0 && svgScale > 0 && depth > 0
                ? bevel.radius / drawingScale
                : 0;
        const bevelDepth = Math.min(
            bevelRadius * svgScale,
            hasFrontBevel && hasBackBevel ? depth / 2 : depth
        );
        const isFlat = bevel.shading === 'flat';

        /**
         * Outline of a level and of the cuts.
         *
         * @param {WallRing} ring
         * @param {{ x: number[]; y: number[]; z: number }[]} levels
         */
        const pushOutlines = (ring, levels) => {
            const count = ring.x.length;

            for (const { x, y, z } of levels) {
                for (let index = 0; index < count; index++) {
                    const next = (index + 1) % count;
                    // Edges consumed by the bevel (and cuts on the wall) have no length: no line.
                    if (x[index] === x[next] && y[index] === y[next]) continue;
                    pushLine(
                        lineTarget,
                        x[index],
                        y[index],
                        z,
                        x[next],
                        y[next],
                        z,
                        nodeIndex
                    );
                }
            }
        };

        /**
         * Vertical edges on the corners of the ring: from the front cap to the back cap through every level.
         *
         * @param {WallRing} ring
         * @param {import('./bevel-profile').RingLevel[]} path
         */
        const pushCornerEdges = (ring, path) => {
            // A split ring: the corners of the original outline, on both copies of a cut vertex.
            const { source, original = ring } = ring;
            const originalCorners = getCornerFlags(
                original.x,
                original.y,
                cornerWindow,
                cornerAngle
            );
            const corners = source
                ? Array.from(source, (vertex) => originalCorners[vertex])
                : originalCorners;

            for (const [index, isCorner] of corners.entries()) {
                if (isCorner !== true) continue;

                for (let step = 1; step < path.length; step++) {
                    const a = path[step - 1];
                    const b = path[step];
                    pushLine(
                        lineTarget,
                        a.x[index],
                        a.y[index],
                        a.z,
                        b.x[index],
                        b.y[index],
                        b.z,
                        nodeIndex
                    );
                }
            }
        };

        /**
         * Preparation of the outline (px with the drawing at `maxWidth`, like the bevel radius): svg units, the same
         * shape at every screen size.
         */
        const prepareScale = drawingScale > 0 ? 1 / drawingScale : 0;
        const open = prepare.open * prepareScale;
        const close = prepare.close * prepareScale;

        for (const shape of shapes) {
            paintOrder++;
            const { color } = shape;
            const geometry = getPreparedGeometry({
                geometry: shape.geometry,
                open,
                close,
                arcLength: segmentLength,
                minLength: minEdgeLength,
            });
            const { positions, indices, rings } = geometry;

            // Removed by the opening.
            if (indices.length === 0) continue;

            /**
             * Bounds (centered svg units): of the node, and of the shape (its center, for the taper).
             */
            const shapeBounds = createEmptyBounds();
            for (let index = 0; index < positions.length; index += 2) {
                const x = positions[index] - center.x;
                const y = positions[index + 1] - center.y;
                shapeBounds.minX = Math.min(shapeBounds.minX, x);
                shapeBounds.minY = Math.min(shapeBounds.minY, y);
                shapeBounds.maxX = Math.max(shapeBounds.maxX, x);
                shapeBounds.maxY = Math.max(shapeBounds.maxY, y);
            }
            nodeBounds.minX = Math.min(nodeBounds.minX, shapeBounds.minX);
            nodeBounds.minY = Math.min(nodeBounds.minY, shapeBounds.minY);
            nodeBounds.maxX = Math.max(nodeBounds.maxX, shapeBounds.maxX);
            nodeBounds.maxY = Math.max(nodeBounds.maxY, shapeBounds.maxY);

            if (!hasSolid && !hasLines) continue;
            const hasWalls = hasSolid && depth > 0;
            const shapeFirst = data.length / FLOATS_PER_VERTEX;
            const lineFirst = lineTarget.length / FLOATS_PER_LINE;

            /**
             * Levels of every ring: front profile (cap -> wall) and back profile (wall -> cap).
             */
            const groups = getRingGroups(rings, center, minEdgeLength).map(
                (group, groupIndex) => {
                    const groupBevel =
                        bevelRadius > 0 && group.hasOuter
                            ? getGroupBevel({
                                  geometry,
                                  groupIndex,
                                  rings: group.rings,
                                  radius: bevelRadius,
                                  cornerTolerance: bevel.cornerTolerance,
                                  corrections: bevel.corrections,
                                  close,
                              })
                            : null;

                    return {
                        ...group,
                        hasBevel: groupBevel !== null,
                        profiles: group.rings.map((wallRing, ringIndex) => {
                            const inset = groupBevel?.insets[ringIndex] ?? null;
                            const ring = groupBevel
                                ? getBevelWallRing(
                                      wallRing,
                                      groupBevel.rings[ringIndex]
                                  )
                                : wallRing;
                            const profile = {
                                ring,
                                segments: bevel.segments,
                                depth,
                                svgScale,
                                bevelDepth,
                            };

                            return {
                                ring,
                                front: getProfileLevels({
                                    ...profile,
                                    inset: hasFrontBevel ? inset : null,
                                    side: 1,
                                }),
                                back: getProfileLevels({
                                    ...profile,
                                    inset: hasBackBevel ? inset : null,
                                    side: -1,
                                }),
                            };
                        }),
                    };
                }
            );

            const hasBevel = groups.some((group) => group.hasBevel);

            /**
             * Caps: the svg triangulation, or the outlines of the beveled caps triangulated again.
             */
            if (hasSolid && !hasBevel) {
                const cap = { positions, indices, origin: center };
                pushCap({ ...cap, z: 0, side: 1, color, nodeIndex });
                if (depth > 0)
                    pushCap({ ...cap, z: -depth, side: -1, color, nodeIndex });
            }

            if (hasSolid && hasBevel) {
                for (const group of groups) {
                    if (!group.hasOuter) continue;

                    const front = triangulateRingGroup(
                        group.profiles.map(({ front }) =>
                            getCapPoints(front[0])
                        )
                    );

                    // Same outline on both caps unless only one side is beveled.
                    const isSameCap =
                        !group.hasBevel || hasFrontBevel === hasBackBevel;
                    const back = isSameCap
                        ? front
                        : triangulateRingGroup(
                              group.profiles.map(({ back }) =>
                                  getCapPoints(
                                      /** @type {import('./bevel-profile').RingLevel} */ (
                                          back.at(-1)
                                      )
                                  )
                              )
                          );

                    pushCap({
                        ...front,
                        origin: ORIGIN,
                        z: 0,
                        side: 1,
                        color,
                        nodeIndex,
                    });

                    if (depth === 0) continue;

                    pushCap({
                        ...back,
                        origin: ORIGIN,
                        z: -depth,
                        side: -1,
                        color,
                        nodeIndex,
                    });
                }
            }

            for (const { profiles } of groups) {
                for (const { ring, front, back } of profiles) {
                    /**
                     * Wall between the two profiles: none when the bevels take the whole depth, the two levels would
                     * overlap.
                     */
                    const top =
                        /** @type {import('./bevel-profile').RingLevel} */ (
                            front.at(-1)
                        );
                    const bottom = back[0];
                    const hasWallHeight = top.z - bottom.z > WALL_EPSILON;
                    const backLevels = hasWallHeight ? back : back.slice(1);

                    if (hasLines && !hasDepthEdges)
                        pushOutlines(ring, [front[0]]);

                    if (hasLines && hasDepthEdges) {
                        // Cuts: along the wall only.
                        const cuts = hasWallHeight
                            ? Array.from(
                                  { length: wireframe.rings },
                                  (_, cut) => ({
                                      x: ring.x,
                                      y: ring.y,
                                      z:
                                          top.z +
                                          (bottom.z - top.z) *
                                              ((cut + 1) /
                                                  (wireframe.rings + 1)),
                                  })
                              )
                            : [];

                        pushOutlines(ring, [...front, ...cuts, ...backLevels]);
                        pushCornerEdges(ring, [...front, ...backLevels]);
                    }

                    if (!hasWalls) continue;

                    /**
                     * Bevel faces, then the wall. Rings are oriented (outer positive area, holes negative), so
                     * (dy, -dx) is always the outward normal of the solid.
                     */
                    const band = { ring, isFlat, bevelDepth, color, nodeIndex };
                    const sides = [
                        { levels: front, side: 1 },
                        { levels: back, side: -1 },
                    ];

                    for (const { levels, side } of sides) {
                        for (let step = 1; step < levels.length; step++) {
                            pushBand({
                                ...band,
                                from: levels[step - 1],
                                to: levels[step],
                                side,
                                isWall: false,
                            });
                        }
                    }

                    if (!hasWallHeight) continue;

                    pushBand({
                        ...band,
                        from: top,
                        to: bottom,
                        side: 1,
                        isWall: true,
                    });
                }
            }

            shapeRanges.push({
                nodeIndex,
                first: shapeFirst,
                count: data.length / FLOATS_PER_VERTEX - shapeFirst,
                isXray: lineTarget === xrayLines,
                lineFirst,
                lineCount: lineTarget.length / FLOATS_PER_LINE - lineFirst,
                zOffset: paintOrder * PAINT_ORDER_STEP,
                depth,
                centerX: (shapeBounds.minX + shapeBounds.maxX) / 2,
                centerY: (shapeBounds.minY + shapeBounds.maxY) / 2,
            });
        }

        ranges.set(nodeIndex, {
            first,
            count: data.length / FLOATS_PER_VERTEX - first,
        });
    }

    const lines = new Float32Array(testedLines.length + xrayLines.length);
    lines.set(testedLines, 0);
    lines.set(xrayLines, testedLines.length);

    return {
        vertices: new Float32Array(data),
        vertexCount: data.length / FLOATS_PER_VERTEX,
        bounds,
        ranges,
        lines,
        testedLineCount: testedLines.length / FLOATS_PER_LINE,
        xrayLineCount: xrayLines.length / FLOATS_PER_LINE,
        shapes: shapeRanges,
    };
};
