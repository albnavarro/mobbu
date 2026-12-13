import { MobCore, MobDetectBindKey } from '../../../mob-core';
import { getRepeaterStateById } from '../../component/action/repeater';
import { setDynamicPropsWatch } from '../../component/action/props';
import { setStateById } from '../../component/action/state/set-state-by-id';
import { getStateById } from '../../component/action/state/get-state-by-id';
import { watchById } from '../../component/action/watch';
import { incrementTickQueuque } from '../../queque/tick';
import { componentMap } from '../../component/component-map';
import { QUEQUE_TYPE_BINDPROPS } from '../../constant';
import { repeaterTick } from '../../queque/tick-repeater';
import { invalidateTick } from '../../queque/tick-invalidate';
import { bindComponentTobindId, bindPropsMap } from './bind-props-map';

/**
 * Store props and return a unique identifier
 *
 * @type {import('./type').SetBindProps} data
 */
export const setBindProps = (data) => {
    const hasProps = 'props' in data;

    if (!hasProps) {
        console.warn(`bindProps not valid`);
        return;
    }

    /**
     * Get explicit dependencies or get from `proxi.get()`
     */
    const stateToWatch = /** @type {string[] | undefined} */ (data?.observe)
        ? (() => {
              return /** @type{( string|( () => void ) )[]} */ (
                  data.observe
              ).map((item) => {
                  return MobDetectBindKey.extractkeyFromProp(item);
              });
          })()
        : (() => {
              MobDetectBindKey.initializeCurrentDependencies();
              if (MobCore.checkType(Function, data.props)) {
                  data.props({}, {}, 0);
              }
              return MobDetectBindKey.getCurrentDependencies();
          })();

    if (stateToWatch.length === 0) {
        console.warn(`bindProps not valid, no dependencies found`);
        return;
    }

    const dataUpdated = { ...data, observe: stateToWatch };

    /**
     * @type {string}
     */
    const id = MobCore.getUnivoqueId();
    bindPropsMap.set(id, {
        ...dataUpdated,
        componentId: '',
        propsId: id,
    });

    return id;
};

/**
 * Store props and return a unique identifier
 *
 * @param {object} obj
 * @param {string} obj.componentId
 * @param {string[]} obj.observedState
 * @param {(arg0: Record<string, any>, value: Record<string, any>, index: number) => object} obj.props
 * @param {string} obj.currentParentId
 * @param {boolean} obj.fireCallback
 * @returns {void}
 */
const updateBindProp = ({
    componentId,
    observedState,
    props,
    currentParentId,
    fireCallback,
}) => {
    if (!currentParentId) return;

    /**
     * Check id all bind props exist in parent state.
     */
    const parentState = getStateById(currentParentId);
    if (!parentState) return;

    const parentStateKeys = Object.keys(parentState);
    const bindArrayIsValid = observedState.every((state) =>
        parentStateKeys.includes(state)
    );

    if (!bindArrayIsValid) {
        console.warn(
            `bind props error: Some prop ${JSON.stringify(observedState)} doesn't exist`
        );
    }

    /**
     * If element is deleted from list don't update state.
     */
    const componentExist = componentMap.has(componentId);
    if (!componentExist) return;

    const currentRepeaterState = getRepeaterStateById({
        id: componentId,
    });

    /**
     * Create an object with parent state/prop that match child props.
     *
     * - This is used as alternative of proxies.
     */
    const childPropValues = Object.fromEntries(
        observedState.map((currentState) => [
            currentState,
            parentState[currentState],
        ])
    );

    /**
     * - Prepare child prop with current parent value.
     *
     * @type {Record<string, any>}
     */
    const newProps = props?.(
        childPropValues,
        currentRepeaterState.current,
        currentRepeaterState?.index
    );

    if (!newProps) return;

    for (const key in newProps) {
        setStateById(componentId, key, newProps[key], {
            emit: fireCallback,
        });
    }

    // for (const [key, value] of Object.entries(newProps)) {
    //     setStateById(componentId, key, value, { emit: fireCallback });
    // }
};

/**
 * Add componentId to dynamic props stored and initialize them.
 *
 * @param {object} obj
 * @param {string | undefined} obj.propsId
 * @param {string | undefined} [obj.repeatPropBind]
 * @param {string} obj.componentId
 * @returns {void}
 */
export const addCurrentIdToBindProps = ({
    propsId,
    repeatPropBind,
    componentId,
}) => {
    if (!propsId) return;

    /**
     * Value is added in setBindProps() function. here we just add componentId
     */
    const value = bindPropsMap.get(propsId);
    if (!value) return;

    bindPropsMap.set(propsId, { ...value, componentId });

    /**
     * Create a link for get propsId from component quickly in applyBindProps, n0 logic.
     */
    bindComponentTobindId.set(componentId, propsId);

    applyBindProps({
        componentId,
        repeatPropBind,
        inizilizeWatcher: false,
    });
};

/**
 * Update component state, if inizilizeWatcher === true add watcher to parent ( or specific component ) state.
 *
 * @param {object} obj
 * @param {string} obj.componentId
 * @param {string | undefined} [obj.repeatPropBind]
 * @param {boolean} obj.inizilizeWatcher
 * @returns {Promise<void>}
 */
export const applyBindProps = async ({
    componentId,
    repeatPropBind,
    inizilizeWatcher,
}) => {
    // Se inizilizeWatcher delete bindComponentTobindId
    const moduleId = bindComponentTobindId.get(componentId);
    if (!moduleId) return;

    /**
     * Last applyBindProps call delete support map
     */
    if (inizilizeWatcher) bindComponentTobindId.delete(componentId);

    /**
     * Get all dynamic prop by component id.
     */
    const dynamicProps = bindPropsMap.get(moduleId);

    /**
     * If not return.
     */
    if (!dynamicProps) return;

    /**
     * Cycle dynamicProps from component or from slot.
     */
    const { observe, props, parentId } = dynamicProps;

    /**
     * Merge watch state inside a repeater with bind array.
     */
    const observeParsed =
        repeatPropBind &&
        repeatPropBind?.length > 0 &&
        !observe.includes(repeatPropBind)
            ? [...observe, repeatPropBind]
            : [...observe];

    /**
     * Update component props with parent values before onMounted() callback
     */
    if (!inizilizeWatcher) {
        const parentState = getStateById(parentId ?? '');
        bindPropsMap.set(moduleId, {
            ...dynamicProps,
            initialState: observeParsed.map((state) => parentState?.[state]),
        });

        updateBindProp({
            componentId,
            observedState: observeParsed,
            props,
            currentParentId: parentId ?? '',
            fireCallback: false,
        });

        return;
    }

    /**
     * Watch props on change
     */
    let isWatchRunning = false;

    /**
     * @param {string} state
     */
    const onUpdate = (state) => async () => {
        /**
         * Add watcher to active queuqe operation.
         *
         * - Registered before waiting repeater/invalidate: while this watcher waits, the main queue must not look
         *   empty, otherwise `tick()` resolves with the bindProps cascade still pending ( child repeat/invalidate
         *   and nested bindProps ).
         * - RepeaterTick/invalidateTick use their own queue, so there is no deadlock with the main queue.
         */
        const decrementQueue = incrementTickQueuque({
            state,
            componentId,
            moduleId: '',
            type: QUEQUE_TYPE_BINDPROPS,
        });

        /**
         * Fire bindProps after repeater.
         */
        await repeaterTick();
        await invalidateTick();

        /**
         * Wait for all all props is settled.
         */
        if (isWatchRunning) {
            decrementQueue();
            return;
        }

        /**
         * Fire watch only once if multiple props change. Wait the end of current block.
         */
        isWatchRunning = true;
        MobCore.useNextLoop(() => {
            updateBindProp({
                componentId,
                observedState: observeParsed,
                props,
                currentParentId: parentId ?? '',
                fireCallback: true,
            });

            isWatchRunning = false;

            /**
             * Remove watcher to active queuqe operation.
             */
            decrementQueue();
        });
    };

    const unWatchArray = observeParsed.map((/** @type {string} */ state) =>
        watchById(parentId, state, onUpdate(state))
    );

    /**
     * Parent state changed between the first apply and this initialization ( the watchers did not exist yet, e.g.
     * component inside a repeater item rendered while the parse was running ): run the missed update.
     */
    const { initialState } = dynamicProps;
    const parentState = getStateById(parentId ?? '');
    const missedState = initialState
        ? observeParsed.find(
              (state, index) => parentState?.[state] !== initialState[index]
          )
        : undefined;

    if (missedState) onUpdate(missedState)();

    /**
     * Add unwatch function to store. So we lounch them on destroy.
     */
    setDynamicPropsWatch({
        id: componentId,
        unWatchArray: unWatchArray.filter((item) => item !== undefined),
    });

    /**
     * Remove current dynamic prop from store.
     */

    /**
     * If all watcher ( from component or from slot ) is initialized deleter all reference from store
     */
    if (!inizilizeWatcher) return;

    /**
     * Collect keys to delete
     */
    const keysToDelete = [];

    for (const [key, value] of bindPropsMap) {
        const { componentId: currentComponentId } = value;
        if (currentComponentId === componentId) {
            /**
             * Collect keys to delete
             */
            keysToDelete.push(key);
        }
    }

    /**
     * Delete keys
     */
    for (const key of keysToDelete) {
        bindPropsMap.delete(key);
    }
};

/**
 * Delete all refs of events. If slot in unused and a propsFromStore is unused remain in store So when active parser
 * counter is equal 0 ( no parser is running ) remove all reference
 *
 * @returns {void}
 */
export const removeOrphansBindProps = () => {
    bindPropsMap.clear();
    bindComponentTobindId.clear();
};
