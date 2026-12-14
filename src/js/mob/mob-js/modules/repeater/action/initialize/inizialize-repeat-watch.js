// @ts-check

import { addRepeatUnsubcribe } from '../set/set-repeat-unsubcribe';
import { watchRepeat } from '../../watch';

/**
 * @param {import('../../type').WatchList} param
 * @returns {void}
 */
export const inizializeRepeatWatch = ({
    repeatId,
    persistent,
    state,
    emit,
    watch,
    clean,
    beforeUpdate,
    afterUpdate,
    key,
    id,
    render,
    missedUpdate,
}) => {
    /**
     * Update component
     */
    const unsubscribe = watchRepeat({
        state,
        persistent,
        emit,
        watch,
        clean,
        beforeUpdate,
        afterUpdate,
        key,
        id,
        repeatId,
        render,
        missedUpdate,
    });

    addRepeatUnsubcribe({
        repeatId,
        unsubscribe,
    });
};
