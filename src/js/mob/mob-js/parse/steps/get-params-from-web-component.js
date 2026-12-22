import { getComponentRepeaterState } from '../../modules/repeater/repeater-value';
import { getPropsFromParent } from '../../modules/static-props';
import { filterExportableStateFromObject } from '../../component/action/state/export-state';
import { getParentIdFromWeakElementMap } from '../../component/action/parent';

/**
 * Create base DOM component from component tag.
 *
 * @param {object} obj
 * @param {import('../../web-component/type').UserComponent} obj.element
 * @returns {import('./type').ComponentData}
 */
export const getParamsFromPlaceholder = ({ element }) => {
    const id = element.getId();
    const instanceName = element.getInstanceName();

    /**
     * First choice is parentId passed directly in webComponent Second choice is parentId passed to initParseWatcher (
     * renderComponent: render component runtime ).
     *
     * After first level of Node will render, all children has the right parentID: `addParentIdToFutureComponent({
     * element: newElement, id });`
     *
     * So after first level of node tree parentIdFromWebComponent always win.
     */
    const parentId = getParentIdFromWeakElementMap({ element }) ?? '';
    const propsId = element.getStaticPropsId() ?? '';
    const dynamicPropsId = element.getDynamicPropsid() ?? '';
    const bindEventsId = element.getBindEventsId() ?? '';
    const currentRepeaterValueId = element.getRepeatValue() ?? '';
    const componentRepeatId = element.getComponentRepeatId() ?? '';
    const key = element.getCurrentKey() ?? '';
    const componentName = element.getComponentName() ?? '';
    const cleanProsId = propsId?.split(' ').join('') ?? '';
    const propsFromParent = getPropsFromParent(cleanProsId);
    const baseProps = { ...element.dataset };
    const repeatPropBind = element.getRepeaterPropBind() ?? '';
    const bindEffectInstanceId = element.getBindEffectInstance() ?? '';
    const currentRepeatValue = getComponentRepeaterState(
        currentRepeaterValueId
    );

    return {
        element,
        props: {
            ...filterExportableStateFromObject({
                componentName,
                currentProps: baseProps,
            }),
            ...filterExportableStateFromObject({
                componentName,
                currentProps: propsFromParent,
            }),
        },
        id,
        componentName,
        instanceName,
        key,
        dynamicPropsId,
        repeatPropBind,
        bindEffectInstanceId,
        bindEventsId,
        currentRepeatValue,
        parentId,
        componentRepeatId,
    };
};
