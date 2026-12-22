import { WithSource } from '@mobJsType';
import { NavigationStore } from '@stores/navigation/type';

export interface NavigationLabelType {
    props: {
        label: string;
        sectionName: string;
        hide?: boolean;
    };
    bindStore: WithSource<NavigationStore>;
}
