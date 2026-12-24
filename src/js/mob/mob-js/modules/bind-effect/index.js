import { MobCore, MobDetectBindKey } from '../../../mob-core';
import { ATTR_BIND_EFFECT, ATTR_BIND_EFFECT_INSTANCE } from '../../constant';
import { createBindWatcher } from '../bind-watcher';

/**
@type {import('./type').BindEffectMap}
*/
export const bindEffectMap = new Map();

/**
 * @param {string | string[] | (() => void) | (() => void)[]} observe
 * @returns {string[]}
 */
const getExplicitBind = (observe) => {
    const observeArray = MobCore.checkType(Array, observe)
        ? observe
        : [observe];

    // @ts-expect-error bindArray is forced to be an array.
    return observeArray.map((item) => {
        return MobDetectBindKey.extractkeyFromProp(item);
    });
};

/**
 * Save bindClass data in temporary map
 *
 * @type {import('./type').BindEffectSet}
 */
export const setBindEffect = ({ data, id }) => {
    /**
    @type {import('./type').BindEffectObject<any>[]}
    */
    const dataToArray = MobCore.checkType(Array, data) ? data : [data];

    const dataBindToArray = dataToArray.map(
        ({ observe, toggleClass, toggleStyle, toggleAttribute }) => ({
            /**
             * Explicit dependencies. Undefined: the reads are tracked on every draw.
             */
            observe: observe ? getExplicitBind(observe) : undefined,
            toggleClass: toggleClass ?? {},
            toggleStyle: toggleStyle ?? {},
            toggleAttribute: toggleAttribute ?? {},
        })
    );

    const item = {
        parentId: id,
        items: dataBindToArray,
    };

    const uniqueId = MobCore.getUniqueId();
    bindEffectMap.set(uniqueId, item);
    return uniqueId;
};

/**
 * Get data from map at the end of parse.
 *
 * - Is applied only in native DOM element ( no component )
 * - Is called from parseComponentsWhile.
 *
 * @param {HTMLElement} element
 * @returns {void}
 */
export const applyBindEffect = (element) => {
    const occurrences = /** @type {HTMLElement[]} */ ([
        ...element.querySelectorAll(`[${CSS.escape(ATTR_BIND_EFFECT)}]`),
    ]);

    /**
     * TODO: Check that target don't is garbage collected.
     */
    for (const target of occurrences) {
        const id = target.getAttribute(ATTR_BIND_EFFECT);
        if (!id) continue;

        const data = bindEffectMap.get(id);
        if (!data) continue;

        target.removeAttribute(ATTR_BIND_EFFECT);
        watchBindEffect({ data, element: target });
        bindEffectMap.delete(id);
    }
};

/**
 * Apply bindEffect from component instance
 *
 * - Is called from parseComponentsWhile.
 * - When placeholder instance has ATTR_BIND_EFFECT_INSTANCE
 *
 * @param {object} params
 * @param {string} params.moduleId
 * @param {HTMLElement | import('../../web-component/type').UserComponent | undefined} params.target
 * @returns {void}
 */
export const applyBindEffectFromComponent = ({ moduleId, target }) => {
    const data = bindEffectMap.get(moduleId);
    if (!data || !target) return;

    target.removeAttribute(ATTR_BIND_EFFECT_INSTANCE);
    watchBindEffect({ data, element: target });
    bindEffectMap.delete(moduleId);
};

/**
 * @param {object} params
 * @param {HTMLElement} params.element
 * @param {Record<string, () => boolean>} params.data
 * @returns {void}
 */
const applyClass = ({ element, data }) => {
    for (const [className, fn] of Object.entries(data)) {
        element.classList.toggle(className, fn?.());
    }
};

/**
 * @param {object} params
 * @param {HTMLElement} params.element
 * @param {Record<string, () => string>} params.data
 * @returns {void}
 */
const applyStyle = ({ element, data }) => {
    for (const [styleName, fn] of Object.entries(data)) {
        // @ts-ignore
        element.style[styleName] = fn?.() ?? '';
    }
};

/**
 * @param {object} params
 * @param {HTMLElement} params.element
 * @param {Record<string, () => string | boolean | null | undefined>} params.data
 * @returns {void}
 */
const applyAttribute = ({ element, data }) => {
    for (const [attributeName, fn] of Object.entries(data)) {
        const value = fn?.();

        /**
         * Special case like checked checkboxes attribute.
         */
        if (MobCore.checkType(Boolean, value)) {
            // @ts-ignore
            element[attributeName] = value;
            continue;
        }

        /**
         * Default case.
         */
        if (!value) {
            element.removeAttribute(attributeName);
            continue;
        }

        element.setAttribute(attributeName, /** @type {string} */ (value));
    }
};

/**
 * Apply watcher.
 *
 * @param {object} params
 * @param {import('./type').BindEffectMapValue} params.data
 * @param {HTMLElement} params.element
 * @returns {void}
 */
const watchBindEffect = ({ data, element }) => {
    const { parentId: id, items } = data;

    for (const item of items) {
        const { observe, toggleClass, toggleStyle, toggleAttribute } = item;

        /**
         * @param {HTMLElement} node
         * @returns {void}
         */
        const apply = (node) => {
            applyClass({ element: node, data: toggleClass });
            applyStyle({ element: node, data: toggleStyle });
            applyAttribute({ element: node, data: toggleAttribute });
        };

        /**
         * @type {import('../bind-watcher/type').BindDraw}
         */
        const draw = (node, track) => {
            if (observe) apply(node);
            else track(() => apply(node));
        };

        const { firstDraw } = createBindWatcher({
            id,
            element,
            observe: observe ?? [],
            draw,
        });

        firstDraw();
    }
};
