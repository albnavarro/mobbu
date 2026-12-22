import { getUnivoqueId } from '../../utils/index.js';
import { debounceFunction } from '../debounce.js';

/**
 * @type {boolean}
 */
let isInitialized = false;

/**
 * @type {Map<String, import('./type.js').HandleResizeCallback>}
 */
const callbacks = new Map();

/**
 * @type {(() => void) & { cancel?: () => void }}
 */
let debounceFunctionReference = () => {};

/**
 * @type {number}
 */
let previousWindowHeight = 0;

/**
 * @type {number}
 */
let previousWindowWidth = 0;

/**
 * @returns {void}
 */
function handler() {
    /**
     * If there is no subscriber remove handler.
     */
    if (callbacks.size === 0) {
        globalThis.removeEventListener('resize', debounceFunctionReference);

        /**
         * Drop the pending debounce: it would fire on the callbacks of the next session (INCOERENZA 20,
         * test/docs/INCOERENZE.md).
         */
        debounceFunctionReference.cancel?.();

        isInitialized = false;
        return;
    }

    // Check there is a vertical resizer

    /**
     * @type {number}
     */
    const windowsHeight = globalThis.innerHeight;

    /**
     * @type {number}
     */
    const windowsWidth = globalThis.innerWidth;

    /**
     * @type {boolean}
     */
    const isVerticalResize = windowsHeight !== previousWindowHeight;

    /**
     * @type {boolean}
     */
    const isHorizontalResize = windowsWidth !== previousWindowWidth;

    /**
     * @type {number}
     */
    previousWindowHeight = windowsHeight;

    /**
     * @type {number}
     */
    previousWindowWidth = windowsWidth;

    // Prepare data to callback
    const resizeData = {
        scrollY: globalThis.scrollY,
        windowsHeight,
        windowsWidth,
        documentHeight: document.documentElement.scrollHeight,
        verticalResize: isVerticalResize,
        horizontalResize: isHorizontalResize,
    };

    // Fire end of resize
    for (const value of callbacks.values()) {
        value(resizeData);
    }
}

/**
 * Init - if listener is not initialized add it
 *
 * @returns {void}
 */
function init() {
    if (isInitialized) return;
    isInitialized = true;

    previousWindowHeight = globalThis.window.innerHeight;
    previousWindowWidth = globalThis.window.innerWidth;

    // Add debounce function to detect scroll end
    // @ts-ignore
    debounceFunctionReference = debounceFunction(() => handler());

    globalThis.addEventListener('resize', debounceFunctionReference, {
        passive: false,
    });
}

/**
 * Add callback on resize using a debounce function.
 *
 * @example
 *     ```javascript
 *     handleResize(
 *         ({
 *             documentHeight,
 *             horizontalResize,
 *             scrollY,
 *             verticalResize,
 *             windowsHeight,
 *             windowsWidth,
 *         }) => {
 *             // code
 *         }
 *     );
 *
 *     ```;
 *
 * @param {import('./type.js').HandleResizeCallback} cb - Callback function fired on resize.
 * @returns {() => void}
 */
const addCallback = (cb) => {
    if (globalThis.window === undefined) {
        return () => {};
    }

    const id = getUnivoqueId();
    callbacks.set(id, cb);
    init();

    return () => {
        callbacks.delete(id);

        if (!(isInitialized && callbacks.size === 0)) {
            return;
        }

        globalThis.removeEventListener('resize', debounceFunctionReference);

        /**
         * Drop the pending debounce: it would fire on the callbacks of the next session (INCOERENZA 20,
         * test/docs/INCOERENZE.md).
         */
        debounceFunctionReference.cancel?.();
        isInitialized = false;
    };
};

export const handleResize = addCallback;
