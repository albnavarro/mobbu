import { MobCore, MobDetectBindKey } from '../../../mob-core';
import { watchById } from '../../component/action/watch';
import { ATTR_BIND_EFFECT, ATTR_BIND_EFFECT_INSTANCE } from '../../constant';
import { invalidateTick } from '../../queque/tick-invalidate';
import { repeaterTick } from '../../queque/tick-repeater';
import { getInvalidateObservedByComponentid } from '../invalidate/action/get/get-invalidate-observed-by-component-id';
import { getRepeaterObservedByComponentid } from '../repeater/action/get/get-repeater-observed-by-component-id';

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
 * @param {object} params
 * @param {Record<string, () => string>} params.toggleStyle
 * @param {Record<string, () => void>} params.toggleClass
 * @param {Record<string, () => void>} params.toggleAttribute
 * @returns {string[]}
 */
const getAutoBind = ({ toggleClass, toggleStyle, toggleAttribute }) => {
    MobDetectBindKey.initializeCurrentDependencies();
    for (const fn of Object.values(toggleStyle)) fn();
    for (const fn of Object.values(toggleClass)) fn();
    for (const fn of Object.values(toggleAttribute)) fn();
    return MobDetectBindKey.getCurrentDependencies();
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
        ({ observe, toggleClass, toggleStyle, toggleAttribute }) => {
            /**
             * Detect explicit or auto dependencies.
             */
            const observeParsed = observe
                ? getExplicitBind(observe)
                : getAutoBind({
                      toggleStyle: toggleStyle ?? { fake: () => '' },
                      toggleClass: toggleClass ?? { fake: () => {} },
                      toggleAttribute: toggleAttribute ?? { fake: () => {} },
                  });

            return {
                observe: observeParsed,
                toggleClass: toggleClass ?? {},
                toggleStyle: toggleStyle ?? {},
                toggleAttribute: toggleAttribute ?? {},
            };
        }
    );

    const item = {
        parentId: id,
        items: dataBindToArray,
    };

    const univoqueId = MobCore.getUnivoqueId();
    bindEffectMap.set(univoqueId, item);
    return univoqueId;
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
 * @param {WeakRef<HTMLElement> | null} params.ref
 * @param {Record<string, () => boolean> | undefined} params.data
 * @returns {void}
 */
const applyClass = ({ ref, data }) => {
    if (!data || !ref) return;

    for (const [className, fn] of Object.entries(data)) {
        if (!ref.deref()) continue;

        // @ts-ignore
        ref.deref().classList.toggle(className, fn?.());
    }
};

/**
 * @param {object} params
 * @param {WeakRef<HTMLElement> | null} params.ref
 * @param {Record<string, () => string>} params.data
 * @returns {void}
 */
const applyStyle = ({ ref, data }) => {
    if (!ref) return;

    for (const [styleName, fn] of Object.entries(data)) {
        if (!ref.deref()) continue;

        // @ts-ignore
        ref.deref().style[styleName] = fn?.() ?? '';
    }
};

/**
 * @param {object} params
 * @param {WeakRef<HTMLElement> | null} params.ref
 * @param {Record<string, () => string | boolean | null | undefined>} params.data
 * @returns {void}
 */
const applyAttribute = ({ ref, data }) => {
    if (!ref) return;

    for (const [attributeName, fn] of Object.entries(data)) {
        if (!ref.deref()) continue;
        const value = fn?.();

        /**
         * Special case like checked checkboxes attribute.
         */
        if (MobCore.checkType(Boolean, value)) {
            // @ts-ignore
            ref.deref()[attributeName] = value;
            continue;
        }

        /**
         * Default case.
         */
        if (!value) {
            // @ts-ignore
            ref.deref().removeAttribute(attributeName);
            continue;
        }

        // @ts-ignore
        ref.deref()?.setAttribute(attributeName, value);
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
    /**
    @type {WeakRef<HTMLElement> | null}
    */
    let ref = new WeakRef(element);

    const { parentId: id } = data;
    const { items } = data;

    let unsubScribeFunction = items.flatMap(
        ({ observe, toggleClass, toggleStyle, toggleAttribute }) => {
            /**
             * Watch props on change
             */
            let isWatchRunning = false;

            /**
             * Merge keys with repater/invalidate key if scope component use it.
             *
             * - Need when dom element is inside repearter/invalidate
             * - Unsubscribe module when DOM element is removed
             * - Sure, track modulo outside repeater/invalidate too, but is a light overload.
             */
            const repeaterObserved = getRepeaterObservedByComponentid({ id });
            const invalidateObserved = getInvalidateObservedByComponentid({
                id,
            });

            const observedParsed = [
                ...new Set([
                    ...observe,
                    ...repeaterObserved,
                    ...invalidateObserved,
                ]),
            ];

            return observedParsed.map((state) => {
                /**
                 * Initial class render
                 */
                if (toggleClass) {
                    MobCore.useFrame(() => {
                        applyClass({ ref, data: toggleClass });
                    });
                }

                /**
                 * Initial style render
                 */
                if (toggleStyle) {
                    MobCore.useFrame(() => {
                        applyStyle({ ref, data: toggleStyle });
                    });
                }

                /**
                 * Initial attribute render
                 */
                if (toggleAttribute) {
                    MobCore.useFrame(() => {
                        applyAttribute({ ref, data: toggleAttribute });
                    });
                }

                return watchById(id, state, async () => {
                    /**
                     * BindEffect/BindText/BindObject is scheduled after repeat/invalidate.
                     *
                     * - TODO: ebnable only for modulo inside repeater or invalidate ?
                     * - Pros & cons ?
                     */
                    await repeaterTick();
                    await invalidateTick();

                    /**
                     * Unsubscribe module if element is disconnected from DOM or already garbage collected.
                     *
                     * - A collected element ( deref() undefined ) can never come back:
                     *   without this check its watchers would never be unsubscribed.
                     */
                    if (!ref?.deref()?.isConnected) {
                        /**
                         * Unsubscribe all watcher attached to this ref
                         */
                        for (const fn of unsubScribeFunction) {
                            if (fn) fn();
                        }

                        unsubScribeFunction = [];
                        ref = null;
                        return;
                    }

                    /**
                     * Wait for all all props is settled.
                     */
                    if (isWatchRunning) return;
                    isWatchRunning = true;

                    MobCore.useNextLoop(() => {
                        MobCore.useFrame(() => {
                            if (toggleClass && ref?.deref()) {
                                applyClass({ ref, data: toggleClass });
                            }

                            if (toggleStyle && ref?.deref()) {
                                applyStyle({ ref, data: toggleStyle });
                            }

                            if (toggleAttribute && ref?.deref()) {
                                applyAttribute({ ref, data: toggleAttribute });
                            }

                            isWatchRunning = false;
                        });
                    });
                });
            });
        }
    );
};
