import { getStateFromMainMap, updateMainMap } from './store-map';
import { checkType } from './store-type';

/**
 * Send instance id to binded store.
 *
 * - Used in computed operation:
 * - When: Use when a state is updated/emitted.
 * - Why: prop is used by another store with bindStore():
 * - Action: Self id is added to target store.
 * - Because: ComputedPropsQueque set() of targets store should be updated.
 *
 * @param {object} params
 * @param {string} params.selfId
 * @param {string} params.bindId
 * @returns {void}
 */
const addSelfIdToBindInstanceBy = ({ selfId, bindId }) => {
    const state = getStateFromMainMap(bindId);
    if (!state) return;

    const { bindInstanceBy } = state;
    const bindInstanceByUpdated = [...bindInstanceBy, selfId];

    updateMainMap(bindId, {
        ...state,
        bindInstanceBy: bindInstanceByUpdated,
    });
};

/**
 * Remove self id from binded store.
 *
 * @param {object} params
 * @param {string} params.selfId
 * @param {string} params.bindId
 * @returns {void}
 */
export const removeSelfIdToBindInstanceBy = ({ selfId, bindId }) => {
    const state = getStateFromMainMap(bindId);
    if (!state) return;

    const { bindInstanceBy } = state;
    const bindInstanceByUpdated = bindInstanceBy.filter((id) => id !== selfId);

    updateMainMap(bindId, {
        ...state,
        bindInstanceBy: bindInstanceByUpdated,
    });
};

/**
 * Remove bound id from store that bind it.
 *
 * - Used when a bound store is destroyed before the store that bind it.
 * - Every reader already skip missing ids, this keeps `bindInstance` consistent.
 *
 * @param {object} params
 * @param {string} params.selfId
 * @param {string} params.bindById
 * @returns {void}
 */
export const removeSelfIdFromBindInstance = ({ selfId, bindById }) => {
    const state = getStateFromMainMap(bindById);
    if (!state) return;

    const { bindInstance } = state;
    const bindInstanceUpdated = bindInstance.filter((id) => id !== selfId);

    updateMainMap(bindById, {
        ...state,
        bindInstance: bindInstanceUpdated,
    });
};

/**
 * Prop con lo stesso nome tra gli store che la nuova lettura vedrebbe insieme: self, gli store già collegati, i nuovi.
 *
 * - Si confrontano solo le prop proprie di ognuno: il legame vale un solo livello, le prop degli store collegati a un
 *   child non sono visibili da qui.
 *
 * @param {object} params
 * @param {string[]} params.ids
 * @returns {boolean}
 */
const hasConflictingProps = ({ ids }) => {
    const keys = ids.flatMap((id) =>
        Object.keys(getStateFromMainMap(id)?.store ?? {})
    );
    const duplicated = keys.filter((key, index) => keys.indexOf(key) !== index);
    if (duplicated.length === 0) return false;

    console.warn(
        `bindStore: prop conflict on following prop: '${[...new Set(duplicated)]}', bind store key must be univoque'`
    );

    return true;
};

/**
 * Seguendo i legami da `id` si arriva a `targetId`? Vale per cicli di qualunque lunghezza.
 *
 * @param {object} params
 * @param {string} params.id
 * @param {string} params.targetId
 * @param {Set<string>} [params.visited]
 * @returns {boolean}
 */
const canReachStore = ({ id, targetId, visited = new Set() }) => {
    if (id === targetId) return true;
    if (visited.has(id)) return false;
    visited.add(id);

    return (getStateFromMainMap(id)?.bindInstance ?? []).some((boundId) =>
        canReachStore({ id: boundId, targetId, visited })
    );
};

/**
 * Module entry point.
 *
 * @param {object} params
 * @param {import('./type').BindStoreValueType} params.value
 * @param {string} params.instanceId
 * @returns {void}
 */
export const bindStoreEntryPoint = ({ value, instanceId }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const { bindInstance } = state;
    if (!bindInstance) return;

    const ids = checkType(Array, value)
        ? /** @type {import('./type').MobStoreReturnType<any>[]} */ (value).map(
              (store) => store.getId()
          )
        : [
              /** @type {import('./type').MobStoreReturnType<any>} */ (
                  value
              ).getId(),
          ];

    /**
     * Store distrutto: non ha più un record, resterebbe un id morto in `bindInstance` ( INCOERENZA 97 ).
     */
    if (ids.some((id) => !getStateFromMainMap(id))) {
        console.warn(
            `${instanceId}, binding store failed, store is destroyed.`
        );
        return;
    }

    /**
     * Store bind itself, or a chain of binds that comes back here.
     */
    if (ids.some((id) => canReachStore({ id, targetId: instanceId }))) {
        console.warn(
            `${instanceId}, binding store failed, circular dependencies found.`
        );
        return;
    }

    const bindInstanceUpdated = [...bindInstance, ...ids];

    /**
     * Before the conflict check: the same store twice is always a conflict with itself.
     */
    if (new Set(bindInstanceUpdated).size !== bindInstanceUpdated.length) {
        console.warn(
            `${instanceId}, binding store failed, store is binded more than once.`
        );
        return;
    }

    if (hasConflictingProps({ ids: [instanceId, ...bindInstanceUpdated] }))
        return;

    updateMainMap(instanceId, {
        ...state,
        bindInstance: bindInstanceUpdated,
    });

    for (const id of ids) {
        addSelfIdToBindInstanceBy({ selfId: instanceId, bindId: id });
    }
};
