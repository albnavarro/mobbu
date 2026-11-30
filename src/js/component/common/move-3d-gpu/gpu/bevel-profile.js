import { getInsetRing } from './bevel-offset';

/**
 * Profile of the bevel: the copies of a ring between the cap and the wall, and the normals of the faces between them.
 *
 * The profile is a quarter ellipse split in `segments` flat faces, as deep as `bevelDepth` everywhere and as wide as the
 * local inset of every vertex. Where the shape is thinner than the radius the bevel gets narrower on the face and
 * steeper, never shallower: the edge between bevel and wall stays at the same depth along the whole outline.
 */

/**
 * A copy of a ring at a depth.
 *
 * @typedef {object} RingLevel
 * @property {number[]} x
 * @property {number[]} y
 * @property {number} z - Px.
 * @property {number[]} widthIn - Px, full width of the bevel on the face at every vertex, on the side of the edge that
 *   ends there (0 without bevel).
 * @property {number[]} widthOut - Same, on the side of the edge that starts there (differs on junctions).
 * @property {number} theta - Profile angle: 0 where the bevel meets the wall, π / 2 where it meets the cap.
 */

/**
 * Copies of a ring along one bevel. Front: from the cap (z = 0) to the start of the wall. Back: from the end of the
 * wall to the cap (z = -depth). Without bevel a single copy on the cap plane.
 *
 * @param {object} params
 * @param {import('./bevel').BevelInputRing} params.ring
 * @param {import('./bevel').RingInset | null} params.inset - Svg units, null = no bevel.
 * @param {number} params.segments
 * @param {number} params.depth - Px.
 * @param {number} params.svgScale - Svg units -> px (width of the bevel on screen).
 * @param {number} params.bevelDepth - Px, depth of the profile.
 * @param {1 | -1} params.side - 1 front, -1 back.
 * @returns {RingLevel[]}
 */
export const getProfileLevels = ({
    ring,
    inset,
    segments,
    depth,
    svgScale,
    bevelDepth,
    side,
}) => {
    const base = side === 1 ? 0 : -depth;
    const noWidth = ring.x.map(() => 0);

    /**
    @type {RingLevel[]}
    */
    const flat = [
        {
            x: ring.x,
            y: ring.y,
            z: base,
            widthIn: noWidth,
            widthOut: noWidth,
            theta: Math.PI / 2,
        },
    ];

    if (!inset) return flat;

    /**
    @type {RingLevel[]}
    */
    const levels = [];

    for (let step = 0; step <= segments; step++) {
        const theta =
            side === 1
                ? (Math.PI / 2) * ((segments - step) / segments)
                : (Math.PI / 2) * (step / segments);
        const fraction = 1 - Math.cos(theta);
        const copy = getInsetRing(ring, inset, fraction);

        // Valid at full inset (checked by `computeGroupBevel`) ⇒ valid at a smaller one.
        if (!copy) return flat;

        // Fraction 0: exactly the wall outline.
        const isWall = fraction < 1e-12;

        levels.push({
            x: isWall ? ring.x : copy.x,
            y: isWall ? ring.y : copy.y,
            z: base - side * bevelDepth * (1 - Math.sin(theta)),
            widthIn: copy.dIn.map((d) => d * svgScale),
            widthOut: copy.dOut.map((d) => d * svgScale),
            theta,
        });
    }

    return levels;
};

/**
 * Cap outline as flat coordinates: consecutive points merged by the bevel (collapsed edges) appear once.
 *
 * @param {RingLevel} level
 * @returns {number[]}
 */
export const getCapPoints = ({ x, y }) => {
    /**
    @type {number[]}
    */
    const points = [];

    for (const [index, value] of x.entries()) {
        const last = points.length - 2;
        if (
            last >= 0 &&
            points[last] === value &&
            points[last + 1] === y[index]
        )
            continue;
        points.push(value, y[index]);
    }

    if (
        points.length > 2 &&
        points[0] === points.at(-2) &&
        points[1] === points.at(-1)
    ) {
        points.length -= 2;
    }

    return points;
};

/**
 * Normal of the bevel face between two levels, across the profile: (outward along the outline normal, toward the cap).
 *
 * - Flat: perpendicular to the chord between the two levels (crisp facets).
 * - Smooth: perpendicular to the profile at the level of the vertex (the shading blends into the wall and the cap).
 *
 * @param {object} params
 * @param {number} params.fromTheta
 * @param {number} params.toTheta
 * @param {number} params.theta - Level of the vertex (smooth only).
 * @param {boolean} params.isFlat
 * @param {number} params.width - Px, local width of the bevel on the face.
 * @param {number} params.height - Px, depth of the bevel.
 * @returns {[number, number]}
 */
export const getProfileNormal = ({
    fromTheta,
    toTheta,
    theta,
    isFlat,
    width,
    height,
}) => {
    const horizontal = isFlat
        ? height * Math.abs(Math.sin(fromTheta) - Math.sin(toTheta))
        : height * Math.cos(theta);
    const vertical = isFlat
        ? width * Math.abs(Math.cos(fromTheta) - Math.cos(toTheta))
        : width * Math.sin(theta);
    const length = Math.hypot(horizontal, vertical);

    return length > 0 ? [horizontal / length, vertical / length] : [1, 0];
};
