import { FLOATS_PER_LINE, FLOATS_PER_VERTEX } from '../extrude';
import { appendFloats, createFloatBuffer, reserveFloats } from './float-buffer';
import { getUniformPlanes } from './planes';
import { sliceSegments, sliceTriangles } from './slice';

/**
 * Slicing of the mesh of the bent nodes (`DEFORM.md` §3), after `buildMesh`: bevel, preparation and triangulation are
 * untouched, the planes cut their result. Shape by shape, in the order of the mesh: the ranges of the nodes and the
 * split of the lines (depth tested, then `xray`) stay as `buildMesh` made them.
 *
 * Planes across `direction`, in svg units from the origin line of the owner: every node of the owner gets the same
 * plane values. Triangles and wireframe segments are cut by the same planes (the segments get the cut points of the
 * triangle edges they lie on). A spherical bend cuts with two families (x, then y): the second pass cuts the output of
 * the first, still without cracks (a shared edge is split into the very same pieces on both sides).
 *
 * The taper (`./taper.js`, `docs/TAPER.md`) uses the same pass with planes `z = constant` given per shape
 * (`getShapeSlicing`), before the bend: the shapes ranges of the output feed the slicing of the bend.
 *
 * Buffers (`./float-buffer.js`): the output is written straight into float32 buffers, the shapes of the nodes without
 * bend are copied in one block. The result of a family that is not the last one stays in float64: the next family cuts
 * the exact values, rounded only at the end.
 */

/**
 * @typedef {import('../extrude').ShapeRange} ShapeRange
 */

/**
 * Evenly spaced planes across a direction of the xy plane (bend): the values cover the range of the shape.
 *
 * @typedef {object} UniformSliceFamily
 * @property {[number, number]} direction - Unit vector.
 * @property {number} origin - Svg units: position of the origin line along `direction`.
 * @property {number} spacing - Svg units between two planes.
 */

/**
 * Planes given as they are (taper: planes `z = constant` of one shape, `./taper.js`).
 *
 * @typedef {import('./slice').SlicePlanes} ExplicitSliceFamily
 */

/**
 * @typedef {UniformSliceFamily | ExplicitSliceFamily} SliceFamily
 */

/**
 * Families of planes of a node (or of a shape), applied in order: one for a cylinder, two for a sphere.
 *
 * @typedef {SliceFamily[]} NodeSlicing
 */

/**
 * Vertices and segments of one shape.
 *
 * @typedef {object} ShapeData
 * @property {ArrayLike<number>} vertices
 * @property {number} first - First vertex.
 * @property {number} count
 * @property {ArrayLike<number>} lines
 * @property {number} lineFirst - First segment.
 * @property {number} lineCount
 */

/**
 * Lowest and highest value along `direction` of the points of some items.
 *
 * @param {ArrayLike<number>} data
 * @param {number} stride
 * @param {number} first
 * @param {number} count
 * @param {[number, number]} direction
 * @param {{ min: number; max: number }} range
 * @param {number} [pointsPerItem]
 */
const extendRange = (
    data,
    stride,
    first,
    count,
    [dx, dy],
    range,
    pointsPerItem = 1
) => {
    for (let item = first; item < first + count; item++) {
        for (let point = 0; point < pointsPerItem; point++) {
            const offset = item * stride + point * 3;
            const value = data[offset] * dx + data[offset + 1] * dy;
            range.min = Math.min(range.min, value);
            range.max = Math.max(range.max, value);
        }
    }
};

/**
 * Planes of a uniform family covering the range of the shape along the direction (vertices and segments).
 *
 * @param {ShapeData} shape
 * @param {UniformSliceFamily} family
 * @returns {import('./slice').SlicePlanes}
 */
const getFamilyPlanes = (shape, { direction, origin, spacing }) => {
    const range = { min: Infinity, max: -Infinity };
    extendRange(
        shape.vertices,
        FLOATS_PER_VERTEX,
        shape.first,
        shape.count,
        direction,
        range
    );
    extendRange(
        shape.lines,
        FLOATS_PER_LINE,
        shape.lineFirst,
        shape.lineCount,
        direction,
        range,
        2
    );

    return {
        axis: [direction[0], direction[1], 0],
        values: getUniformPlanes({ origin, spacing, ...range }),
    };
};

/**
 * One shape cut by one family of planes, appended to `outVertices` and `outLines`.
 *
 * @param {ShapeData} shape
 * @param {SliceFamily} family
 * @param {import('./float-buffer').FloatBuffer} outVertices
 * @param {import('./float-buffer').FloatBuffer} outLines
 */
const sliceShape = (shape, family, outVertices, outLines) => {
    const planes = 'axis' in family ? family : getFamilyPlanes(shape, family);

    sliceTriangles({
        data: shape.vertices,
        first: shape.first,
        count: shape.count,
        planes,
        out: outVertices,
    });
    sliceSegments({
        data: shape.lines,
        first: shape.lineFirst,
        count: shape.lineCount,
        planes,
        out: outLines,
    });
};

/**
 * @param {object} params
 * @param {Float32Array} params.vertices
 * @param {Float32Array} params.lines
 * @param {number} params.testedLineCount
 * @param {ShapeRange[]} params.shapes - In mesh order.
 * @param {Map<number, NodeSlicing>} params.slicing - Bent nodes only.
 * @param {(shape: ShapeRange) => NodeSlicing | undefined} [params.getShapeSlicing] - Families of one shape, replaces
 *   `slicing` (taper: planes of the depth of the shape). Undefined or empty: the shape is copied.
 * @returns {{
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     ranges: Map<number, { first: number; count: number }>;
 *     lines: Float32Array;
 *     testedLineCount: number;
 *     xrayLineCount: number;
 *     shapes: ShapeRange[];
 * }}
 *   `shapes`: the ranges of the input shapes in the output (same order).
 */
export const sliceMesh = ({
    vertices,
    lines,
    testedLineCount,
    shapes,
    slicing,
    getShapeSlicing = (shape) => slicing.get(shape.nodeIndex),
}) => {
    // The cuts add vertices: room for half as many again, doubled when it is not enough.
    const outVertices = createFloatBuffer(
        Float32Array,
        Math.ceil(vertices.length * 1.5)
    );
    const outTested = createFloatBuffer(Float32Array, lines.length);
    const outXray = createFloatBuffer(Float32Array);

    /**
     * Result of a family that is not the last one, read by the next one: two buffers used in turn, shared by every
     * shape.
     */
    const stages = [0, 1].map(() => ({
        vertices: createFloatBuffer(Float64Array),
        lines: createFloatBuffer(Float64Array),
    }));

    /**
    @type {Map<number, { first: number; count: number }>}
    */
    const ranges = new Map();

    /**
    @type {ShapeRange[]}
    */
    const outShapes = [];

    for (const shape of shapes) {
        const nodeSlicing = getShapeSlicing(shape);
        const lineTarget = shape.isXray ? outXray : outTested;
        const lineFirst =
            shape.lineFirst + (shape.isXray ? testedLineCount : 0);
        const vertexStart = outVertices.length / FLOATS_PER_VERTEX;
        const lineStart = lineTarget.length / FLOATS_PER_LINE;

        if (nodeSlicing && nodeSlicing.length > 0) {
            /**
            @type {ShapeData}
            */
            let source = {
                vertices,
                first: shape.first,
                count: shape.count,
                lines,
                lineFirst,
                lineCount: shape.lineCount,
            };

            for (const [index, family] of nodeSlicing.entries()) {
                const isLast = index === nodeSlicing.length - 1;
                const stage = stages[index % 2];
                const nextVertices = isLast ? outVertices : stage.vertices;
                const nextLines = isLast ? lineTarget : stage.lines;

                if (!isLast) {
                    nextVertices.length = 0;
                    nextLines.length = 0;
                    reserveFloats(nextVertices, source.count * 2);
                }

                sliceShape(source, family, nextVertices, nextLines);

                source = {
                    vertices: nextVertices.data,
                    first: 0,
                    count: nextVertices.length / FLOATS_PER_VERTEX,
                    lines: nextLines.data,
                    lineFirst: 0,
                    lineCount: nextLines.length / FLOATS_PER_LINE,
                };
            }
        } else {
            appendFloats(
                outVertices,
                vertices,
                shape.first * FLOATS_PER_VERTEX,
                (shape.first + shape.count) * FLOATS_PER_VERTEX
            );
            appendFloats(
                lineTarget,
                lines,
                lineFirst * FLOATS_PER_LINE,
                (lineFirst + shape.lineCount) * FLOATS_PER_LINE
            );
        }

        const range = ranges.get(shape.nodeIndex) ?? {
            first: vertexStart,
            count: 0,
        };
        range.count += outVertices.length / FLOATS_PER_VERTEX - vertexStart;
        ranges.set(shape.nodeIndex, range);

        outShapes.push({
            ...shape,
            first: vertexStart,
            count: outVertices.length / FLOATS_PER_VERTEX - vertexStart,
            lineFirst: lineStart,
            lineCount: lineTarget.length / FLOATS_PER_LINE - lineStart,
        });
    }

    const outLines = new Float32Array(outTested.length + outXray.length);
    outLines.set(outTested.data.subarray(0, outTested.length), 0);
    outLines.set(outXray.data.subarray(0, outXray.length), outTested.length);

    return {
        // A copy of the exact size: the spare room of the buffer is released.
        vertices: /** @type {Float32Array} */ (
            outVertices.data.slice(0, outVertices.length)
        ),
        vertexCount: outVertices.length / FLOATS_PER_VERTEX,
        ranges,
        lines: outLines,
        testedLineCount: outTested.length / FLOATS_PER_LINE,
        xrayLineCount: outXray.length / FLOATS_PER_LINE,
        shapes: outShapes,
    };
};
