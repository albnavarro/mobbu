import { removeCurrentIdToBindProps } from '../../../modules/bind-props/remove-current-id-to-bind-props';
import { removeInvalidateId } from '../../../modules/invalidate/action/remove/remove-invalidate-id';
import { removeRepeaterId } from '../../../modules/repeater/action/remove/remove-repeater-id';
import { componentMap } from '../../component-map';
import { removeItselfFromParent } from './remove-itself-from-parent';
import { removeRepeaterComponentChildren } from '../../../modules/repeater/action/set/set-repeat-component-children';
import { removeIdFromInstanceMap } from '../../instance-map';
import { removeNonPersisitentComponent } from './cancellable-component/remove-persisitent-component';
import { removeOnMountCallbackReference } from '../../../modules/on-mount';

/**
 * Remove component to store and destroy it.
 *
 * @param {object} obj
 * @param {string} obj.id
 * @returns {void}
 */
export const removeAndDestroyById = ({ id = '' }) => {
    if (!id || id === '') return;

    const instanceValue = componentMap.get(id);
    if (!instanceValue) return;

    const {
        parentId,
        componentName,
        child,
        element,
        state,
        destroy,
        parentPropsWatcher,
        componentRepeatId,
        instanceName,
        persistent,
        bindEventsHandlers,
    } = instanceValue;

    /**
     * Force remove event added with bindEvents.
     *
     * - In case element is not collected by GC ( closure and so on )
     */
    if (bindEventsHandlers)
        for (const { eventName, handler } of bindEventsHandlers) {
            element.removeEventListener(eventName, handler);
        }

    /**
     * - `Freeze` children before destroy
     * - Come prima cosa disattiviamo i watcher usati dai figli
     * - Unsubscribe component binding.
     */
    if (parentPropsWatcher) for (const unwatch of parentPropsWatcher) unwatch();

    /**
     * Destroy children.
     */
    const flatChildren = Object.values(child ?? {}).flat();
    for (const childId of flatChildren) {
        try {
            removeAndDestroyById({ id: childId });
        } catch (error) {
            console.warn(error);
        }
    }

    /**
     * Remove itself from parent.
     */
    removeItselfFromParent({ id, parentId, componentName });

    /**
     * Destroy
     *
     * - Fire destroy before state/component cleanUp
     * - Refs should be used in this callback in special case ( eg. remove input manually to cleanUp GC better ).
     * - If destroy fire an exception app crash, at now is right, app must crash if callback is used wrong.
     */
    try {
        destroy?.();
    } catch (error) {
        console.error(
            `[MobJs] destroy callback error for ${componentName}:${id}:`,
            error
        );
    }

    state.destroy();

    /**
     * Clean all invalidate reference
     */
    removeInvalidateId({ id });
    removeRepeaterId({ id });

    /**
     * Remove id component from repeaterPlaceholderMap.
     */
    if (componentRepeatId && componentRepeatId.length > 0) {
        removeRepeaterComponentChildren({
            componentId: id,
            repeatId: componentRepeatId,
        });
    }

    /**
     * Remove id component from instanceMap.
     */
    if (instanceName && instanceName.length > 0) {
        removeIdFromInstanceMap({ instanceName, id });
    }

    /**
     * Remove id from nonPersisitentComponentSet
     */
    if (!persistent) {
        removeNonPersisitentComponent(id);
    }

    /**
     * Secure check: remove orphas reference from mainStore
     */
    removeCurrentIdToBindProps({ componentId: id });

    /**
     * Componente distrutto prima della fine del suo parse: la callback di onMount non è mai stata consumata
     * (INCOERENZA 73).
     */
    removeOnMountCallbackReference({ id });

    /**
     * Remove component from dom
     */
    // @ts-ignore
    element?.removeCustomComponent?.();
    element?.remove();

    /**
     * Detach component.
     *
     * - Remove inner reference ( esplicit mark for CG ).
     * - Handler ref added to element node.
     * - Detach component from map.
     */
    instanceValue.bindEventsHandlers = [];

    // @ts-ignore
    instanceValue.methods = null;

    // @ts-ignore
    instanceValue.refs = null;

    // @ts-ignore
    instanceValue.repeaterInnerWrap = null;

    // @ts-ignore
    instanceValue.element = null;

    // @ts-ignore
    instanceValue.currentRepeaterState = null;

    // @ts-ignore
    instanceValue.state = null;

    componentMap.delete(id);
};
