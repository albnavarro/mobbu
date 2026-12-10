import { MobJs } from '@mobJs';

MobJs.inizializeApp({
    ...
    /**
     * Route is the full `location.hash`, with `#` and params: e.g. '#my-route?id=1'.
     * Return the new route without `#` ( params can be kept ), or the same value to skip the redirect.
     */
    redirect: ({ route }) => {
        return route.startsWith('#my-route')
            ? route.replace('#my-route', 'my-new-route')
            : route;
    },
    ...
});
