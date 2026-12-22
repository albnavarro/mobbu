import { MobJs } from '@mobJs';
import { SearchOverlaySuggestionItemFunction } from './suggestion-item';

/**
 * @import {CreateComponentParams} from '@mobJsType'
 */

export const SearchOverlaySuggestionItem = MobJs.createComponent(
    /**
    @type {CreateComponentParams<import('./type').SearchOverlaySuggestionItemType>}
    */
    ({
        tag: 'search-overlay-suggestion-item',
        component: SearchOverlaySuggestionItemFunction,
        props: {
            word: {
                __value: '',
                __type: String,
            },
            wordHighlight: {
                __value: '',
                __type: String,
            },
        },
    })
);
