import { removeOrphansBindEvent } from '../../../modules/bind-events';
import { removeOrphansBindProps } from '../../../modules/bind-props';
import { removeOrphansPropsFromParent } from '../../../modules/static-props';
import { removeOrphansRepeaterValue } from '../../../modules/repeater/repeater-value';

/**
 * Remove orphan component from store. Secure check.
 *
 * @returns {void}
 */
export const removeOrphanTempIds = () => {
    /**
     * Remove props reference. Async loading and interrupt can leave rubbish.
     */
    removeOrphansPropsFromParent();
    removeOrphansBindEvent();
    removeOrphansBindProps();
    removeOrphansRepeaterValue();
};
