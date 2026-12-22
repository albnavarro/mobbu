export interface SuggestionItem {
    word: string;
    wordHighlight: string;
}

export interface SearchOverlaySuggestionType {
    props: {
        list: SuggestionItem[];
    };
    ref: {
        screen: HTMLElement;
        scrollbar: HTMLInputElement;
        scroller: HTMLElement;
    };
}
