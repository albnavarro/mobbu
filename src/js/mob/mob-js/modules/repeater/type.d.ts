import { MobStoreEmit, MobStoreWatch } from '../../../mob-core/store/type';

export type RepeaterRender = (arg0: {
    /**
     * Initial index value ( static )
     */
    initialIndex: number;

    /**
     * Initial content value ( static )
     */
    initialValue: Record<string, any>;

    /**
     * The proxi that render function return
     */
    current: Record<string | any>;
}) => HTMLElement;

/**
 * Add new repeater id and props. The repeater will execute after component render.
 */
export interface Repeater {
    beforeUpdate(): Promise<void> | void;
    afterUpdate(): void;

    /**
     * Component id where repeater is contained.
     */
    id: string;

    /**
     * If true remove previous item.
     */
    clean: boolean;

    /**
     * The component inside repeat will not destroyed on page navigation
     */
    persistent?: boolean;

    /**
     * Define id repeater use a key
     */
    key: string | undefined;

    /**
     * Observed state.
     */
    state: string | undefined;

    /**
     * Watch function from component that contain repeater.
     */
    watch: MobStoreWatch;

    /**
     * Emit function from component that contain repeater.
     */
    emit?: MobStoreEmit;

    /**
     * The render function that return repeater item.
     */
    render: RepeaterRender;
}

export interface WatchList extends Repeater {
    repeatId: string;

    /**
     * Observed state changed between the first render and the initialization of the watch: update to run as soon as
     * the watch is active ( previous = state used by the first render ).
     */
    missedUpdate?: { current: any[]; previous: any[] } | undefined;
}

export interface CurrentRepeaterState {
    current: Record<string, any>;
    index: number;
}

/**
 * - This map should be used to get all repeater by scope id
 */
export type RepeatIdsMap = Map<
    /**
     * The component id where repeater is defined ( ScopeId placeholderMap ).
     */
    string,
    {
        /**
         * The repeat ID
         */
        repeatId: string;
    }[]
>;

/**
 * With this map we can get all repeater info by repeater id.
 */
export type RepeatInstancesMap = Map<
    /**
     * The repeat ID
     */
    string,
    {
        /**
         * Parent Element where repeater is contained
         */
        element: HTMLElement | undefined;

        /**
         * `<mobjs-repeat>` host: tells the container ( its parent ) when it is connected, also after a move ( slot ).
         *
         * - Removed from the DOM and from here at the first access to the container ( `getRepeatParent` ).
         * - Lives in the instance: it goes away with the module in every destroy path.
         */
        host: HTMLElement | undefined;

        /**
         * Define if repeater is initialized.
         */
        initialized: boolean;

        /**
         * The component id where repeater is created.
         */
        scopeId: string | undefined;

        /**
         * The observed state
         */
        observed: string;

        /**
         * Id of component inside repeater.
         */
        componentChildren: string[];

        /**
         * Current state of observed state.
         */
        currentData: any[];

        /**
         * Position of every item in `currentData` by the value of its key, empty without key.
         *
         * - Written together with `currentData`. Read by the proxi `current` at every access.
         */
        indexByKey: Map<any, number>;

        /**
         * Root node of every item, used for the items without components.
         *
         * - Saved at the initialization and at the end of every update.
         * - Index: position in the container ( = `currentData` index )
         * - Value: `currentData` value at the same index ( unique by key when key is used )
         * - Element: HTMLNode
         */
        nativeDOMChildren: {
            index: number;
            value: any;
            element: HTMLElement;
        }[];

        /**
         * Initialize function
         */
        initializeModule: () => void;

        /**
         * Unsubscribe from observed state function.
         */
        unsubscribe: () => void;
    }
>;
