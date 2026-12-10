/**
export type RenderComponent = (arg0: {
    attachTo: HTMLElement;
    component: string | HTMLElement;
    position?: 'afterbegin' | 'beforeend';
    clean?: boolean;
}) => Promise<any>;
**/

import { htmlObject } from '@mobJs';

/**
 * @type {import('@mobJsType').MobComponent<import('./type').MyComponent>}
 */
export const MyComponent = ({
    onMount,
    bindProps,
    renderComponent,
    setRef,
    getRef,
}) => {
    onMount(async () => {
        const { container } = getRef();

        /**
         * Component to add at runtime.
         */
        const runTimeComponent = htmlObject({
            component: RuntimeComponent,
            modules: bindProps({
                observe: ['myState'],
                props: ({ myState }) => {
                    return {
                        childState: myState,
                    };
                },
            }),
        });

        /**
         * Parse container node, and render all component inside. ( async )
         *
         * - Clean: destroy the components inside the container and empty it ( default true ).
         * - Position: 'afterbegin' ( default ) | 'beforeend'.
         */
        await renderComponent({
            attachTo: container,
            component: runTimeComponent,
            position: 'afterbegin',
            clean: true,
        });
    });

    return htmlObject({
        content: {
            modules: setRef('container'),
        },
    });
};
