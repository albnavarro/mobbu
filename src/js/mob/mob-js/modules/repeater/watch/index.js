// @ts-check

import { MobCore } from '../../../../mob-core';
import { setRepeaterStateById } from '../../../component/action/repeater';
import { getElementById } from '../../../component/action/element';
import {
    freezePropById,
    unFreezePropById,
} from '../../../component/action/freeze';
import { removeAndDestroyById } from '../../../component/action/remove-and-destroy/remove-and-destroy-by-id';
import { destroyComponentInsideNodeById } from '../../../component/action/remove-and-destroy/destroy-component-inside-node-by-id';
import { destroyNestedInvalidate } from '../../invalidate/action/remove/remove-nested-invalidate';
import { destroyNestedRepeat } from '../action/remove/remove-nested-repeat';
import { incrementTickQueuque } from '../../../queque/tick';
import { incrementRepeaterTickQueuque } from '../../../queque/tick-repeater';
import { QUEQUE_TYPE_REPEATER } from '../../../constant';
import {
    addActiveRepeat,
    getActiveRepeater,
    removeActiveRepeat,
} from '../active-repeater';
import { updateRepeater } from '../update';
import { inizializeNestedInvalidate } from '../../invalidate/action/initialize/inizialize-nested-invalidate';
import {
    chunkIdsByCurrentValue,
    getOrderedChunkByCurrentRepeatValue,
} from '../utils';
import {
    getRepeatParent,
    removeRepeaterWebComponent,
} from '../action/get/get-repeater-parent';
import { inizializeNestedRepeat } from '../action/initialize/inizialize-nested-repeat';
import { setRepeaterNativeDOMChildren } from '../action/set/set-repeat-native-dom-children';
import { getRepeaterComponentChildren } from '../action/set/set-repeat-component-children';
import { checkRepeaterExistence } from '../action/check-repeater-existence';

/**
 * @param {import('../type').WatchList} param
 * @returns {() => void}
 */
export const watchRepeat = ({
    state = '',
    setState,
    persistent = false,
    watch,
    clean = false,
    beforeUpdate,
    afterUpdate,
    key = '',
    id = '',
    repeatId = '',
    render,
    missedUpdate,
}) => {
    const mainComponent = getElementById({ id });

    /**
     * Nested component issue.
     *
     * - Started function not fire.
     * - Here we are sure that module is initialized.
     * - So remove webComponent as soon as possible;
     */
    removeRepeaterWebComponent({ id: repeatId });

    /**
     * Fire first callback The main parse is ended.
     *
     * - Intentionally try/catch is omitted.
     * - In case of user error app should crash.
     */
    afterUpdate();

    /**
     * Watcher is destroyed with the component tahu implement list repeater. repater works if data is an array ( is a
     * list so data must be an array )
     */
    /**
     * @param {any[]} current
     * @param {any[]} previous
     */
    const onUpdate = async (current, previous) => {
        if (!MobCore.checkType(Array, current)) return;

        const repeaterParentElement = getRepeatParent({
            id: repeatId,
        });

        /**
         * Add watcher to active queuqe operation.
         */
        const descrementQueue = incrementTickQueuque({
            state,
            componentId: id,
            moduleId: repeatId,
            type: QUEQUE_TYPE_REPEATER,
        });

        const descrementRepeaterQueue = incrementRepeaterTickQueuque({
            state,
            componentId: id,
            repeatId,
            type: QUEQUE_TYPE_REPEATER,
        });

        /**
         * Secure step 1. Avoid state mutation during list construction. Useful when list component is async.
         */
        freezePropById({ id, prop: state });

        /**
         * Secure step 2 ( if step 1 fail, but i don't think ). Check if the same repeat is running Id true, skip
         * and revert the new state to previous without fire watch So the data is consistent with dom
         */
        const repeatIsRunning = getActiveRepeater({
            id,
            state,
            container: repeaterParentElement,
        });

        if (repeatIsRunning) {
            /**
             * If repater is running: back to previous state without fire callback
             */
            unFreezePropById({ id, prop: state });
            setState(state, previous, { emit: false });

            /**
             * Remove watcher to active queuqe operation.
             */
            descrementQueue();
            descrementRepeaterQueue();
            return;
        }

        /**
         * Get current component inside repeater.
         */
        const childrenBeforeUdateByRepeatId = getRepeaterComponentChildren({
            repeatId,
        });

        /**
         * Run function before update.
         *
         * - Intentionally try/catch is omitted.
         * - In case of user error app should crash.
         */
        if (mainComponent) {
            await beforeUpdate();
        }

        /**
         * Waiting `beforeUpdate()` async function completed repeater maybe destroyed
         *
         * - Topically nested repeater issue.
         * - Should happen with nested repeater
         * - In this case skip all repeater update.
         * - Check if repeaterParentElement is still connected to the DOM too.
         */
        if (
            !checkRepeaterExistence({ repeatId }) ||
            !repeaterParentElement?.isConnected
        ) {
            /**
             * If repeater is destroyed unfreeze prop
             *
             * - In this case state should not be reverted.
             * - Here we check only repeater existence and exit if not.
             */
            unFreezePropById({ id, prop: state });

            /**
             * Remove watcher to active queuqe operation.
             */
            descrementQueue();
            descrementRepeaterQueue();
            return;
        }

        /**
         * If clean destroy component inside repeater and clean refuse inside.
         */
        if (clean) {
            for (const id of childrenBeforeUdateByRepeatId) {
                removeAndDestroyById({ id });
            }

            /**
             * Destroy nested modules and the components of the scope still inside the container: components of
             * nested repeat/invalidate are not children of the item components.
             */
            if (repeaterParentElement) {
                destroyNestedInvalidate({
                    id,
                    invalidateParent: repeaterParentElement,
                });
                destroyNestedRepeat({
                    id,
                    repeatParent: repeaterParentElement,
                });
                destroyComponentInsideNodeById({
                    id,
                    container: repeaterParentElement,
                });
            }

            if (repeaterParentElement) {
                /**
                 * Web component trick. Sure to delete host element.
                 */
                repeaterParentElement.textContent = '';
            }
        }

        /**
         * Set current active repeater in mainStore.
         */
        if (repeaterParentElement)
            addActiveRepeat({
                id,
                state,
                container: repeaterParentElement,
            });

        /**
         * Run add-with-key or add-without-key.
         */
        const currentUpdated = await updateRepeater({
            state,
            persistent,
            repeaterParentElement,
            current,
            previous: clean ? [] : previous,
            key,
            id,
            render,
            repeatId,
            currentChildren: clean ? [] : childrenBeforeUdateByRepeatId,
        });

        /**
         * Get new children after update.
         */
        const childrenFilteredByRepeatId = getRepeaterComponentChildren({
            repeatId,
        });

        /**
         * Use key ?
         */
        const hasKey = Boolean(key);

        /**
         * Raggruppiamo i componenti presenti nel return del repeat in gruppi.
         *
         * Con chiave ( key ):
         *
         * - I gruppo verranno riordinati nel prossimo step.
         *
         * Senza chive ( key ):
         *
         * - I componenti nuovi e persisitenti mantegono l'ordine definito in currentRepeaterState.index
         * - Non ci possono essere conflitti di index
         */
        const childrenChunkedByWrapper = chunkIdsByCurrentValue({
            children: childrenFilteredByRepeatId,
            previousChildren: childrenBeforeUdateByRepeatId,
            hasKey,
        });

        /**
         * Con chiave:
         *
         * Ordiniamo i gruppi di figli in base alla chiave prendendo come riferimento il set di dati aggiornato.
         *
         * - In questo caso il set di dati aggiornato sará currentUnivoque
         *
         * Senza chiave:
         *
         * - I componenti sono giá ordinati.
         */
        const chunkChildrenOrdered = hasKey
            ? [
                  ...getOrderedChunkByCurrentRepeatValue({
                      children: childrenChunkedByWrapper,
                      key,
                      data: currentUpdated,
                  }),
              ]
            : childrenChunkedByWrapper;

        /**
         * Creiamo una mappa che dato il valore della chiave restituisce l'index nell' array parsato.
         *
         * - La chiave della mappa é il valore di key
         * - Il valore l' index corrispondente.
         *
         * Tramite questa mappa possiamo recuperare con O(1) l' index per igni chiave quando utlizziamo una chiave
         *
         * { "key": "comp-1", "value": 0 } { "key": "comp-2", "value": 1 }
         */
        const keyToIndex = hasKey
            ? new Map(
                  currentUpdated.map((item, index) => [
                      String(item?.[key]),
                      index,
                  ])
              )
            : new Map();

        /**
         * Update persistent component current value.
         */
        for (const [index, childArray] of chunkChildrenOrdered.entries()) {
            const currentValue = currentUpdated?.[index];
            if (!currentValue) continue;

            /**
             * Find real index in original array ( currentUpdated )
             */
            const realIndex = hasKey
                ? (keyToIndex.get(String(currentValue?.[key])) ?? -1)
                : index;

            for (const id of childArray) {
                /**
                 * Update current repeater data ( index && current ) for each component.
                 *
                 * - This step is fundamental for:
                 * - Group repeater item in next repeater call.
                 * - Get fresch repeater data in utils like bindProps/bindEvent and so on if proxi is not used.
                 */
                setRepeaterStateById({
                    id,
                    value: { current: currentValue, index: realIndex },
                });
            }
        }

        /**
         * Fire onComplete next tick;
         */
        MobCore.useNextLoop(async () => {
            /**
             * Execute afterUpdate function
             *
             * - Intentionally try/catch is omitted.
             * - In case of user error app should crash.
             */
            if (mainComponent) {
                afterUpdate();
            }

            /**
             * Remove active repeater after all so avoid multiple fire on the same repeater while running.
             *
             * Use 2 frmae after onMount/Fyre dynamic timing.
             */
            removeActiveRepeat({
                id,
                state,
                container: repeaterParentElement,
            });

            /**
             * Unfreeze prop onnly when all is quiet
             *
             * Prevent overload error.
             *
             * Important:
             *
             * - Here freeze only watch state
             * - Unfreeze after fire afterUpdate to prevent consegutive, involontary list update
             * - Other component state is not affected.
             * - User should not update repeater list here, is dangeous.
             */
            unFreezePropById({ id, prop: state });

            /**
             * Remove watcher to active queuqe operation.
             */
            descrementQueue();
            descrementRepeaterQueue();

            /**
             * Initialize nested repeater/invalidate.
             */
            inizializeNestedInvalidate({
                invalidateParent: repeaterParentElement,
                id,
            });

            inizializeNestedRepeat({
                repeatParent: repeaterParentElement,
                id,
            });

            /**
             * If there is no component in repeater update repaaterMapChildren.
             *
             * - This utils is used only when repeat has no component inside.
             */
            if (chunkChildrenOrdered.length === 0) {
                setRepeaterNativeDOMChildren({ repeatId });
            }
        });
    };

    const unsubscribe = watch(state, onUpdate);

    /**
     * The observed state changed between the first render and this initialization ( the watch did not exist yet,
     * e.g. repeater created by the render of another repeater while its parse was running ): run the missed update.
     */
    if (missedUpdate) onUpdate(missedUpdate.current, missedUpdate.previous);

    return unsubscribe;
};
