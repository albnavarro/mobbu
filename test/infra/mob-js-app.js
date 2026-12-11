/**
 * Boilerplate di `MobJs.inizializeApp` per i test browser. Una sola app per pagina (= per file di test).
 *
 * Vedi test/docs/MOB-JS.md §3–§4, STRUTTURA.md §7.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { settle } from './browser-harness.js';

/**
 * Monta l'app su `#root` e risolve in `afterInit`, a DOM stabile.
 *
 * Senza `routes` crea la rotta `home` con `layout` e una `pageNotFound`.
 *
 * @param {object} params
 * @param {any[]} [params.components] - Componenti passati a `MobJs.useComponent`.
 * @param {() => string} [params.layout] - Layout della rotta `home` (ignorato se si passano `routes`).
 * @param {any[]} [params.routes]
 * @param {string} [params.index]
 * @param {() => any} [params.afterInit] - Eseguito in `afterInit` prima di `settle()`.
 * @param {Record<string, any>} [params.options] - Altri parametri di `inizializeApp` (es. `componentDefaultProps`,
 *   `pageNotFound`, `redirect`): sovrascrivono quelli di default.
 * @returns {Promise<void>}
 */
export const mountApp = ({
    components = [],
    layout = () => '',
    routes,
    index = 'home',
    afterInit = () => {},
    options = {},
}) =>
    new Promise((resolve, reject) => {
        MobJs.inizializeApp({
            rootId: '#root',
            contentId: '#content',
            // Il wrapper deve tornare markup prodotto da htmlObject: una stringa HTML grezza viene inserita come testo.
            wrapper: async () => {
                MobJs.useComponent(components);
                return htmlObject({ attributes: { id: 'content' } });
            },
            routes: routes ?? [
                { hash: 'home', layout, props: {} },
                { hash: 'pageNotFound', layout: () => '404', props: {} },
            ],
            index,
            restoreScroll: false,
            afterInit: async () => {
                await afterInit();
                await settle();
                resolve();
            },
            ...options,
        }).catch(reject);
    });

/**
 * Attende la fine del caricamento della rotta in corso (`onRouteLoading(false)`: dopo `afterRouteChange`,
 * `pageTransition` e titolo) e il DOM stabile. Da chiamare prima di innescare la navigazione.
 *
 * Se nessuna navigazione parte (es. `loadUrl` verso l'hash corrente) la Promise si rifiuta dopo `timeout` ms.
 *
 * @param {string} label - Per il messaggio d'errore.
 * @param {number} [timeout]
 * @returns {Promise<void>}
 */
export const routeLoaded = (label, timeout = 3000) =>
    new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            unsubscribe();
            reject(new Error(`${label}: caricamento della rotta non concluso`));
        }, timeout);
        const unsubscribe = MobJs.onRouteLoading(async (loading) => {
            if (loading) return;
            clearTimeout(timer);
            unsubscribe();
            await settle();
            resolve();
        });
    });

/**
 * Naviga con `MobJs.loadUrl` e risolve a rotta caricata e DOM stabile (`routeLoaded`).
 *
 * @param {string} url
 * @param {{ params?: Record<string, any>; skipTransition?: boolean; timeout?: number }} [options]
 * @returns {Promise<void>}
 */
export const navigate = (url, { params, skipTransition, timeout } = {}) => {
    const loaded = routeLoaded(`navigate(${url})`, timeout);
    MobJs.loadUrl({ url, params, skipTransition });
    return loaded;
};

/**
 * `settle()` ripetuto finché le code di MobJs (`queque`, `repeaterQueque`, `invalidateQueque`) restano vuote per
 * `quiet` giri consecutivi. Per i controlli sullo stato interno dopo cascate (bindProps → repeat/invalidate del
 * figlio → bindProps dei nipoti): non dipende dal fatto che un solo `tick()` copra tutta la cascata (INCOERENZA 30,
 * corretta: vedi `tick-cascade.test.js`) né dai 2 frame di `settle()` sotto carico.
 *
 * @param {object} [options]
 * @param {number} [options.quiet] - Giri consecutivi a code vuote richiesti.
 * @param {number} [options.max] - Giri massimi prima di lanciare.
 * @returns {Promise<void>}
 */
export const settleQueues = async ({ quiet = 2, max = 100 } = {}) => {
    const busy = () =>
        MobJsInternal.queque.size +
        MobJsInternal.repeaterQueque.size +
        MobJsInternal.invalidateQueque.size;

    let streak = 0;
    for (let i = 0; i < max; i++) {
        await settle();
        streak = busy() === 0 ? streak + 1 : 0;
        if (streak >= quiet) return;
    }
    throw new Error(`settleQueues: code ancora attive dopo ${max} giri`);
};
