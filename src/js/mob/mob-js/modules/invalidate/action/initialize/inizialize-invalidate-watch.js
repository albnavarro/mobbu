// @ts-check

import { MobCore } from '../../../../../mob-core';
import {
    freezePropById,
    unFreezePropById,
} from '../../../../component/action/freeze';
import { clearNodeById } from '../../../../component/action/remove-and-destroy/clear-node-by-id';
import { QUEQUE_TYPE_INVALIDATE } from '../../../../constant';
import {
    MAIN_STORE_PARSER_ASYNC,
    PARSER_ASYNC_INVALIDATE,
} from '../../../../main-store/constant';
import {
    mainStore,
    resetMainStoreAsyncParser,
} from '../../../../main-store/main-store';
import {
    addMultipleDOMElement,
    setRepeatAttribute,
} from '../../../../parse/steps/utils';
import { queryAllFutureComponent } from '../../../../query/query-all-future-component';
import { REPATE_PROXI_FAIL } from '../../../repeater/update/constant';
import {
    getInvalidateRepeatContext,
    setInvalidateRepeatContext,
} from '../set/set-invalidate-repeat-context';
import { incrementTickQueuque } from '../../../../queque/tick';
import { incrementInvalidateTickQueuque } from '../../../../queque/tick-invalidate';
import { repeaterTick } from '../../../../queque/tick-repeater';
import { inizializeNestedRepeat } from '../../../repeater/action/initialize/inizialize-nested-repeat';
import { addInvalidateUnsubcribe } from '../set/set-invalidate-unsubcribe';
import { checkInvalidateExistence } from '../check-invalidate-existence';
import { getInvalidateParent } from '../get/get-invalidate-parent';
import { inizializeNestedInvalidate } from './inizialize-nested-invalidate';

/**
 * @param {object} params
 * @param {string[]} params.observe
 * @param {() => Promise<any>} params.beforeUpdate
 * @param {() => void} params.afterUpdate
 * @param {import('../../../../type').Watch<any>} params.watch
 * @param {string} params.id
 * @param {boolean | undefined} params.persistent
 * @param {string} params.invalidateId
 * @param {() => HTMLElement | HTMLElement[]} params.renderFunction
 * @param {string[]} [params.missedProps] - Observed props changed between the first render and the initialization.
 * @returns {Promise<any>}
 */
export const inizializeInvalidateWatch = async ({
    observe = [],
    beforeUpdate = () => Promise.resolve(),
    afterUpdate = () => {},
    watch,
    id,
    invalidateId,
    persistent = false,
    renderFunction,
    missedProps = [],
}) => {
    /**
     * Watch props on change
     */
    let isWatchRunning = false;

    /**
     * First access to the container: removes the `<mobjs-invalidate>` placeholder from the DOM and from the instance
     * ( side effect of getInvalidateParent ). Without it the placeholder stays in the DOM until the first update.
     */
    getInvalidateParent({ id: invalidateId });

    /**
     * Fire first callback The main parse is ended.
     */
    afterUpdate();

    /**
     * Update component
     */
    const onUpdate = (/** @type {string} */ state) => async () => {
        if (isWatchRunning) return;

        freezePropById({ id, prop: state });

        const invalidateParent = getInvalidateParent({
            id: invalidateId,
        });

        /**
         * Track queque.
         */
        const descrementQueue = incrementTickQueuque({
            state,
            componentId: id,
            moduleId: invalidateId,
            type: QUEQUE_TYPE_INVALIDATE,
        });

        const decrementInvalidateQueque = incrementInvalidateTickQueuque({
            state,
            componentId: id,
            invalidateId,
            type: QUEQUE_TYPE_INVALIDATE,
        });

        /**
         * Only way out of the update, used by every exit ( I9, I10 ): guard, freeze, queues.
         */
        const releaseUpdate = () => {
            isWatchRunning = false;
            unFreezePropById({ id, prop: state });
            descrementQueue();
            decrementInvalidateQueque();
        };

        /**
         * Update
         */
        isWatchRunning = true;
        MobCore.useNextLoop(async () => {
            if (!invalidateParent) {
                releaseUpdate();
                return;
            }

            await beforeUpdate();

            /**
             * Invalidate inside a repeater item: the render reads the item from the `current` proxi, that reads the
             * repeater data. Wait the repeaters still updating ( e.g. waiting their own `beforeUpdate` ), as the
             * bind modules do, or the render reads the previous data. The repeater queue never waits the
             * invalidate queue: no deadlock.
             */
            if (getInvalidateRepeatContext({ invalidateId })) {
                await repeaterTick();
            }

            /**
             * Waiting `beforeUpdate()` async function completed invalidate maybe destroyed
             */
            if (!checkInvalidateExistence({ invalidateId })) {
                releaseUpdate();
                return;
            }

            /**
             * Remove nested modules, old components and DOM (`clearNodeById`, I8).
             *
             * - Start from the scope, as the repeater does: the container is inside the scope element and the
             *   component tree follows the DOM, so every component in the container is a descendant of the scope.
             * - The container belongs to this invalidate: it is not destroyed (`includeContainer: false`).
             */
            clearNodeById({
                id,
                container: invalidateParent,
                includeContainer: false,
            });

            /**
             * Create new component.
             */

            const rendered = renderFunction();
            const elements = /** @type {HTMLElement[]} */ (
                MobCore.checkType(Array, rendered) ? rendered : [rendered]
            );

            /**
             * Invalidate inside a repeater item: the repeater gave the item context when the item was rendered.
             *
             * - Give the new components the repeater attributes, as the repeater render does. Value and index
             *   come from the `current` proxi of the item, always up to date.
             * - Give the same context to the invalidate created by this render ( nested invalidate ).
             * - Before the insertion: the placeholder reads the attributes in connectedCallback.
             */
            const repeatContext = getInvalidateRepeatContext({
                invalidateId,
            });

            const repeatValue = repeatContext?.current?.['value'];

            if (repeatContext && repeatValue !== REPATE_PROXI_FAIL) {
                const { repeatId, observe, key, current } = repeatContext;

                setRepeatAttribute({
                    components: elements.flatMap((element) =>
                        queryAllFutureComponent(element, false).map(
                            (component) => new WeakRef(component)
                        )
                    ),
                    current: repeatValue,
                    index: current['index'],
                    proxi: current,
                    observe,
                    repeatId,
                    key: key ? repeatValue?.[key] : undefined,
                });

                for (const element of elements) {
                    setInvalidateRepeatContext({ element, repeatContext });
                }
            }

            addMultipleDOMElement({
                elements,
                parent: invalidateParent,
                position: 'afterbegin',
            });

            /**
             * Parse new component.
             */
            mainStore.set(
                MAIN_STORE_PARSER_ASYNC,
                {
                    element: invalidateParent,
                    persistent,
                    source: PARSER_ASYNC_INVALIDATE,
                },
                { emit: false }
            );

            await mainStore.emitAsync(MAIN_STORE_PARSER_ASYNC);
            resetMainStoreAsyncParser();

            /**
             * Invalidate destroyed while its parse was waiting ( async component function inside the new content, an
             * outer module rebuilt the container ): release freeze and queues, nothing to initialize in the detached
             * container ( I15, INCOERENZA 78 ).
             */
            if (!checkInvalidateExistence({ invalidateId })) {
                releaseUpdate();
                return;
            }

            /**
             * Run new invalidate init function. The prop is still frozen and the update still in the queues: the
             * nested modules start from a stable state.
             */
            inizializeNestedInvalidate({ invalidateParent, id });
            inizializeNestedRepeat({ repeatParent: invalidateParent, id });

            releaseUpdate();

            afterUpdate();
        });
    };

    const unsubScribeArray = observe.map((state) =>
        watch(state, onUpdate(state))
    );

    addInvalidateUnsubcribe({
        invalidateId,
        unsubscribe: unsubScribeArray,
    });

    /**
     * Observed state changed between the first render and this initialization ( the watch did not exist yet, e.g.
     * invalidate created by a repeater render while its parse was running ): run the missed update. One rebuild
     * covers all the observed props.
     */
    if (missedProps.length > 0) onUpdate(missedProps[0])();
};
