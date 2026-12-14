// @ts-check

import { MobCore } from '../../../../../mob-core';
import {
    freezePropById,
    unFreezePropById,
} from '../../../../component/action/freeze';
import { destroyComponentInsideNodeById } from '../../../../component/action/remove-and-destroy/destroy-component-inside-node-by-id';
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
import { destroyNestedRepeat } from '../../../repeater/action/remove/remove-nested-repeat';
import { inizializeNestedRepeat } from '../../../repeater/action/initialize/inizialize-nested-repeat';
import { addInvalidateUnsubcribe } from '../set/set-invalidate-unsubcribe';
import { checkInvalidateExistence } from '../check-invalidate-existence';
import { destroyNestedInvalidate } from '../remove/remove-nested-invalidate';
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
     * First access to the container: removes the `<mobjs-invalidate>` placeholder and its `invalidateIdHostMap` entry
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
         * Update
         */
        isWatchRunning = true;
        MobCore.useNextLoop(async () => {
            if (!invalidateParent) {
                unFreezePropById({ id, prop: state });
                descrementQueue();
                decrementInvalidateQueque();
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
                unFreezePropById({ id, prop: state });
                descrementQueue();
                decrementInvalidateQueque();
                return;
            }

            /**
             * Remove child invalidate of this invalidate.
             */
            destroyNestedInvalidate({ id, invalidateParent });
            destroyNestedRepeat({ id, repeatParent: invalidateParent });

            /**
             * Remove old component.
             *
             * - Start from the scope, as the repeater does: the container is inside the scope element and the
             *   component tree follows the DOM, so every component in the container is a descendant of the scope.
             */
            destroyComponentInsideNodeById({
                id,
                container: invalidateParent,
            });

            /**
             * Create new component.
             */
            invalidateParent.textContent = '';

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

            isWatchRunning = false;
            descrementQueue();
            decrementInvalidateQueque();

            /**
             * Run new invalidate init function
             */
            inizializeNestedInvalidate({ invalidateParent, id });
            inizializeNestedRepeat({ repeatParent: invalidateParent, id });

            unFreezePropById({ id, prop: state });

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
