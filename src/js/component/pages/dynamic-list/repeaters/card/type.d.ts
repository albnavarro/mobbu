export interface DynamicListCardType {
    props: {
        parentListId: number;
        label: string;
        index: number;
        counter: number;
    };
    state: {
        innerData: { key: number }[];
        innerDataUnique: { key: number }[];
        isSelected: boolean;
        isMounted: boolean;
    };
}
