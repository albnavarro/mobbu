import { checkType } from '../../../../mob-core/store/store-type.js';
import { sliceIntoChunks, arrayColumn } from '../animation-utils.js';
import {
    STAGGER_START,
    STAGGER_END,
    STAGGER_CENTER,
    STAGGER_EDGES,
    STAGGER_RANDOM,
    DIRECTION_ROW,
} from './stagger-constant.js';
import { getEachByFps } from './stagger-utils.js';

/**
 * @param {number} num
 * @returns {number}
 */
const oddCheck = (num) => num % 2;

/**
 * @param {number} max
 * @returns Number
 */
const getRandomInt = (max) => Math.floor(Math.random() * max);

/**
 * Get random frame without duplicate
 *
 * @template {any[]} T
 * @param {T} arrayChunk
 * @param {number} each
 * @param {number} index
 * @returns Number
 */
export const getRandomChoice = (arrayChunk, each, index) => {
    // Get previous result
    const previousFrame = new Set(
        arrayChunk.slice(0, index).map((item) => item.frame)
    );

    // Get possible result
    const possibleFrame = arrayChunk.map((_item, i) => i * each);

    // Get array of possible result without previous
    const randomChoice = possibleFrame.filter((x) => !previousFrame.has(x));

    return randomChoice;
};

/**
 * Get frame per index
 *
 * @param {number} index
 * @param {number} arrayLength
 * @param {import('./type.js').StaggerObject} stagger
 * @param {number[]} randomChoice
 * @returns {{ index: number; frame: number }}
 */
const getStaggerIndex = (index, arrayLength, stagger, randomChoice = []) => {
    const { from, each } = stagger;

    if (from === STAGGER_RANDOM) {
        return {
            index: index,
            frame: (() => randomChoice[getRandomInt(randomChoice.length)])(),
        };
    }

    /*
    Get stagger each by fps
    */
    const eachByFps = getEachByFps(each);

    if (from === STAGGER_START) {
        return {
            index: index,
            frame: index * eachByFps,
        };
    }

    if (from === STAGGER_END) {
        return {
            index: index,
            frame: (arrayLength - 1 - index) * eachByFps,
        };
    }

    if (from === STAGGER_CENTER) {
        const half = Math.trunc(arrayLength / 2);

        return (() => {
            if (index > half) {
                // From 0 half
                return {
                    index: index,
                    frame: (index - half) * eachByFps,
                };
            }

            if (index < half) {
                // From half to end half
                return oddCheck(arrayLength) === 0 && half - index === 1
                    ? {
                          index: index,
                          frame: 0,
                      } // Center with even array
                    : (() => {
                          return oddCheck(arrayLength) === 0
                              ? {
                                    index: index,
                                    frame: (half - index - 1) * eachByFps,
                                }
                              : {
                                    index: index,
                                    frame: (half - index) * eachByFps,
                                };
                      })();
            }

            return {
                index: index,
                frame: 0,
            }; // center item
        })();
    }

    if (from === STAGGER_EDGES) {
        const half = Math.trunc(arrayLength / 2);

        return (() => {
            if (index > half) {
                // From 0 half
                return {
                    index: index,
                    frame:
                        (arrayLength - half - 1 - (index - half)) * eachByFps,
                };
            }

            if (index < half) {
                // From half to end half
                return oddCheck(arrayLength) === 0 && half - index === 1
                    ? {
                          index: index,
                          frame: (half - 1) * eachByFps,
                      }
                    : (() => {
                          return oddCheck(arrayLength) === 0
                              ? {
                                    index: index,
                                    frame:
                                        (arrayLength - half - (half - index)) *
                                        eachByFps,
                                }
                              : {
                                    index: index,
                                    frame:
                                        (arrayLength -
                                            half -
                                            1 -
                                            (half - index)) *
                                        eachByFps, // default,
                                };
                      })();
            }

            return oddCheck(arrayLength)
                ? {
                      index: index,
                      frame: half * eachByFps, // default,
                  }
                : {
                      index: index,
                      frame: (half - 1) * eachByFps, // default,
                  }; // center item
        })();
    }

    if (from && checkType(Number, from)) {
        // Secure check from must be a value in array length

        // @ts-ignore
        const half = from >= arrayLength ? arrayLength - 1 : from;

        return (() => {
            // @ts-ignore
            if (index > half) {
                // From 0 half
                return {
                    index: index,
                    // @ts-ignore
                    frame: (index - half) * eachByFps,
                };
            }

            // @ts-ignore
            if (index < half) {
                // From half to end half
                return {
                    index: index,
                    // @ts-ignore
                    frame: (half - index) * eachByFps,
                };
            }

            return {
                index: index,
                frame: 0,
            };
        })();
    }

    return {
        index: 0,
        frame: 0,
    };
};

/**
 * Default grid direction is COL In case of ROW grid convert col to row, something like rotate the matrix
 *
 * @template {any[]} T
 * @param {T} arrayDefault
 * @param {import('./type.js').StaggerObject} stagger
 * @param {number} chunkSizeCol
 * @returns {T} Arr
 */
const getItemsByRow = (arrayDefault, stagger, chunkSizeCol) => {
    // Reorder main array if direction === row
    if (stagger.grid.direction === DIRECTION_ROW) {
        const chunkByCol = sliceIntoChunks(arrayDefault, chunkSizeCol);

        const colToRowArray = Array.from({ length: stagger.grid.col })
            .keys()
            // @ts-ignore
            .reduce((previous, _, index) => {
                return [...previous, ...arrayColumn(chunkByCol, index)];
            }, []);

        // @ts-ignore
        return [...colToRowArray].flat();
    }

    return arrayDefault;
};

/**
 * Slowest and fastest element: position in the array and frame.
 *
 * @param {import('./type.js').StaggerFrameIndexObject[]} items
 * @returns {{
 *     slowestStagger: import('./type.js').StaggerFrameIndexObject;
 *     fastestStagger: import('./type.js').StaggerFrameIndexObject;
 * }}
 */
const getSlowestAndFastest = (items) => {
    const positions = items.map(({ frame }, index) => ({ index, frame }));

    return {
        slowestStagger: positions.reduce((previous, current) =>
            current.frame > previous.frame ? current : previous
        ),
        fastestStagger: positions.reduce((previous, current) =>
            current.frame < previous.frame ? current : previous
        ),
    };
};

/**
 * @type {import('./type.js').SetStagger}
 */
export const getDefaultStagger = ({
    arrayDefault,
    arrayOnStop,
    stagger,
    slowestStagger,
    fastestStagger,
}) => {
    /**
     * If col/row is 1 use length of array, is used for default stagger without grid. With a value greater than 1
     * row/col logic is active
     */
    const chunkSizeCol =
        stagger?.grid?.col <= 1 ? arrayDefault.length : stagger.grid.col;
    const chunkSizeRow =
        stagger?.grid?.row <= 1 ? arrayDefault.length : stagger.grid.row;

    // main callback, an incomplete grid has cells without item: they keep the columns aligned, removed at the end.
    const itemByRow = getItemsByRow(arrayDefault, stagger, chunkSizeCol);
    const staggerArray = itemByRow.map((item) => {
        return item && item !== undefined ? item : { index: 0, frame: 0 };
    });

    // onComplete callback
    const itemCompleteByRow = getItemsByRow(arrayOnStop, stagger, chunkSizeCol);
    const staggerArrayOnComplete = itemCompleteByRow.map((item) => {
        return item && item !== undefined ? item : { index: 0, frame: 0 };
    });

    const chunksize =
        stagger.grid.direction === DIRECTION_ROW ? chunkSizeRow : chunkSizeCol;

    // get chunkes array
    const chunked = sliceIntoChunks(staggerArray, chunksize);
    const firstChunk = chunked[0];

    /**
     * Random frames must use the same fps-scaled each as the other `from` values.
     */
    const eachByFps = getEachByFps(stagger.each);

    // Get First row stagger
    for (const [i, item] of firstChunk.entries()) {
        const { index, frame } = getStaggerIndex(
            i,
            chunked[0].length,
            stagger,
            stagger.from === STAGGER_RANDOM
                ? getRandomChoice(firstChunk, eachByFps, i)
                : []
        );

        item.index = index;
        item.frame = frame;

        if (frame >= slowestStagger.frame)
            slowestStagger = {
                index,
                frame,
            };

        if (frame <= fastestStagger.frame)
            fastestStagger = {
                index,
                frame,
            };
    }

    // Set other chunk, copy from first [0]
    for (const chunkItem of chunked) {
        for (const [i, item] of chunkItem.entries()) {
            if (!item) {
                continue;
            }

            item.index = chunked[0][i].index;
            item.frame = chunked[0][i].frame;
        }
    }

    // Flat the chunked array
    const flatArray = chunked.flat();

    // set data to original (this.callback) array
    for (const [i, item] of flatArray.entries()) {
        staggerArray[i].index = item.index;
        staggerArray[i].frame = item.frame;

        // If there an OnCompelte callback
        if (staggerArrayOnComplete.length === 0) {
            continue;
        }

        staggerArrayOnComplete[i].index = item.index;
        staggerArrayOnComplete[i].frame = item.frame;
    }

    /**
     * Incomplete grid: remove the cells without item. The slowest and the fastest must be real items.
     */
    if (itemByRow.length > arrayDefault.length) {
        const staggerArrayFilled = staggerArray.filter((_, i) => itemByRow[i]);

        return {
            staggerArray: staggerArrayFilled,
            staggerArrayOnComplete: staggerArrayOnComplete.filter(
                (_, i) => itemCompleteByRow[i]
            ),
            ...getSlowestAndFastest(staggerArrayFilled),
        };
    }

    return {
        staggerArray,
        staggerArrayOnComplete,
        fastestStagger,
        slowestStagger,
    };
};
