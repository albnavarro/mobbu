// ./routes/index'

import { pageNotFound } from './404';
import { my_route } from './myRoute';
import { home } from './home';
import { about } from './about';

/**
 * @type {import('@mobJsType').Route[]}
 */
export const routes = [
    {
        hash: 'pageNotFound',
        templateName: 'myTemplate',
        layout: pageNotFound,
        props: {},
    },
    {
        hash: 'home',
        pageName: 'home',
        templateName: 'myTemplate',
        layout: home,
        props: {},
    },
    {
        hash: 'about',
        pageName: 'about',
        templateName: 'myTemplate',
        layout: about,
        props: {},
    },
    {
        hash: 'about-subsection',
        pageName: 'about subsection',
        templateName: 'myTemplate',
        layout: my_route,
        restoreScroll: false,
        skipTransition: true,
        parent: 'about',
        props: {
            myProp: 'hello',
        },
    },
];
