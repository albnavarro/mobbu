/**
 * Polygon triangulation with holes.
 *
 * Ear clipping on a doubly linked list with hole bridging, a from-scratch implementation of the algorithm used by
 * mapbox/earcut (no z-order hashing: svg layers have few hundreds points per path).
 */

/**
 * @typedef {object} EarNode
 * @property {number} i - Vertex index in the flat data array (/2).
 * @property {number} x
 * @property {number} y
 * @property {EarNode} prev
 * @property {EarNode} next
 * @property {boolean} steiner
 */

/**
 * @param {number} i
 * @param {number} x
 * @param {number} y
 * @returns {EarNode}
 */
const createNode = (i, x, y) => {
    /**
    @type {EarNode}
    */
    const node = /** @type {any} */ ({ i, x, y, steiner: false });
    node.prev = node;
    node.next = node;
    return node;
};

/**
 * @param {number} i
 * @param {number} x
 * @param {number} y
 * @param {EarNode | undefined} last
 * @returns {EarNode}
 */
const insertNode = (i, x, y, last) => {
    const node = createNode(i, x, y);

    if (last) {
        node.next = last.next;
        node.prev = last;
        last.next.prev = node;
        last.next = node;
    }

    return node;
};

/**
 * @param {EarNode} node
 */
const removeNode = (node) => {
    node.next.prev = node.prev;
    node.prev.next = node.next;
};

/**
 * Twice the signed area of a triangle (sign tells the turn direction).
 *
 * @param {EarNode} p
 * @param {EarNode} q
 * @param {EarNode} r
 * @returns {number}
 */
const area = (p, q, r) => (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);

/**
 * @param {EarNode} a
 * @param {EarNode} b
 * @returns {boolean}
 */
const isEqual = (a, b) => a.x === b.x && a.y === b.y;

/**
 * @param {number} value
 * @returns {number}
 */
const sign = (value) => {
    if (value > 0) return 1;
    if (value < 0) return -1;
    return 0;
};

/**
 * @param {number} ax
 * @param {number} ay
 * @param {number} bx
 * @param {number} by
 * @param {number} cx
 * @param {number} cy
 * @param {number} px
 * @param {number} py
 * @returns {boolean}
 */
const isPointInTriangle = (ax, ay, bx, by, cx, cy, px, py) => {
    return (
        (cx - px) * (ay - py) >= (ax - px) * (cy - py) &&
        (ax - px) * (by - py) >= (bx - px) * (ay - py) &&
        (bx - px) * (cy - py) >= (cx - px) * (by - py)
    );
};

/**
 * @param {EarNode} p
 * @param {EarNode} q
 * @param {EarNode} r
 * @returns {boolean}
 */
const isOnSegment = (p, q, r) => {
    return (
        q.x <= Math.max(p.x, r.x) &&
        q.x >= Math.min(p.x, r.x) &&
        q.y <= Math.max(p.y, r.y) &&
        q.y >= Math.min(p.y, r.y)
    );
};

/**
 * @param {EarNode} p1
 * @param {EarNode} q1
 * @param {EarNode} p2
 * @param {EarNode} q2
 * @returns {boolean}
 */
const isIntersecting = (p1, q1, p2, q2) => {
    const o1 = sign(area(p1, q1, p2));
    const o2 = sign(area(p1, q1, q2));
    const o3 = sign(area(p2, q2, p1));
    const o4 = sign(area(p2, q2, q1));

    if (o1 !== o2 && o3 !== o4) return true;
    if (o1 === 0 && isOnSegment(p1, p2, q1)) return true;
    if (o2 === 0 && isOnSegment(p1, q2, q1)) return true;
    if (o3 === 0 && isOnSegment(p2, p1, q2)) return true;
    if (o4 === 0 && isOnSegment(p2, q1, q2)) return true;

    return false;
};

/**
 * @param {EarNode} a
 * @param {EarNode} b
 * @returns {boolean}
 */
const isIntersectingPolygon = (a, b) => {
    let p = a;
    do {
        if (
            p.i !== a.i &&
            p.next.i !== a.i &&
            p.i !== b.i &&
            p.next.i !== b.i &&
            isIntersecting(p, p.next, a, b)
        )
            return true;
        p = p.next;
    } while (p !== a);

    return false;
};

/**
 * @param {EarNode} a
 * @param {EarNode} b
 * @returns {boolean}
 */
const isLocallyInside = (a, b) => {
    return area(a.prev, a, a.next) < 0
        ? area(a, b, a.next) >= 0 && area(a, a.prev, b) >= 0
        : area(a, b, a.prev) < 0 || area(a, a.next, b) < 0;
};

/**
 * @param {EarNode} a
 * @param {EarNode} b
 * @returns {boolean}
 */
const isMiddleInside = (a, b) => {
    let p = a;
    let isInside = false;
    const px = (a.x + b.x) / 2;
    const py = (a.y + b.y) / 2;

    do {
        if (
            p.y > py !== p.next.y > py &&
            p.next.y !== p.y &&
            px < ((p.next.x - p.x) * (py - p.y)) / (p.next.y - p.y) + p.x
        )
            isInside = !isInside;
        p = p.next;
    } while (p !== a);

    return isInside;
};

/**
 * @param {EarNode} a
 * @param {EarNode} b
 * @returns {boolean}
 */
const isValidDiagonal = (a, b) => {
    return (
        a.next.i !== b.i &&
        a.prev.i !== b.i &&
        !isIntersectingPolygon(a, b) &&
        ((isLocallyInside(a, b) &&
            isLocallyInside(b, a) &&
            isMiddleInside(a, b) &&
            (area(a.prev, a, b.prev) !== 0 || area(a, b.prev, b) !== 0)) ||
            (isEqual(a, b) &&
                area(a.prev, a, a.next) > 0 &&
                area(b.prev, b, b.next) > 0))
    );
};

/**
 * Link two vertices with a bridge; if the vertices belong to the same ring it splits the polygon in two, otherwise it
 * merges the two rings.
 *
 * @param {EarNode} a
 * @param {EarNode} b
 * @returns {EarNode}
 */
const splitPolygon = (a, b) => {
    const a2 = createNode(a.i, a.x, a.y);
    const b2 = createNode(b.i, b.x, b.y);
    const an = a.next;
    const bp = b.prev;

    a.next = b;
    b.prev = a;

    a2.next = an;
    an.prev = a2;

    b2.next = a2;
    a2.prev = b2;

    bp.next = b2;
    b2.prev = bp;

    return b2;
};

/**
 * Remove duplicated and collinear points.
 *
 * @param {EarNode} start
 * @param {EarNode} [end]
 * @returns {EarNode}
 */
const filterPoints = (start, end) => {
    if (!end) end = start;

    let p = start;
    let shouldContinue = false;

    do {
        shouldContinue = false;

        if (
            !p.steiner &&
            (isEqual(p, p.next) || area(p.prev, p, p.next) === 0)
        ) {
            removeNode(p);
            p = end = p.prev;
            if (p === p.next) break;
            shouldContinue = true;
        } else {
            p = p.next;
        }
    } while (shouldContinue || p !== end);

    return end;
};

/**
 * Twice the signed area of the ring (same sign convention used by the linked list orientation).
 *
 * @param {number[]} data
 * @param {number} start
 * @param {number} end
 * @returns {number}
 */
const getRingArea = (data, start, end) => {
    let sum = 0;
    for (let index = start, previous = end - 2; index < end; index += 2) {
        sum +=
            (data[previous] - data[index]) *
            (data[index + 1] + data[previous + 1]);
        previous = index;
    }

    return sum;
};

/**
 * @param {number[]} data
 * @param {number} start
 * @param {number} end
 * @param {boolean} isClockwise
 * @returns {EarNode | undefined}
 */
const createLinkedList = (data, start, end, isClockwise) => {
    /**
    @type {EarNode | undefined}
    */
    let last;

    if (isClockwise === getRingArea(data, start, end) > 0) {
        for (let index = start; index < end; index += 2)
            last = insertNode(index / 2, data[index], data[index + 1], last);
    } else {
        for (let index = end - 2; index >= start; index -= 2)
            last = insertNode(index / 2, data[index], data[index + 1], last);
    }

    if (last && isEqual(last, last.next)) {
        removeNode(last);
        last = last.next;
    }

    return last;
};

/**
 * @param {EarNode} ear
 * @returns {boolean}
 */
const isEar = (ear) => {
    const a = ear.prev;
    const b = ear;
    const c = ear.next;

    // Reflex: can't be an ear.
    if (area(a, b, c) >= 0) return false;

    let p = c.next;
    while (p !== a) {
        if (
            isPointInTriangle(a.x, a.y, b.x, b.y, c.x, c.y, p.x, p.y) &&
            area(p.prev, p, p.next) >= 0
        )
            return false;
        p = p.next;
    }

    return true;
};

/**
 * @param {EarNode} start
 * @param {number[]} triangles
 * @returns {EarNode}
 */
const cureLocalIntersections = (start, triangles) => {
    let p = start;

    do {
        const a = p.prev;
        const b = p.next.next;

        if (
            !isEqual(a, b) &&
            isIntersecting(a, p, p.next, b) &&
            isLocallyInside(a, b) &&
            isLocallyInside(b, a)
        ) {
            triangles.push(a.i, p.i, b.i);
            removeNode(p);
            removeNode(p.next);
            p = start = b;
        }

        p = p.next;
    } while (p !== start);

    return filterPoints(p);
};

/**
 * @param {EarNode} start
 * @param {number[]} triangles
 */
const splitEarcut = (start, triangles) => {
    let a = start;

    do {
        let b = a.next.next;

        while (b !== a.prev) {
            if (a.i !== b.i && isValidDiagonal(a, b)) {
                let c = splitPolygon(a, b);
                a = filterPoints(a, a.next);
                c = filterPoints(c, c.next);

                earcutLinked(a, triangles, 0);

                earcutLinked(c, triangles, 0);
                return;
            }

            b = b.next;
        }

        a = a.next;
    } while (a !== start);
};

/**
 * @param {EarNode | undefined} start
 * @param {number[]} triangles
 * @param {number} pass
 */
function earcutLinked(start, triangles, pass) {
    if (!start) return;

    /**
    @type {EarNode}
    */
    let ear = start;
    let stop = ear;

    while (ear.prev !== ear.next) {
        const previous = ear.prev;
        const next = ear.next;

        if (isEar(ear)) {
            triangles.push(previous.i, ear.i, next.i);
            removeNode(ear);
            ear = next.next;
            stop = next.next;
            continue;
        }

        ear = next;

        if (ear === stop) {
            switch (pass) {
                case 0: {
                    earcutLinked(filterPoints(ear), triangles, 1);

                    break;
                }
                case 1: {
                    const cured = cureLocalIntersections(
                        filterPoints(ear),
                        triangles
                    );
                    earcutLinked(cured, triangles, 2);

                    break;
                }
                case 2: {
                    splitEarcut(ear, triangles);

                    break;
                }
                // No default
            }

            break;
        }
    }
}

/**
 * @param {EarNode} start
 * @returns {EarNode}
 */
const getLeftmost = (start) => {
    let p = start;
    let leftmost = start;

    do {
        if (p.x < leftmost.x || (p.x === leftmost.x && p.y < leftmost.y))
            leftmost = p;
        p = p.next;
    } while (p !== start);

    return leftmost;
};

/**
 * @param {EarNode} m
 * @param {EarNode} p
 * @returns {boolean}
 */
const isSectorContainingSector = (m, p) => {
    return area(m.prev, m, p.prev) < 0 && area(p.next, m, m.next) < 0;
};

/**
 * Find a vertex of the outer ring visible from the hole leftmost vertex.
 *
 * @param {EarNode} hole
 * @param {EarNode} outerNode
 * @returns {EarNode | null}
 */
const findHoleBridge = (hole, outerNode) => {
    let p = outerNode;
    const hx = hole.x;
    const hy = hole.y;
    let qx = -Infinity;

    /**
    @type {EarNode | null}
    */
    let m = null;

    // Ray cast to the left: nearest intersecting outer segment.
    do {
        if (hy <= p.y && hy >= p.next.y && p.next.y !== p.y) {
            const x = p.x + ((hy - p.y) * (p.next.x - p.x)) / (p.next.y - p.y);

            if (x <= hx && x > qx) {
                qx = x;
                m = p.x < p.next.x ? p : p.next;
                if (x === hx) return m;
            }
        }

        p = p.next;
    } while (p !== outerNode);

    if (!m) return null;

    // Check that no other vertex is inside the triangle (hole point, intersection, m).
    const stop = m;
    const mx = m.x;
    const my = m.y;
    let tanMin = Infinity;
    p = m;

    do {
        if (
            hx >= p.x &&
            p.x >= mx &&
            hx !== p.x &&
            isPointInTriangle(
                hy < my ? hx : qx,
                hy,
                mx,
                my,
                hy < my ? qx : hx,
                hy,
                p.x,
                p.y
            )
        ) {
            const tan = Math.abs(hy - p.y) / (hx - p.x);

            if (
                isLocallyInside(p, hole) &&
                (tan < tanMin ||
                    (tan === tanMin &&
                        (p.x > m.x ||
                            (p.x === m.x && isSectorContainingSector(m, p)))))
            ) {
                m = p;
                tanMin = tan;
            }
        }

        p = p.next;
    } while (p !== stop);

    return m;
};

/**
 * @param {number[]} data
 * @param {number[]} holeIndices
 * @param {EarNode} outerNode
 * @returns {EarNode}
 */
const eliminateHoles = (data, holeIndices, outerNode) => {
    /**
    @type {EarNode[]}
    */
    const queue = [];

    for (const [index, holeIndex] of holeIndices.entries()) {
        const start = holeIndex * 2;
        const end =
            index < holeIndices.length - 1
                ? holeIndices[index + 1] * 2
                : data.length;
        const list = createLinkedList(data, start, end, false);
        if (!list) continue;
        if (list === list.next) list.steiner = true;
        queue.push(getLeftmost(list));
    }

    queue.sort((a, b) => a.x - b.x);

    for (const hole of queue) {
        const bridge = findHoleBridge(hole, outerNode);
        if (!bridge) continue;

        const bridgeReverse = splitPolygon(bridge, hole);
        filterPoints(bridgeReverse, bridgeReverse.next);
        outerNode = filterPoints(bridge, bridge.next);
    }

    return outerNode;
};

/**
 * Triangulate a polygon with holes.
 *
 * @param {number[]} data - Flat coordinates: outer ring first, then holes.
 * @param {number[]} holeIndices - Start vertex index of every hole.
 * @returns {number[]} Triangle vertex indices.
 */
const earcut = (data, holeIndices) => {
    const hasHoles = holeIndices.length > 0;
    const outerLength = hasHoles ? holeIndices[0] * 2 : data.length;

    /**
    @type {number[]}
    */
    const triangles = [];

    let outerNode = createLinkedList(data, 0, outerLength, true);
    if (!outerNode || outerNode.next === outerNode.prev) return triangles;

    if (hasHoles) outerNode = eliminateHoles(data, holeIndices, outerNode);

    earcutLinked(outerNode, triangles, 0);

    return triangles;
};

/**
 * Shoelace signed area (positive = counter clockwise in y-up math convention).
 *
 * @param {number[]} points
 * @returns {number}
 */
const getSignedArea = (points) => {
    let sum = 0;
    const length = points.length;

    for (let index = 0; index < length; index += 2) {
        const next = (index + 2) % length;
        sum +=
            points[index] * points[next + 1] - points[next] * points[index + 1];
    }

    return sum / 2;
};

/**
 * @param {number} x
 * @param {number} y
 * @param {number[]} points
 * @returns {boolean}
 */
const isPointInPolygon = (x, y, points) => {
    let isInside = false;
    const length = points.length;

    for (let index = 0, previous = length - 2; index < length; index += 2) {
        const xi = points[index];
        const yi = points[index + 1];
        const xj = points[previous];
        const yj = points[previous + 1];

        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
            isInside = !isInside;

        previous = index;
    }

    return isInside;
};

/**
 * Pick a test point for containment: midpoint of the first edge moved slightly inside the contour (avoid shared
 * vertices between touching contours).
 *
 * @param {number[]} points
 * @param {number} areaSign
 * @returns {{ x: number; y: number }}
 */
const getProbePoint = (points, areaSign) => {
    const x0 = points[0];
    const y0 = points[1];
    const x1 = points[2];
    const y1 = points[3];
    const length = Math.hypot(x1 - x0, y1 - y0) || 1;
    const epsilon = Math.min(length * 0.01, 1e-3);

    // Left normal for positive area polygons points inside.
    const nx = (-(y1 - y0) / length) * areaSign;
    const ny = ((x1 - x0) / length) * areaSign;

    return {
        x: (x0 + x1) / 2 + nx * epsilon,
        y: (y0 + y1) / 2 + ny * epsilon,
    };
};

/**
 * @typedef {object} Ring
 * @property {number[]} points - Oriented: outer rings positive area, holes negative area.
 * @property {boolean} isHole
 */

/**
 * @typedef {object} TriangulatedShape
 * @property {number[]} positions - Flat xy.
 * @property {number[]} indices - Triangles indices into positions.
 * @property {Ring[]} rings - Boundary rings used for extrusion walls.
 */

/**
 * Classify contours as outer / hole according to the fill rule and triangulate them.
 *
 * @param {number[][]} contours
 * @param {'nonzero' | 'evenodd'} fillRule
 * @returns {TriangulatedShape}
 */
export const triangulateContours = (contours, fillRule) => {
    const items = contours
        .map((points) => ({ points, area: getSignedArea(points) }))
        .filter(({ area }) => Math.abs(area) > 1e-9);

    /**
     * @param {number} winding
     * @param {number} crossings
     * @returns {boolean}
     */
    const isFilled = (winding, crossings) => {
        return fillRule === 'evenodd' ? crossings % 2 === 1 : winding !== 0;
    };

    /**
     * Containment info for every contour.
     */
    const classified = items.map((item, index) => {
        const ownSign = Math.sign(item.area);
        const probe = getProbePoint(item.points, ownSign);

        /**
        @type {number[]}
        */
        const containers = [];
        let windingOutside = 0;

        for (const [otherIndex, other] of items.entries()) {
            if (
                otherIndex === index ||
                !isPointInPolygon(probe.x, probe.y, other.points)
            ) {
                continue;
            }

            containers.push(otherIndex);
            windingOutside += Math.sign(other.area);
        }

        const crossingsOutside = containers.length;
        const isInsideFilled = isFilled(
            windingOutside + ownSign,
            crossingsOutside + 1
        );
        const isOutsideFilled = isFilled(windingOutside, crossingsOutside);

        /**
        @type {'outer' | 'hole' | 'none'}
        */
        const type =
            isInsideFilled === isOutsideFilled
                ? 'none'
                : isInsideFilled
                  ? 'outer'
                  : 'hole';

        return { ...item, containers, type };
    });

    /**
    @type {Map<number, number[]>}
    */
    const holesByOuter = new Map();

    for (const [index, item] of classified.entries()) {
        if (item.type === 'outer') {
            holesByOuter.set(index, []);
        }
    }

    for (const [index, item] of classified.entries()) {
        if (item.type !== 'hole') continue;

        // Parent outer: the smallest outer that contains the hole.
        let parent = -1;
        let parentArea = Infinity;
        for (const containerIndex of item.containers) {
            const container = classified[containerIndex];
            if (container.type !== 'outer') continue;
            const absArea = Math.abs(container.area);
            if (!(absArea < parentArea)) {
                continue;
            }

            parentArea = absArea;
            parent = containerIndex;
        }

        if (parent !== -1) holesByOuter.get(parent)?.push(index);
    }

    /**
    @type {number[]}
    */
    const positions = [];

    /**
    @type {number[]}
    */
    const indices = [];

    /**
    @type {Ring[]}
    */
    const rings = [];

    for (const [outerIndex, holeIndexes] of holesByOuter) {
        const outer = classified[outerIndex];

        /**
        @type {number[]}
        */
        const data = [...outer.points];

        /**
        @type {number[]}
        */
        const holeStarts = [];

        rings.push({
            points: outer.area > 0 ? outer.points : reverseRing(outer.points),
            isHole: false,
        });

        for (const holeIndex of holeIndexes) {
            const hole = classified[holeIndex];
            holeStarts.push(data.length / 2);
            data.push(...hole.points);
            rings.push({
                points: hole.area < 0 ? hole.points : reverseRing(hole.points),
                isHole: true,
            });
        }

        const offset = positions.length / 2;
        const triangles = earcut(data, holeStarts);
        positions.push(...data);
        for (const index of triangles) indices.push(index + offset);
    }

    return { positions, indices, rings };
};

/**
 * Triangulate an already classified group: outer ring first, then its holes (e.g. the inset caps of a bevel).
 *
 * @param {number[][]} rings - Flat coordinates of every ring.
 * @returns {{ positions: number[]; indices: number[] }}
 */
export const triangulateRingGroup = (rings) => {
    /**
    @type {number[]}
    */
    const positions = [];

    /**
    @type {number[]}
    */
    const holeStarts = [];

    for (const [index, points] of rings.entries()) {
        if (index > 0) holeStarts.push(positions.length / 2);
        positions.push(...points);
    }

    return { positions, indices: earcut(positions, holeStarts) };
};

/**
 * @param {number[]} points
 * @returns {number[]}
 */
const reverseRing = (points) => {
    /**
    @type {number[]}
    */
    const result = [];
    for (let index = points.length - 2; index >= 0; index -= 2) {
        result.push(points[index], points[index + 1]);
    }

    return result;
};
