export type BindPropsMap = Map<
    string,
    {
        observe: string[];
        parentId: string | undefined;
        componentId: string;
        propsId: string;
        props: (
            args0: object,
            value: Record<string, any>,
            index: number
        ) => object;

        /**
         * Parent state ( store references ) of the observed props when the props were first applied: compared when
         * the watchers are created.
         */
        initialState?: any[];
    }
>;

export type SetBindProps = (arg0: {
    observe?: string[] | (() => any)[];
    parentId: string | undefined;
    props: (
        arg0: object,
        value: Record<string, any>,
        index: number
    ) => Partial<any>;
}) => string | undefined;
