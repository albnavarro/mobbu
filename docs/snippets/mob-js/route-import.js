import { routes } from './routes';
import { MobJs } from '@mobJs';

MobJs.initializeApp({
    ...
    routes,
    index: 'home',
    pageNotFound: 'pageNotFound',
    ...
});
