import { MobDetectBindKey } from '../../../../mob-core';
import { clamp } from '../../../utils';
import { getRepeaterInstancesCurrentData } from '../action/get/get-repeat-instances-map-current-data';
import { REPEAT_PROXI_FAIL, REPEAT_PROXI_INDEX } from './constant';

/**
 * Reactive state for repeat. Note: bindObject can run after 'item' is destroyed ( wekRef issue ). So clamp index value
 * with current array length. The item is not visible but can fire error.
 *
 * @param {object} params
 * @param {string} params.observe
 * @param {boolean} params.hasKey
 * @param {any} [params.keyValue]
 * @param {number} params.index
 * @param {string} params.repeatId
 * @returns {Record<string, any>}
 */
export const getRepeatProxi = ({
    observe,
    hasKey,
    keyValue = '',
    index,
    repeatId,
}) => {
    /**
     * Initial value.
     */
    const {
        alive,
        value: initialState,
        indexByKey: initialIndexByKey,
    } = getRepeaterInstancesCurrentData({
        repeatId,
    });

    /**
     * - Reference Repeat is destroyed before proxi invocation
     * - Return message for repeater, skip element creation
     */
    if (!alive) {
        return new Proxy(
            {},
            {
                get() {
                    return REPEAT_PROXI_FAIL;
                },
                set() {
                    return false;
                },
            }
        );
    }

    /**
     * Reference Repeat exist, go on
     */
    const startValue =
        initialState?.[
            hasKey ? (initialIndexByKey.get(keyValue) ?? -1) : index
        ];

    let currentValue = startValue;
    let lastValue = startValue;

    return new Proxy(
        {},
        {
            get(_, prop) {
                /**
                 * Autodetect dependencies
                 */
                MobDetectBindKey.setCurrentDependencies(observe);

                /**
                 * Use last updated state Proxi target should be not last value.
                 */
                const {
                    alive,
                    value: state,
                    indexByKey,
                } = getRepeaterInstancesCurrentData({
                    repeatId,
                });

                /**
                 * - Reference Repeat is destroyed before proxi invocation
                 * - Return message for repeater, skip element creation
                 */
                if (!alive) return REPEAT_PROXI_FAIL;

                const maxValue = Math.max(state?.length - 1, 0);

                /**
                 * With key: -1 if the item is no longer in the list.
                 */
                const currentIndex = hasKey
                    ? (indexByKey.get(keyValue) ?? -1)
                    : index;

                /**
                 * Return current.index
                 */
                if (prop === REPEAT_PROXI_INDEX)
                    return clamp(currentIndex, 0, maxValue);

                /**
                 * Return current.value ( default ). Prevent undefined, return last value fallback.
                 *
                 * - With key an item no longer in the list keeps its last value: no clamp, it would read another item.
                 */
                lastValue = currentValue ?? lastValue;
                currentValue =
                    state?.[hasKey ? currentIndex : clamp(index, 0, maxValue)];
                return currentValue ?? lastValue;
            },
            set() {
                /**
                 * Set action not allowed.
                 */
                return false;
            },
        }
    );
};
