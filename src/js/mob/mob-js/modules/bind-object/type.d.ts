import { Track } from '../bind-watcher/type';

export type BindObjectValue =
    (() => any) | { observe?: string | (() => any); value: () => any };

export interface BindObjectPlaceholder {
    componentId: string;
    bindObjectId: string;
}

export interface BindObjectToInitialize {
    id: string;

    /**
     * Explicit dependencies ( `observe` ).
     */
    keys: string[];

    /**
     * With `track` the reads of the values without `observe` become dependencies.
     */
    render: (track?: Track) => string;

    /**
     * Output of the first render: compared when the watchers are created.
     */
    initialRender: string;
}
