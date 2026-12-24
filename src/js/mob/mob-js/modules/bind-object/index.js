import { MobDetectBindKey } from '../../../mob-core';
import { createContentBind } from '../bind-watcher';

/**
 * Collect all future module to initialize at the end of parse.
 *
 * - Modules will initialize in switchBindObjectMap
 *
 * @type {Map<string, import('./type').BindObjectToInitialize>}
 */
export const bindObjectToInitializeMap = new Map();

/**
 * Add all future module to initialize at the end of parse.
 *
 * @param {String} bindObjectId
 * @param {import('./type').BindObjectToInitialize} params
 */
export const addBindObjectToInitialize = (bindObjectId, params) => {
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
 * Explicit dependencies only: the reads of the other values are tracked on every draw.
 *
 * @param {import('./type').BindObjectValue[]} values
 * @returns {string[]}
 */
export const getBindObjectKeys = (values) =>
    values
        .map((item) => ('observe' in item ? item.observe : undefined))
        .filter((observe) => observe !== undefined)
        .map((observe) => MobDetectBindKey.extractkeyFromProp(observe));

/**
 * Return the rendered content.
 *
 * - `${() => proxi.label}`: the reads are tracked.
 * - `${{ value: () => proxi.label }}`: same as above.
 * - `${{ observe: 'label', value: () => proxi.label }}`: explicit, the reads are not tracked.
 *
 * @param {TemplateStringsArray} strings
 * @param {import('./type').BindObjectValue[]} values
 * @param {import('../bind-watcher/type').Track} [track]
 * @returns {string}
 */
export const renderBindObject = (strings, values, track = (fn) => fn()) =>
    strings.raw.reduce((accumulator, currentText, i) => {
        const item = values[i];
        if (!item) return accumulator + currentText;

        const read = 'value' in item ? item.value : item;
        const value = 'observe' in item ? read() : track(read);
        return accumulator + currentText + (value ?? '');
    }, '');

/**
 * At the end of parse delete web component and add data to real map
 *
 * - Is called from parseComponentsWhile.
 * - Event there is no component ( es repeater without component ) parse function is called by eg: repeater or invalidate.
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
        createContentBind({
            id: item.id,
            element: parentElement,
            observe: item.keys,
            render: item.render,
            initialRender: item.initialRender,
        });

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
