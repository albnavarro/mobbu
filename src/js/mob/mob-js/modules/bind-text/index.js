import { getStateById } from '../../component/action/state/get-state-by-id';
import { createContentBind } from '../bind-watcher';

/**
 * Collect all future module to initialize at the end of parse.
 *
 * - Modules will initialize in switchBindTextMap
 *
 * @type {Map<string, import('./type').BindTextToInitialize>}
 */
export const bindTextToInitializeMap = new Map();

/**
 * Add all future module to initialize at the end of parse.
 *
 * @param {String} bindTextId
 * @param {import('./type').BindTextToInitialize} params
 */
export const addBindTextToInitialize = (bindTextId, params) => {
    bindTextToInitializeMap.set(bindTextId, params);
};

/**
 * Mappa usata dal webComponent per tracciare il parent element.
 *
 * @type {Map<Element, import('./type').BindTextPlaceholder>}
 */
export const bindTextPlaceholderMap = new Map();

/**
 * Funzione usata dal webComponent per passare l' host.
 *
 * @param {object} params
 * @param {Element} params.host
 * @param {string} params.componentId
 * @param {string} params.bindTextId
 * @returns {void}
 */
export const addBindTextPlaceholderMap = ({
    host,
    componentId,
    bindTextId,
}) => {
    bindTextPlaceholderMap.set(host, {
        componentId,
        bindTextId,
    });
};

/**
 * Check if there is square brackets in a string with value eg. [0]
 *
 * @param {string} value
 * @returns {RegExpMatchArray | null}
 */
const arrayValuesFromProp = (value) => value.match(/(?<=\[).+?(?=])/g);

/**
 * Split string until first square [ and return string before [
 *
 * @param {string} value
 * @returns {string}
 */
const splitPropUntilSquare = (value) => value.split('[', 1)?.[0];

/**
 * @param {object} params
 * @param {{ [x: string]: any }} params.previous
 * @param {string} params.current
 * @returns {any[]}
 */
const parsePropValue = ({ previous, current }) => {
    const arrayValues = arrayValuesFromProp(current);
    const isArray = arrayValues && arrayValues?.length > 0;

    return isArray
        ? arrayValues.reduce(
              (accumulator, currentProp) => accumulator?.[currentProp],
              previous[splitPropUntilSquare(current)]
          )
        : previous?.[current];
};

/**
 * @param {string} id - ComponentId
 * @param {TemplateStringsArray} strings
 * @param {any[]} values
 * @returns {string}
 */
export const renderBindText = (id, strings, ...values) => {
    const props = getStateById(id);

    const states = values.map((prop) => {
        /**
         * Get value if prop is: bindText`${'obj.prop1.prop2'}`
         */
        const propsToArray = prop.split('.');
        return propsToArray.reduce(
            (
                /** @type {{ [x: string]: any }} */ previous,
                /** @type {string} */ current
            ) => {
                /**
                 * Return prop value or array value
                 */
                const finalPropValue = parsePropValue({ previous, current });
                return finalPropValue ?? previous;
            },
            props
        );
    });

    return strings.raw.reduce(
        (accumulator, currentText, i) =>
            accumulator + currentText + (states?.[i] ?? ''),
        ''
    );
};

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
export const switchBindTextMap = () => {
    for (const [placeholder, { bindTextId }] of bindTextPlaceholderMap) {
        /**
         * Individuiamo il div che sara da aggiornare.
         */
        let parentElement = placeholder.parentElement;
        if (!parentElement || !placeholder.isConnected) {
            bindTextToInitializeMap.delete(bindTextId);
            continue;
        }

        const item = bindTextToInitializeMap.get(bindTextId);
        if (!item) continue;

        bindTextToInitializeMap.delete(bindTextId);
        createContentBind({
            id: item.id,
            element: parentElement,

            /**
             * Watch the first prop: `myProps.prop1.prop2` and `myProps[0]` => `myProps`
             */
            observe: item.props.map((prop) =>
                splitPropUntilSquare(prop.split('.', 1)[0])
            ),
            render: item.render,
            initialRender: item.initialRender,
        });

        // @ts-ignore
        placeholder?.removeCustomComponent?.();
        placeholder?.remove();
        parentElement = null;
    }

    /**
     * Clean placeHolder map
     *
     * - Parse function is completed
     */
    bindTextPlaceholderMap.clear();
};

/**
 * Utils.
 *
 * @returns {number}
 */
export const getBindTextPlaceholderSize = () => bindTextPlaceholderMap.size;
