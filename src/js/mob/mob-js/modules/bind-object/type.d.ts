export interface BindObjectPlaceholder {
    componentId: string;
    bindObjectId: string;
}

export interface BindObjectToInitialize {
    id: string;
    keys: string[];
    render: () => string;

    /**
     * Output of the first render: compared when the watchers are created.
     */
    initialRender: string;
}

export type BindObjectWatcher = (arg0: {
    id: string;
    keys: string[];
    render: () => string;
    element: HTMLElement;
    initialRender: string;
}) => void;
