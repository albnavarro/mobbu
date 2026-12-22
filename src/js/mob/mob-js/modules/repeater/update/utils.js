import { setRepeatAttribute } from '../../../parse/steps/utils';
import { setInvalidateRepeatContext } from '../../invalidate/action/set/set-invalidate-repeat-context';
import { queryAllFutureComponent } from '../../../query/query-all-future-component';
import { REPEAT_PROXI_FAIL } from './constant';
import { getRepeatProxi } from './get-proxi';

/**
 * - Add without key ( update step ).
 *
 * @param {object} params
 * @param {number} params.diff
 * @param {any} params.current
 * @param {number} params.previousLength
 * @param {string} params.state
 * @param {string} params.repeatId
 * @param {import('../type').RepeaterRender} params.render
 * @returns {HTMLElement[]}
 */
export const updateRepeaterWithoutKey = ({
    diff,
    current,
    previousLength,
    render,
    state,
    repeatId,
}) => {
    /**
     * Create placeholder component
     */
    const renderedDOM = Array.from({ length: diff })
        .keys()
        .map((_item, index) => {
            const initialValue = current?.[index + previousLength];
            const initialIndex = index + previousLength;

            const proxiObject = getRepeatProxi({
                observe: state,
                hasKey: false,
                index: initialIndex,
                repeatId,
            });

            /**
             * If proxi return false repeater is destroyed before proxi creation
             *
             * - Should skip item render
             */
            if (proxiObject?.['value'] === REPEAT_PROXI_FAIL) return;

            const rawRender = render({
                initialIndex,
                initialValue,
                current: proxiObject,
            });

            /**
             * - Get all child component once ( placeholders of the item render, not yet in the DOM ).
             * - The attributes are read by connectedCallback when the item is inserted.
             */
            const components = queryAllFutureComponent(rawRender, false).map(
                (element) => {
                    return new WeakRef(element);
                }
            );

            /**
             * - Set manually attribute for each component found with query.
             */
            setRepeatAttribute({
                components,
                current: initialValue,
                index: initialIndex,
                proxi: proxiObject,
                observe: state,
                repeatId,
                key: undefined,
            });

            /**
             * Invalidate inside the item: they re-render outside this render, give them the item context.
             */
            setInvalidateRepeatContext({
                element: rawRender,
                repeatContext: {
                    repeatId,
                    observe: state,
                    key: '',
                    current: proxiObject,
                },
            });

            /**
             * Remove fragment as soon as possible from GC. TODO Is really necessary ?
             */
            return rawRender;
        })
        .toArray();

    return renderedDOM.filter(
        (element) => element !== null && element !== undefined
    );
};

/**
 * - Add with key ( update step ).
 *
 * @param {object} params
 * @param {Record<string, any>} params.currentValue
 * @param {number} params.index
 * @param {string} params.state
 * @param {string} params.repeatId
 * @param {any} params.keyValue
 * @param {string | undefined} params.key
 * @param {import('../type').RepeaterRender} params.render
 * @returns {HTMLElement | undefined}
 */
export const updateRepeaterWithKey = ({
    currentValue,
    index,
    state,
    repeatId,
    key,
    keyValue,
    render,
}) => {
    const proxiObject = getRepeatProxi({
        observe: state,
        hasKey: true,
        key,
        keyValue,
        index,
        repeatId,
    });

    /**
     * If proxi return false repeater is destroyed before proxi creation
     *
     * - Should skip item render
     */
    if (proxiObject?.['value'] === REPEAT_PROXI_FAIL) return;

    /**
     * Here each userComponent:
     *
     * - Fire his constructor
     * - This step is fundamental to add repeater attribute to custom component.
     */
    const fragment = render({
        initialIndex: index,
        initialValue: currentValue,
        current: proxiObject,
    });

    /**
     * - Get all child component once ( placeholders of the item render, not yet in the DOM ).
     * - The attributes are read by connectedCallback when the item is inserted.
     */
    const components = queryAllFutureComponent(fragment, false).map(
        (element) => {
            return new WeakRef(element);
        }
    );

    /**
     * - Set manually attribute for each component found with query.
     */
    setRepeatAttribute({
        components,
        current: currentValue,
        index,
        proxi: proxiObject,
        observe: state,
        repeatId,
        key: keyValue,
    });

    /**
     * Invalidate inside the item: they re-render outside this render, give them the item context.
     */
    setInvalidateRepeatContext({
        element: fragment,
        repeatContext: {
            repeatId,
            observe: state,
            key: key ?? '',
            current: proxiObject,
        },
    });

    /**
     * Remove fragment as soon as possible from GC. TODO Is really necessary ?
     */
    return fragment;
};

/**
 * - First render step, ( directly from get-params-for-component.js )
 *
 * @param {object} params
 * @param {Record<string, any>[]} params.currentUnique
 * @param {import('../type').RepeaterRender} params.render
 * @param {string} params.observe
 * @param {string} params.repeatId
 * @param {string | undefined} params.key
 * @param {boolean} params.hasKey
 * @returns {HTMLElement[]}
 */
export const getRepeatInitialRender = ({
    currentUnique,
    render,
    observe,
    repeatId,
    key = '',
    hasKey,
}) => {
    /**
     * Render immediately first DOM
     */
    const renderedDOM = currentUnique.map((item, index) => {
        const proxiObject = getRepeatProxi({
            observe,
            hasKey,
            key,
            keyValue: hasKey ? item?.[key] : '',
            index,
            repeatId,
        });

        /**
         * If proxi return false repeater is destroyed before proxi creation
         *
         * - Should skip item render
         */
        if (proxiObject?.['value'] === REPEAT_PROXI_FAIL) return;

        const fragment = render({
            initialIndex: index,
            initialValue: item,
            current: proxiObject,
        });

        /**
         * - Get all child component once ( placeholders of the item render, not yet in the DOM ).
         * - The attributes are read by connectedCallback when the item is inserted.
         */
        const components = queryAllFutureComponent(fragment, false).map(
            (element) => {
                return new WeakRef(element);
            }
        );

        setRepeatAttribute({
            components,
            current: item,
            index,
            proxi: proxiObject,
            observe,
            repeatId,
            key: hasKey ? item?.[key] : '',
        });

        /**
         * Invalidate inside the item: they re-render outside this render, give them the item context.
         */
        setInvalidateRepeatContext({
            element: fragment,
            repeatContext: {
                repeatId,
                observe,
                key: hasKey ? key : '',
                current: proxiObject,
            },
        });

        /**
         * Remove fragment as soon as possible from GC. TODO Is really necessary ?
         */
        return fragment;
    });

    return renderedDOM.filter(
        (element) => element !== null && element !== undefined
    );
};
