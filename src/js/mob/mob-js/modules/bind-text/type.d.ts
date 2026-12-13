export interface BindTextPlaceholder {
    componentId: string;
    bindTextId: string;
}

export interface BindTextToInitialize {
    id: string;
    props: string[];
    render: () => string;

    /**
     * Output of the first render: compared when the watchers are created.
     */
    initialRender: string;
}

export type BindTextWatcher = (arg0: {
    id: string;
    props: string[];
    render: () => string;
    element: HTMLElement;
    initialRender: string;
}) => void;
