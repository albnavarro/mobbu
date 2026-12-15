// @ts-check

import { MobCore } from '../../../../mob-core';
import {
    getRepeaterStateById,
    setRepeaterStateById,
} from '../../../component/action/repeater';
import {
    getElementById,
    getElementsGroupedByKey,
} from '../../../component/action/element';
import {
    freezePropById,
    unFreezePropById,
} from '../../../component/action/freeze';
import { removeAndDestroyById } from '../../../component/action/remove-and-destroy/remove-and-destroy-by-id';
import { clearNodeById } from '../../../component/action/remove-and-destroy/clear-node-by-id';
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
    getRepeatParent,
    removeRepeaterWebComponent,
} from '../action/get/get-repeater-parent';
import { inizializeNestedRepeat } from '../action/initialize/inizialize-nested-repeat';
import { setRepeaterNativeDOMChildren } from '../action/set/set-repeat-native-dom-children';
import { getRepeaterComponentChildren } from '../action/set/set-repeat-component-children';
import { checkRepeaterExistence } from '../action/check-repeater-existence';
import { setRepeaterInstancesCurrentData } from '../action/set/set-repeat-instances-map-current-data';
import { getUnivoqueByKey, listKeyExist } from '../utils';

/**
 * @param {import('../type').WatchList} param
 * @returns {() => void}
 */
export const watchRepeat = ({
    state = '',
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
     * @param {boolean} shouldRebuild - Destroy every item and render the whole list again, as `clean` does.
     */
    const onUpdate = async (current, previous, shouldRebuild) => {
        if (!MobCore.checkType(Array, current)) return;

        const repeaterParentElement = getRepeatParent({
            id: repeatId,
        });

        /**
         * Same repeater already updating: skip this start.
         *
         * - E.g. `emit` during the `beforeUpdate` of the running update ( the freeze blocks writes, not emit ).
         * - Check and registration happen together, before any await: a second start can never pass the check while the
         *   first one waits `beforeUpdate` ( INCOERENZA 69 ).
         * - The running update renders the current data. Its freeze and its queues are not touched here.
         */
        if (
            getActiveRepeater({
                id,
                state,
                container: repeaterParentElement,
            })
        )
            return;

        if (repeaterParentElement)
            addActiveRepeat({
                id,
                state,
                container: repeaterParentElement,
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
         * Avoid state mutation during list construction ( set, update, proxi ). Counted: another module observing the
         * same prop that ends first does not unfreeze it ( INCOERENZA 70 ).
         */
        freezePropById({ id, prop: state });

        /**
         * Appena lo stato cambia, nello stesso passo sincrono e prima di `beforeUpdate`, il repeat allinea i propri
         * dati: il DOM seguirá. Da qui in poi il proxi `current` di ogni item e `currentRepeaterState` di ogni
         * componente non leggono mai dati piú vecchi dello store, e sono sempre coerenti tra loro.
         *
         * - Un componente creato mentre questo update attende ( es. da un invalidate dentro un item ) applica
         *   `bindProps` con i dati attuali. Con i dati vecchi nessuno lo aggiornerebbe piú: lo stato non cambia di
         *   nuovo e i suoi watcher nascono dopo ( INCOERENZA 82 ).
         * - La prop é congelata: i dati non possono cambiare fino alla fine dell'update.
         * - Il DOM é ancora quello precedente: chi lo legge attende `repeaterTick`.
         *
         * `currentData` é la lista realmente renderizzata:
         *
         * - Con chiave: lo stato senza chiavi duplicate ( `getUnivoqueByKey`, resta la prima occorrenza ).
         * - Senza chiave ( o con item senza chiave ): lo stato cosí com'é.
         */
        const previousData = shouldRebuild ? [] : previous;
        const hasKey = listKeyExist({ current, previous: previousData, key });
        const currentData = hasKey
            ? getUnivoqueByKey({ data: current, key })
            : current;

        setRepeaterInstancesCurrentData({ repeatId, currentData });

        /**
         * Allineiamo `currentRepeaterState` ( current && index ) dei componenti giá presenti ai nuovi dati. Ogni
         * componente sa a quale item appartiene senza dipendere dagli altri:
         *
         * Con chiave ( key ):
         *
         * - Il componente conosce la chiave del proprio item ( attributo scritto dal render, `key` nel record ).
         * - L'indice dell'item é la sua posizione in `currentData`: la lista non ha chiavi duplicate.
         * - Limite noto: le chiavi devono essere uniche anche confrontate come stringhe ( 1 e '1' sono la stessa
         *   chiave per i componenti, che la ricevono da un attributo ). Vedi docs/data/mob-js/repeat.json.
         *
         * Senza chiave ( key ):
         *
         * - Gli item vengono solo aggiunti o tolti in coda: un componente conserva per sempre l'indice con cui é nato.
         * - Il valore é quello nella stessa posizione di `currentData`.
         *
         * I componenti degli item che stanno per essere rimossi non trovano il proprio item e restano come sono. I
         * componenti che nasceranno durante l'update leggono valore e indice dal proxi alla creazione ( INCOERENZA
         * 80 ): nascono giá allineati, anche dentro un item giá esistente ( INCOERENZA 81 ).
         *
         * Questo passo é fondamentale per:
         *
         * - Avere dati freschi in bindProps/bindEvents/delegateEvents quando non si usa il proxi.
         * - Individuare i componenti di ogni item ( `addWithoutKey` raggruppa per index ).
         */
        if (hasKey) {
            const getComponentsByKey = getElementsGroupedByKey({ repeatId });

            for (const [index, currentValue] of currentData.entries()) {
                const components = getComponentsByKey(currentValue?.[key]);

                for (const { id } of components) {
                    setRepeaterStateById({
                        id,
                        value: { current: currentValue, index },
                    });
                }
            }
        } else {
            const children = getRepeaterComponentChildren({ repeatId });

            for (const id of children) {
                const { index } = getRepeaterStateById({ id });
                const currentValue = currentData?.[index];
                if (!currentValue) continue;

                setRepeaterStateById({
                    id,
                    value: { current: currentValue, index },
                });
            }
        }

        /**
         * Only way out of the update, used by every exit ( I9, I10 ): guard, freeze, queues.
         */
        const releaseUpdate = () => {
            removeActiveRepeat({
                id,
                state,
                container: repeaterParentElement,
            });
            unFreezePropById({ id, prop: state });
            descrementQueue();
            descrementRepeaterQueue();
        };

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
            releaseUpdate();
            return;
        }

        /**
         * If clean ( or missed update ) destroy component inside repeater and clean refuse inside.
         */
        if (shouldRebuild) {
            for (const id of childrenBeforeUdateByRepeatId) {
                removeAndDestroyById({ id });
            }

            /**
             * Destroy nested modules and the components of the scope still inside the container, then the DOM
             * (`clearNodeById`, I8): components of nested repeat/invalidate are not children of the item components.
             * The container belongs to this repeat: it is not destroyed (`includeContainer: false`).
             */
            if (repeaterParentElement) {
                clearNodeById({
                    id,
                    container: repeaterParentElement,
                    includeContainer: false,
                });
            }
        }

        /**
         * Run add-with-key or add-without-key.
         */
        await updateRepeater({
            state,
            persistent,
            repeaterParentElement,
            current,
            previous: previousData,
            key,
            id,
            render,
            repeatId,
        });

        /**
         * Fire onComplete next tick;
         */
        MobCore.useNextLoop(async () => {
            /**
             * Repeater destroyed while its parse was waiting ( async component function inside the new items, an
             * outer module rebuilt the container ): release guard, freeze and queues, then stop ( I15, INCOERENZA 78 ).
             */
            const repeatExists = checkRepeaterExistence({ repeatId });

            /**
             * Execute afterUpdate function
             *
             * - Intentionally try/catch is omitted.
             * - In case of user error app should crash.
             */
            if (mainComponent && repeatExists) {
                afterUpdate();
            }

            /**
             * Release guard, freeze and queues only when all is quiet.
             *
             * - After `afterUpdate`: prevents consecutive, involuntary list updates from the callback.
             * - Only the observed prop is frozen, other component state is not affected.
             * - User should not update the repeater list in `afterUpdate`, it is dangerous.
             */
            releaseUpdate();

            if (!repeatExists) return;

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
             * Save the root node of every item: the next update uses it for the items without components.
             *
             * - Always, not only when the whole list has no components: the list can be mixed, and an invalidate
             *   inside an item can remove its components before the next update ( INCOERENZA 83 ).
             */
            setRepeaterNativeDOMChildren({ repeatId });
        });
    };

    const unsubscribe = watch(
        state,
        (/** @type {any[]} */ current, /** @type {any[]} */ previous) =>
            onUpdate(current, previous, clean)
    );

    /**
     * The observed state changed between the first render and this initialization ( the watch did not exist yet,
     * e.g. repeater created by the render of another module while its parse was waiting ): run the missed update.
     *
     * - As a rebuild, not as a diff: the items that would persist ( same key or same position ) were rendered with
     *   the old data, and their bind modules can not be notified, no state change will reach their watchers. With a
     *   new render every item reads the current data ( INCOERENZA 79 ).
     * - Same rule of invalidate: a missed update renders the content again.
     */
    if (missedUpdate)
        onUpdate(missedUpdate.current, missedUpdate.previous, true);

    return unsubscribe;
};
