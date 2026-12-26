/**
 * Reverse the steps of a timeline and their values: read from index 0, the new list goes backward.
 *
 * Pure: the list is not mutated, a new one is returned.
 *
 * @param {import('./type.js').AsyncTimelineTweenItem[][]} tweenList
 * @returns {import('./type.js').AsyncTimelineTweenItem[][]}
 */
export const revertTweenList = (tweenList) => {
    return tweenList.toReversed().map((row) => {
        return row.toReversed().map((item) => {
            const { data } = item;
            const { action, valuesFrom, valuesTo, prevValueTo } = data;

            switch (action) {
                case 'goTo': {
                    return {
                        ...item,
                        data: {
                            ...data,
                            valuesTo: prevValueTo,
                            prevValueTo: valuesTo,
                        },
                    };
                }

                case 'goFromTo': {
                    return {
                        ...item,
                        data: {
                            ...data,
                            valuesFrom: valuesTo,
                            valuesTo: valuesFrom,
                        },
                    };
                }
            }

            return item;
        });
    });
};
