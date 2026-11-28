/**
 * SVG path / basic shapes -> flat polylines.
 *
 * Every contour is returned as a flat array [x0, y0, x1, y1, ...] in the element user space. Curves are flattened using
 * `segmentLength` (user units) as target segment length. Contours are always treated as closed (fill geometry).
 */

const MAX_CURVE_SEGMENTS = 64;
const NUMBER_REGEX = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

/**
 * @param {number} length
 * @param {number} segmentLength
 * @returns {number}
 */
const getSegmentsCount = (length, segmentLength) => {
    return Math.min(
        MAX_CURVE_SEGMENTS,
        Math.max(1, Math.ceil(length / segmentLength))
    );
};

/**
 * Minimal scanner for path data.
 *
 * @param {string} d
 */
const createScanner = (d) => {
    let position = 0;

    const skipSeparators = () => {
        while (position < d.length && /[\s,]/.test(d[position])) position++;
    };

    return {
        isEnd: () => {
            skipSeparators();
            return position >= d.length;
        },
        /**
         * @returns {string | null}
         */
        readCommand: () => {
            skipSeparators();
            const char = d[position];
            if (char && /[a-zA-Z]/.test(char)) {
                position++;
                return char;
            }

            return null;
        },
        /**
         * @returns {boolean}
         */
        hasNumber: () => {
            skipSeparators();
            NUMBER_REGEX.lastIndex = position;
            return NUMBER_REGEX.test(d);
        },
        /**
         * @returns {number}
         */
        readNumber: () => {
            skipSeparators();
            NUMBER_REGEX.lastIndex = position;
            const match = NUMBER_REGEX.exec(d);
            if (!match)
                throw new Error(`path-parser: number expected at ${position}`);
            position = NUMBER_REGEX.lastIndex;
            return Number(match[0]);
        },
        /**
         * Arc flags can be written without separators: `a1 1 0 011 1`.
         *
         * @returns {number}
         */
        readFlag: () => {
            skipSeparators();
            const char = d[position];
            if (char !== '0' && char !== '1')
                throw new Error(`path-parser: flag expected at ${position}`);
            position++;
            return char === '1' ? 1 : 0;
        },
    };
};

/**
 * Endpoint arc -> points (SVG spec F.6.5).
 *
 * @param {object} params
 * @param {number[]} params.out
 * @param {number} params.x1
 * @param {number} params.y1
 * @param {number} params.rx
 * @param {number} params.ry
 * @param {number} params.angle
 * @param {number} params.largeArc
 * @param {number} params.sweep
 * @param {number} params.x2
 * @param {number} params.y2
 * @param {number} params.segmentLength
 */
const flattenArc = ({
    out,
    x1,
    y1,
    rx,
    ry,
    angle,
    largeArc,
    sweep,
    x2,
    y2,
    segmentLength,
}) => {
    if (x1 === x2 && y1 === y2) return;

    rx = Math.abs(rx);
    ry = Math.abs(ry);

    if (rx === 0 || ry === 0) {
        out.push(x2, y2);
        return;
    }

    const phi = (angle * Math.PI) / 180;
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    const dx = (x1 - x2) / 2;
    const dy = (y1 - y2) / 2;
    const x1p = cosPhi * dx + sinPhi * dy;
    const y1p = -sinPhi * dx + cosPhi * dy;

    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) {
        const scale = Math.sqrt(lambda);
        rx *= scale;
        ry *= scale;
    }

    const numerator =
        rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const coefficient =
        (largeArc === sweep ? -1 : 1) *
        Math.sqrt(Math.max(0, numerator / denominator));

    const cxp = (coefficient * (rx * y1p)) / ry;
    const cyp = (coefficient * -(ry * x1p)) / rx;

    const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
    const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

    /**
     * @param {number} ux
     * @param {number} uy
     * @param {number} vx
     * @param {number} vy
     */
    const vectorAngle = (ux, uy, vx, vy) => {
        const sign = ux * vy < uy * vx ? -1 : 1;
        const dot = ux * vx + uy * vy;
        const length = Math.hypot(ux, uy) * Math.hypot(vx, vy);
        return sign * Math.acos(Math.min(1, Math.max(-1, dot / length)));
    };

    const theta1 = vectorAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let deltaTheta = vectorAngle(
        (x1p - cxp) / rx,
        (y1p - cyp) / ry,
        (-x1p - cxp) / rx,
        (-y1p - cyp) / ry
    );

    if (!sweep && deltaTheta > 0) deltaTheta -= 2 * Math.PI;
    if (sweep && deltaTheta < 0) deltaTheta += 2 * Math.PI;

    const segments = getSegmentsCount(
        Math.abs(deltaTheta) * Math.max(rx, ry),
        segmentLength
    );

    for (let index = 1; index <= segments; index++) {
        const theta = theta1 + (deltaTheta * index) / segments;
        const cosTheta = Math.cos(theta);
        const sinTheta = Math.sin(theta);
        out.push(
            cx + rx * cosTheta * cosPhi - ry * sinTheta * sinPhi,
            cy + rx * cosTheta * sinPhi + ry * sinTheta * cosPhi
        );
    }
};

/**
 * @param {number[]} out
 * @param {number[]} points - [x0,y0,x1,y1,x2,y2,x3,y3]
 * @param {number} segmentLength
 */
const flattenCubic = (out, points, segmentLength) => {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = points;
    const length =
        Math.hypot(x1 - x0, y1 - y0) +
        Math.hypot(x2 - x1, y2 - y1) +
        Math.hypot(x3 - x2, y3 - y2);
    const segments = getSegmentsCount(length, segmentLength);

    for (let index = 1; index <= segments; index++) {
        const t = index / segments;
        const mt = 1 - t;
        const a = mt * mt * mt;
        const b = 3 * mt * mt * t;
        const c = 3 * mt * t * t;
        const e = t * t * t;
        out.push(
            a * x0 + b * x1 + c * x2 + e * x3,
            a * y0 + b * y1 + c * y2 + e * y3
        );
    }
};

/**
 * @param {number[]} out
 * @param {number[]} points - [x0,y0,x1,y1,x2,y2]
 * @param {number} segmentLength
 */
const flattenQuadratic = (out, points, segmentLength) => {
    const [x0, y0, x1, y1, x2, y2] = points;
    const length = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1);
    const segments = getSegmentsCount(length, segmentLength);

    for (let index = 1; index <= segments; index++) {
        const t = index / segments;
        const mt = 1 - t;
        out.push(
            mt * mt * x0 + 2 * mt * t * x1 + t * t * x2,
            mt * mt * y0 + 2 * mt * t * y1 + t * t * y2
        );
    }
};

/**
 * Remove consecutive duplicates and closing point equal to the first one.
 *
 * @param {number[]} points
 * @returns {number[]}
 */
const cleanContour = (points) => {
    /**
    @type {number[]}
    */
    const result = [];

    for (let index = 0; index < points.length; index += 2) {
        const x = points[index];
        const y = points[index + 1];
        const length = result.length;
        if (
            length > 0 &&
            Math.abs(result[length - 2] - x) < 1e-9 &&
            Math.abs(result[length - 1] - y) < 1e-9
        )
            continue;

        result.push(x, y);
    }

    const length = result.length;
    if (
        length >= 4 &&
        Math.abs(result[0] - result[length - 2]) < 1e-9 &&
        Math.abs(result[1] - result[length - 1]) < 1e-9
    ) {
        result.length = length - 2;
    }

    return result;
};

/**
 * Parse an svg path `d` attribute.
 *
 * @param {string} d
 * @param {number} segmentLength
 * @returns {number[][]}
 */
export const parsePathData = (d, segmentLength) => {
    const scanner = createScanner(d);

    /**
    @type {number[][]}
    */
    const contours = [];

    /**
    @type {number[]}
    */
    let current = [];

    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;

    /**
     * Last control point for S/T reflection.
     */
    let lastControlX = 0;
    let lastControlY = 0;
    let previousCommand = '';
    let command = '';

    const closeContour = () => {
        const cleaned = cleanContour(current);
        if (cleaned.length >= 6) contours.push(cleaned);
        current = [];
    };

    try {
        while (!scanner.isEnd()) {
            const nextCommand = scanner.readCommand();

            if (nextCommand) {
                command = nextCommand;
            } else if (
                !command ||
                command.toUpperCase() === 'Z' ||
                !scanner.hasNumber()
            ) {
                // Nothing left to read, or numbers after `z`: closepath takes no arguments, they would never be consumed.
                break;
            } else if (command === 'M') {
                // Implicit lineto after moveto.
                command = 'L';
            } else if (command === 'm') {
                command = 'l';
            }

            const isRelative = command === command.toLowerCase();
            const upper = command.toUpperCase();
            const baseX = isRelative ? x : 0;
            const baseY = isRelative ? y : 0;

            /**
             * Drawing after `z` without a new `m`: the new subpath starts from the current point.
             */
            if (upper !== 'M' && upper !== 'Z' && current.length === 0) {
                startX = x;
                startY = y;
                current.push(x, y);
            }

            switch (upper) {
                case 'M': {
                    if (current.length > 0) closeContour();
                    x = baseX + scanner.readNumber();
                    y = baseY + scanner.readNumber();
                    startX = x;
                    startY = y;
                    current.push(x, y);
                    break;
                }

                case 'L': {
                    x = baseX + scanner.readNumber();
                    y = baseY + scanner.readNumber();
                    current.push(x, y);
                    break;
                }

                case 'H': {
                    x = baseX + scanner.readNumber();
                    current.push(x, y);
                    break;
                }

                case 'V': {
                    y = baseY + scanner.readNumber();
                    current.push(x, y);
                    break;
                }

                case 'C': {
                    const x1 = baseX + scanner.readNumber();
                    const y1 = baseY + scanner.readNumber();
                    const x2 = baseX + scanner.readNumber();
                    const y2 = baseY + scanner.readNumber();
                    const x3 = baseX + scanner.readNumber();
                    const y3 = baseY + scanner.readNumber();
                    flattenCubic(
                        current,
                        [x, y, x1, y1, x2, y2, x3, y3],
                        segmentLength
                    );
                    lastControlX = x2;
                    lastControlY = y2;
                    x = x3;
                    y = y3;
                    break;
                }

                case 'S': {
                    const isReflected = /[CS]/i.test(previousCommand);
                    const x1 = isReflected ? 2 * x - lastControlX : x;
                    const y1 = isReflected ? 2 * y - lastControlY : y;
                    const x2 = baseX + scanner.readNumber();
                    const y2 = baseY + scanner.readNumber();
                    const x3 = baseX + scanner.readNumber();
                    const y3 = baseY + scanner.readNumber();
                    flattenCubic(
                        current,
                        [x, y, x1, y1, x2, y2, x3, y3],
                        segmentLength
                    );
                    lastControlX = x2;
                    lastControlY = y2;
                    x = x3;
                    y = y3;
                    break;
                }

                case 'Q': {
                    const x1 = baseX + scanner.readNumber();
                    const y1 = baseY + scanner.readNumber();
                    const x2 = baseX + scanner.readNumber();
                    const y2 = baseY + scanner.readNumber();
                    flattenQuadratic(
                        current,
                        [x, y, x1, y1, x2, y2],
                        segmentLength
                    );
                    lastControlX = x1;
                    lastControlY = y1;
                    x = x2;
                    y = y2;
                    break;
                }

                case 'T': {
                    const isReflected = /[QT]/i.test(previousCommand);
                    const x1 = isReflected ? 2 * x - lastControlX : x;
                    const y1 = isReflected ? 2 * y - lastControlY : y;
                    const x2 = baseX + scanner.readNumber();
                    const y2 = baseY + scanner.readNumber();
                    flattenQuadratic(
                        current,
                        [x, y, x1, y1, x2, y2],
                        segmentLength
                    );
                    lastControlX = x1;
                    lastControlY = y1;
                    x = x2;
                    y = y2;
                    break;
                }

                case 'A': {
                    const rx = scanner.readNumber();
                    const ry = scanner.readNumber();
                    const angle = scanner.readNumber();
                    const largeArc = scanner.readFlag();
                    const sweep = scanner.readFlag();
                    const x2 = baseX + scanner.readNumber();
                    const y2 = baseY + scanner.readNumber();
                    flattenArc({
                        out: current,
                        x1: x,
                        y1: y,
                        rx,
                        ry,
                        angle,
                        largeArc,
                        sweep,
                        x2,
                        y2,
                        segmentLength,
                    });
                    x = x2;
                    y = y2;
                    break;
                }

                case 'Z': {
                    closeContour();
                    x = startX;
                    y = startY;
                    break;
                }

                default: {
                    throw new Error(`path-parser: unknown command ${command}`);
                }
            }

            previousCommand = command;
        }
    } catch (error) {
        // Keep what was parsed so far, like browsers do.
        console.warn(error);
    }

    if (current.length > 0) closeContour();

    return contours;
};

/**
 * @param {number} cx
 * @param {number} cy
 * @param {number} rx
 * @param {number} ry
 * @param {number} segmentLength
 * @returns {number[][]}
 */
export const ellipseToContours = (cx, cy, rx, ry, segmentLength) => {
    if (rx <= 0 || ry <= 0) return [];

    const circumference = 2 * Math.PI * Math.max(rx, ry);
    const segments = Math.min(
        128,
        Math.max(16, Math.ceil(circumference / segmentLength))
    );

    /**
    @type {number[]}
    */
    const points = [];
    for (let index = 0; index < segments; index++) {
        const theta = (index / segments) * Math.PI * 2;
        points.push(cx + rx * Math.cos(theta), cy + ry * Math.sin(theta));
    }

    return [points];
};

/**
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {number} rx
 * @param {number} ry
 * @param {number} segmentLength
 * @returns {number[][]}
 */
export const rectToContours = (x, y, width, height, rx, ry, segmentLength) => {
    if (width <= 0 || height <= 0) return [];

    rx = Math.min(rx, width / 2);
    ry = Math.min(ry, height / 2);

    if (rx <= 0 || ry <= 0) {
        return [[x, y, x + width, y, x + width, y + height, x, y + height]];
    }

    const d = `M${x + rx} ${y}H${x + width - rx}A${rx} ${ry} 0 0 1 ${x + width} ${y + ry}V${y + height - ry}A${rx} ${ry} 0 0 1 ${x + width - rx} ${y + height}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + height - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;

    return parsePathData(d, segmentLength);
};

/**
 * @param {string} pointsAttribute
 * @returns {number[][]}
 */
export const polygonToContours = (pointsAttribute) => {
    const values = (
        pointsAttribute.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ??
        []
    ).map(Number);
    if (values.length % 2 === 1) values.pop();

    const cleaned = cleanContour(values);
    return cleaned.length >= 6 ? [cleaned] : [];
};
