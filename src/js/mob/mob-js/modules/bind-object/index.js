import { MobCore, MobDetectBindKey } from '../../../mob-core';
import { watchById } from '../../component/action/watch';
import { invalidateTick } from '../../queque/tick-invalidate';
import { repeaterTick } from '../../queque/tick-repeater';
import { getInvalidateObservedByComponentid } from '../invalidate/action/get/get-invalidate-observed-by-component-id';
import { getRepeaterObservedByComponentid } from '../repeater/action/get/get-repeater-observed-by-component-id';

/**
 * Collect all future module to initialize at the end of parse.
 *
 * - Modules will initialize in switchBindObjectMap
 *
 * @type {Map<string, import('./type').BindObectToInitialize>}
 */
export const bindObjectToInitializeMap = new Map();

/**
 * Add all future module to initialize at the end of parse.
 *
 * @param {String} bindObjectId
 * @param {import('./type').BindObectToInitialize} params
 */
export const addBindObjectToInitialzie = (bindObjectId, params) => {
    bindObjectToInitializeMap.set(bindObjectId, params);
};

/**
 * Mappa usata dal webComponent per tracciare il parent element.
 *
 * @type {Map<Element, import('./type').BindObjectPlaceholder>}
 */
export const bindObjectPlaceholderMap = new Map();

/**
 * Funzione usata dal webComponent per passare l' host.
 *
 * @param {object} params
 * @param {Element} params.host
 * @param {string} params.componentId
 * @param {string} params.bindObjectId
 * @returns {void}
 */
export const addBindObjectPlaceholderMap = ({
    host,
    componentId,
    bindObjectId,
}) => {
    bindObjectPlaceholderMap.set(host, {
        componentId,
        bindObjectId,
    });
};

/**
 * Return state to observe
 *
 * - `value` key is used in case of explicit dependencies:
 * - If `observe` is missed but value is used module should track dependencies correctly.
 *
 * @param {any} values
 * @returns {string[]}
 */
export const getBindObjectKeys = (values) => {
    return values.map(
        (
            /** @type {{ observe?: string | (() => void); value: () => void } | (() => void)} */ item
        ) => {
            /**
             * Get explicit keys or auto ( with proxies ).
             */
            return 'observe' in item
                ? (() => {
                      return MobDetectBindKey.extractkeyFromProp(
                          /** @type{string|(() => any)} */ (item.observe)
                      );
                  })()
                : (() => {
                      MobDetectBindKey.initializeCurrentDependencies();
                      if ('value' in item) {
                          item?.value();
                      } else {
                          /** @type{() => void} */ (item)();
                      }

                      return MobDetectBindKey.getFirstCurrentDependencies();
                  })();
        }
    );
};

/**
 * Return the rendered content
 *
 * - `value` key is used in case of explicit dependencies:
 * - ${bindObject`my text: ${{ observe: 'data', value: () => current.value.label, }}.`}
 *
 * @param {TemplateStringsArray} strings
 * @param {any[]} values
 * @returns {string}
 */
export const renderBindObject = (strings, ...values) => {
    return strings.raw.reduce((accumulator, currentText, i) => {
        return values[i] != null && Object.hasOwn(values[i], 'value')
            ? accumulator + currentText + (values?.[i]?.value?.() ?? '')
            : accumulator + currentText + (values?.[i]?.() ?? '');
    }, '');
};

/**
 * At the end of parse delete web component and add data to real map
 *
 * - Is called from parseComponentsWhile.
 * - Event there is no component ( es repeater without camponent ) parse function is called by eg: repeater or invalidate.
 * - New map has componentId as key, so easy to destroy, one map for every bindText in component.
 * - We need end of parse to get real parent element ( slot/repeater/invalidate issue ).
 *
 * @returns {void}
 */
export const switchBindObjectMap = () => {
    for (const [placeholder, { bindObjectId }] of bindObjectPlaceholderMap) {
        /**
         * Individuiamo il div che sara da aggiornare.
         */
        let parentElement = placeholder.parentElement;
        if (!parentElement || !placeholder.isConnected) {
            bindObjectToInitializeMap.delete(bindObjectId);
            continue;
        }

        const item = bindObjectToInitializeMap.get(bindObjectId);
        if (!item) continue;

        bindObjectToInitializeMap.delete(bindObjectId);
        createBindObjectWatcher({ ...item, element: parentElement });

        // @ts-ignore
        placeholder?.removeCustomComponent?.();
        placeholder?.remove();
        parentElement = null;
    }

    /**
     * Clean placeHolder map && module to initialize Set.
     *
     * - Parse function is completed
     */
    bindObjectPlaceholderMap.clear();
};

/**
 * @type {import('./type').BindObjectWatcher}
 */
const createBindObjectWatcher = ({
    id,
    keys,
    render,
    element,
    initialRender,
}) => {
    /**
     * Watch props on change
     */
    let isWatchRunning = false;

    /**
    @type {WeakRef<HTMLElement> | null}
    */
    let ref = new WeakRef(element);

    /**
     * Merge keys with repater/invalidate key if scope component use it.
     *
     * - Need when dom element is inside repearter/invalidate
     * - Unsubscribe module when DOM element is removed
     * - Sure, track modulo outside repeater/invalidate too, but is a light overload.
     */
    const repeaterObserved = getRepeaterObservedByComponentid({ id });
    const invalidateObserved = getInvalidateObservedByComponentid({ id });

    const keysParsed = [
        ...new Set([...keys, ...repeaterObserved, ...invalidateObserved]),
    ];

    const onUpdate = async () => {
        /**
         * BindEffect/BindText/BindObject is scheduled after repeat/invalidate.
         *
         * - TODO: ebnable only for modulo inside repeater or invalidate ?
         * - Pros & cons ?
         */
        await repeaterTick();
        await invalidateTick();

        /**
         * Wait for all all props is settled.
         */
        if (isWatchRunning) return;
        isWatchRunning = true;

        MobCore.useNextLoop(() => {
            MobCore.useFrame(() => {
                /**
                 * - Unsubscribe module if element is disconnected from DOM or already garbage collected.
                 * - A collected element ( deref() undefined ) can never come back:
                 *   without this check its watchers would never be unsubscribed.
                 */
                if (!ref?.deref()?.isConnected) {
                    for (const fn of unsubScribeFunction) {
                        if (fn) fn();
                    }

                    unsubScribeFunction = [];
                    ref = null;
                }

                /**
                 * - Update DOM.
                 */
                if (ref?.deref() && ref.deref()?.isConnected) {
                    // @ts-ignore
                    ref.deref().textContent = '';
                    // @ts-ignore
                    ref.deref().insertAdjacentHTML('afterbegin', render());
                }

                isWatchRunning = false;
            });
        });
    };

    let unsubScribeFunction = keysParsed.map((state) => {
        return watchById(id, state, onUpdate);
    });

    /**
     * State changed between the first render and this initialization ( the watchers did not exist yet, e.g. bindObject
     * inside a repeater item rendered while the parse was running ): run the missed update.
     */
    if (render() !== initialRender) onUpdate();
};
