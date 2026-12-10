import { html, htmlObject } from '@mobJs';

/**
 * @type {import('@mobJsType').MobComponent<import('./type').MyComponent>}
 */
export const MyComponent = ({ delegateEvents, updateState }) => {
    return htmlObject({
        content: [
            {
                tag: 'button',
                modules: delegateEvents({
                    click: (event) => {
                        updateState('counter', (value) => (value += 1));
                    },
                }),
            },
            {
                tag: 'button',
                modules: delegateEvents({
                    click: (event) => {
                        updateState('counter', (value) => (value += 1));
                    },
                    mousemove: (event) => {
                        updateState('counter', (value) => (value += 1));
                    },
                }),
            },
        ],
    });
};
