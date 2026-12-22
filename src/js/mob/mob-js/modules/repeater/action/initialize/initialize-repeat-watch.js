// @ts-check

import { addRepeatUnsubscribe } from '../set/set-repeat-unsubscribe';
import { watchRepeat } from '../../watch';

/**
 * @param {import('../../type').WatchList} param
 * @returns {void}
 */
export const initializeRepeatWatch = ({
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

    addRepeatUnsubscribe({
        repeatId,
        unsubscribe,
    });
};
