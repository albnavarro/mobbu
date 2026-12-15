import { componentMap } from '../component-map.js';

/**
 * Chi tiene congelata una prop, per store del componente.
 *
 * - `modules`: quanti aggiornamenti di repeat/invalidate sono in corso sulla prop. Più moduli possono osservare la
 *   stessa prop: la prop resta congelata finché l'ultimo non ha finito (INCOERENZA 70).
 * - `user`: blocco di `freezeProp`/`unFreezeProp` del componente. È uno solo, non un contatore: una `unFreezeProp`
 *   toglie il blocco dell'utente anche dopo più `freezeProp`, ma non quello dei moduli in corso.
 * - WeakMap sullo store: le voci spariscono con il componente.
 *
 * L'unica fonte del freeze resta lo store (`frozenProp` di MobStore): qui si decide solo quando chiamare
 * `freezeProp`/`unFreezeProp`. Elenco corrente: `state.getFrozenProps()`.
 *
 * @type {WeakMap<object, { modules: Map<string, number>; user: Set<string> }>}
 */
const freezeHolders = new WeakMap();

/**
 * @param {import('../../../mob-core/store/type').MobStoreReturnType<any>} store
 * @returns {{ modules: Map<string, number>; user: Set<string> }}
 */
const getHolders = (store) => {
    const current = freezeHolders.get(store);
    if (current) return current;

    const holders = { modules: new Map(), user: new Set() };
    freezeHolders.set(store, holders);
    return holders;
};

/**
 * Allinea lo store: congelata se almeno un modulo o l'utente la tengono.
 *
 * @param {object} params
 * @param {import('../../../mob-core/store/type').MobStoreReturnType<any>} params.store
 * @param {{ modules: Map<string, number>; user: Set<string> }} params.holders
 * @param {string} params.prop
 * @returns {void}
 */
const syncStoreFreeze = ({ store, holders, prop }) => {
    const isFrozen =
        (holders.modules.get(prop) ?? 0) > 0 || holders.user.has(prop);

    if (isFrozen) {
        store.freezeProp(prop);
        return;
    }

    store.unFreezeProp(prop);
};

/**
 * Un modulo (repeat/invalidate) inizia ad aggiornare: tiene la prop congelata. Va sempre accoppiato a
 * `unFreezePropById` in ogni uscita dell'aggiornamento.
 *
 * @param {object} obj
 * @param {string} obj.id
 * @param {string} obj.prop
 * @returns {void}
 */
export const freezePropById = ({ id = '', prop }) => {
    if (!id || id === '') return;

    const store = componentMap.get(id)?.state;
    if (!store) return;

    const holders = getHolders(store);
    holders.modules.set(prop, (holders.modules.get(prop) ?? 0) + 1);
    syncStoreFreeze({ store, holders, prop });
};

/**
 * Un modulo (repeat/invalidate) ha finito di aggiornare: rilascia la prop. Resta congelata se un altro modulo o
 * l'utente la tengono ancora.
 *
 * @param {object} obj
 * @param {string} obj.id
 * @param {string} obj.prop
 * @returns {void}
 */
export const unFreezePropById = ({ id = '', prop }) => {
    if (!id || id === '') return;

    const store = componentMap.get(id)?.state;
    if (!store) return;

    const holders = getHolders(store);
    const count = (holders.modules.get(prop) ?? 0) - 1;

    if (count > 0) {
        holders.modules.set(prop, count);
    } else {
        holders.modules.delete(prop);
    }

    syncStoreFreeze({ store, holders, prop });
};

/**
 * `freezeProp`/`unFreezeProp` del componente: blocco dell'utente, separato da quello dei moduli.
 *
 * @param {object} obj
 * @param {string} obj.id
 * @param {string} obj.prop
 * @param {boolean} obj.frozen
 * @returns {void}
 */
export const setUserFreezeById = ({ id = '', prop, frozen }) => {
    if (!id || id === '') return;

    const store = componentMap.get(id)?.state;
    if (!store) return;

    const holders = getHolders(store);

    if (frozen) {
        holders.user.add(prop);
    } else {
        holders.user.delete(prop);
    }

    syncStoreFreeze({ store, holders, prop });
};
