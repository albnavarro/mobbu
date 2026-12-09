/**
 * Boilerplate di `MobJs.inizializeApp` per i test browser. Una sola app per pagina (= per file di test).
 *
 * Vedi src/js/todo/test-concept/MOB-JS.md §3–§4, STRUTTURA.md §7.
 */
import { MobJs, htmlObject } from '@mobJs';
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
 * @returns {Promise<void>}
 */
export const mountApp = ({
    components = [],
    layout = () => '',
    routes,
    index = 'home',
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
                await settle();
                resolve();
            },
        }).catch(reject);
    });
