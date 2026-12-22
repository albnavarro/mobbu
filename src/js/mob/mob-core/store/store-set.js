import { useNextLoop } from '../utils/next-tick';
import { checkEquality } from './check-equality';
import { STORE_SET, STORE_UPDATE } from './constant';
import {
    getCurrentDependencies,
    initializeCurrentDependencies,
} from './current-key';
import { runCallbackQueue } from './fire-queue';
import { getLogStyle } from './log-style';
import { getStateFromMainMap, updateMainMap } from './store-map';
import { checkType, storeType, TYPE_IS_ANY } from './store-type';
import {
    checkIfPropIsComputed,
    cloneValueOrGet,
    maxDepth,
} from './store-utils';
import {
    storeComputedKeyUsedWarning,
    storeSetObjDepthWarning,
    storeSetObjectPropWarning,
    storeSetObjectValWarning,
    storeSetObjKeysWarning,
    storeSetObjTypeWarning,
    storeSetPropPropWarning,
    storeSetPropTypeWarning,
    storeSetPropValWarning,
    storeSetWarning,
    storeValidateNotBooleanWarning,
    storeValidationFailInCreation,
} from './store-warning';

/**
 * ## SET
 */

/**
 * Esegue `__validate` (test/docs/INCOERENZE.md voce 52). Usata da setProp e setObj, una sola chiamata per valore.
 *
 * - Nessuna funzione (prop avanzata con `__value` oggetto senza 'any', voce 50: la validate è salvata per prop, la
 *   ricerca per chiave dà `undefined`): nessuna validazione → `true`. Uso non supportato, segnalato in dichiarazione:
 *   una chiave con il nome di un metodo di `Function.prototype` (`toString`, `call`, ...) non è coperta.
 * - `true` / `false`: restituito così com'è.
 * - Qualunque altro valore (undefined, numeri, stringhe, null): warning e `false` (non valido). La validate deve
 *   restituire un booleano: nessuna conversione truthy/falsy, per evitare effetti collaterali.
 *
 * - Argomenti posizionali ed etichetta del warning costruita solo quando serve: è chiamata a ogni set, per ogni chiave.
 *
 * @param {any} fn
 * @param {any} value
 * @param {any} oldValue
 * @param {string} prop
 * @param {string} [subProp] - Chiave del gruppo, assente per una prop singola.
 * @returns {boolean}
 */
const runValidate = (fn, value, oldValue, prop, subProp) => {
    if (typeof fn !== 'function') return true;

    const result = fn(value, oldValue);
    if (result === true || result === false) return result;

    storeValidateNotBooleanWarning(
        subProp === undefined ? prop : `${prop}.${subProp}`,
        result,
        getLogStyle()
    );
    return false;
};

/**
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string} param.prop
 * @param {any} param.val
 * @param {boolean} param.fireCallback
 * @param {boolean} param.useStrict
 * @param {boolean} [param.initializeStep]
 * @returns {void}
 */
const setProp = ({
    instanceId,
    prop,
    val,
    fireCallback = true,
    useStrict = true,
    initializeStep = false,
}) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const {
        type,
        fnTransformation,
        store,
        fnValidate,
        strict,
        validationStatusObject,
        skipEqual,
        watcherByProp,
        bindInstanceBy,
    } = state;
    const logStyle = getLogStyle();

    const isCustomObject = type[prop] === TYPE_IS_ANY;

    /**
     * Check if val is an Object
     */
    if (!isCustomObject && storeType.isObject(val)) {
        storeSetPropValWarning(prop, val, logStyle);
        return;
    }

    /**
     * Check if prop is an Object
     */
    if (!isCustomObject && storeType.isObject(store[prop])) {
        storeSetPropPropWarning(prop, logStyle);
        return;
    }

    /**
     * Get old value
     */
    const oldVal = store[prop];

    /**
     * Transform value
     *
     * - Skip initialization step
     */
    const valueTransformed = initializeStep
        ? val
        : /** @type{{[key:string]: ((current: any, previous: any) => any)}} */ (
              fnTransformation[prop]?.(val, oldVal) ?? val
          );

    /**
     * Validation
     */
    const isValidType = checkType(type[prop], valueTransformed);
    if (!isValidType) {
        storeSetPropTypeWarning(prop, valueTransformed, type[prop], logStyle);

        /**
         * Dichiarazione (test/docs/INCOERENZE.md voce 55): il dato è già nello store, la validation diventa `false`
         * senza chiamare la validate (errore strutturale, come la profondità della voce 3).
         */
        if (initializeStep) {
            validationStatusObject[prop] = false;
            updateMainMap(instanceId, { ...state, validationStatusObject });
        }

        return;
    }

    /**
     * Get validate status
     */
    const isValidated = runValidate(
        fnValidate[prop],
        valueTransformed,
        oldVal,
        prop
    );

    /**
     * In creation step advise that validation is failed.
     */
    if (!isValidated && initializeStep) {
        storeValidationFailInCreation(prop, logStyle);
    }

    /**
     * In strict mode return is prop is not valid
     */
    if (!isValidated && useStrict && strict[prop] === true) return;

    /**
     * Check if last value is equal new value. if true and skipEqual is true for this prop return.
     *
     * - Prima di scrivere la validation (test/docs/INCOERENZE.md voce 60): un set saltato da skipEqual non tocca la
     *   validation, che descrive il valore salvato (non cambiato), come un set rifiutato (voce 58).
     */
    const isEqual = Boolean(
        skipEqual[prop] === true &&
        checkEquality(type[prop], oldVal, valueTransformed)
    );

    if (isEqual && !initializeStep) return;

    /**
     * Update validation array.
     */
    validationStatusObject[prop] = isValidated;

    /**
     * Finally set new value
     */
    store[prop] = valueTransformed;

    /**
     * Update map before fire addToComputedWaitList
     */
    updateMainMap(instanceId, { ...state, store, validationStatusObject });

    /**
     * Fire callback
     */
    if (!fireCallback || initializeStep) {
        return;
    }

    runCallbackQueue({
        watcherByProp,
        prop,
        newValue: valueTransformed,
        oldValue: oldVal,
        validationValue: validationStatusObject[prop],
        instanceId,
    });

    /**
     * AddToComputedWaitLsit get and update map.
     */
    addToComputedWaitList({ instanceId, prop });
    for (const id of bindInstanceBy) {
        addToComputedWaitList({ instanceId: id, prop });
    }
};

/**
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string} param.prop
 * @param {any} param.val
 * @param {boolean} param.fireCallback
 * @param {boolean} param.useStrict
 * @param {boolean} [param.initializeStep]
 * @returns {void}
 */
const setObj = ({
    instanceId,
    prop,
    val,
    fireCallback = true,
    useStrict = true,
    initializeStep = false,
}) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const {
        store,
        type,
        strict,
        fnTransformation,
        fnValidate,
        validationStatusObject,
        skipEqual,
        watcherByProp,
        bindInstanceBy,
    } = state;
    const logStyle = getLogStyle();

    /**
     * Check if val is not an Object
     */
    if (!storeType.isObject(val)) {
        storeSetObjectValWarning(prop, val, logStyle);
        return;
    }

    /**
     * Check if prop is not an Object
     */
    if (!storeType.isObject(store[prop])) {
        storeSetObjectPropWarning(prop, logStyle);
        return;
    }

    /**
     * Check if prop has val keys
     */
    const valKeys = Object.keys(val);
    const propKeys = Object.keys(store[prop]);
    const hasKeys = valKeys.every((item) => propKeys.includes(item));
    if (!hasKeys) {
        storeSetObjKeysWarning(valKeys, prop, logStyle);
        return;
    }

    /**
     * Transform value
     */
    const valueTransformed = initializeStep
        ? val
        : Object.fromEntries(
              Object.entries(val).map((item) => {
                  const [subProp, subVal] = item;
                  const subValOld = store[prop][subProp];

                  /**
                   * Trasforma il valore solo se il dato è effettivamente cambiato.
                   *
                   * - Confrontiamo il nuovo valore (grezzo) con il vecchio valore (già trasformato).
                   * - Se coincidono non lo trasformiamo.
                   * - Questo permette a `update` con spread (o `proxi.g = { ...proxi.g, x }`), che ripassa tutte le
                   *   chiavi, di non ritrasformare le chiavi non mutate: con un transform non idempotente (`v => v * 2`)
                   *   il valore deriverebbe a ogni scrittura.
                   * - Conseguenza voluta (documentata in readme §__transform, test/docs/INCOERENZE.md voce 48): un valore
                   *   grezzo passato esplicitamente e uguale a quello corrente non viene trasformato. Con transform
                   *   idempotenti (clamp, round, format) il risultato è identico a quello della prop singola.
                   */
                  if (checkEquality(type[prop][subProp], subVal, subValOld))
                      return [subProp, subVal];

                  return [
                      subProp,
                      fnTransformation[prop][subProp]?.(subVal, subValOld) ??
                          subVal,
                  ];
              })
          );

    /**
     * Check type of each properties. Warning per chiave; nel set una chiave sbagliata rifiuta tutto il payload (voce
     * 49), alla dichiarazione le chiavi sbagliate sono raccolte e gestite insieme a quelle troppo profonde (voce 55).
     */
    const wrongTypeKeys = Object.entries(valueTransformed).flatMap(
        ([subProp, subVal]) => {
            const isTypeValid = checkType(type[prop][subProp], subVal);

            if (!isTypeValid) {
                storeSetObjTypeWarning(
                    prop,
                    subProp,
                    subVal,
                    type[prop][subProp],
                    logStyle
                );
                return [subProp];
            }

            return [];
        }
    );

    if (!initializeStep && wrongTypeKeys.length > 0) return;

    /**
     * Depth check: errore strutturale, controllato prima della validazione come tipo e chiavi (test/docs/INCOERENZE.md
     * voci 49 e 54). Un set rifiutato non chiama le validate e non tocca la validation delle altre chiavi.
     *
     * - Un gruppo ha al massimo due livelli (prop dello store + chiavi del gruppo): qualunque oggetto semplice come valore
     *   di una chiave non `any` è già il terzo livello (`maxDepth` conta solo oggetti semplici, gli array restano
     *   ammessi).
     * - Set: rifiutato come per il tipo, validation invariata anche sulla chiave troppo profonda (voce 58): la validation
     *   descrive il valore salvato, che non cambia. L'errore è segnalato dal warning.
     * - Dichiarazione: vedi sotto, insieme alle chiavi di tipo sbagliato.
     * - Un solo warning per chiamata: il messaggio riporta l'intero payload, ripeterlo per ogni chiave non aggiunge nulla.
     */
    const deepKeys = Object.entries(valueTransformed).flatMap(([key, value]) =>
        type[prop][key] === TYPE_IS_ANY || maxDepth(value) === 0 ? [] : [key]
    );

    if (deepKeys.length > 0) {
        storeSetObjDepthWarning(prop, valueTransformed, logStyle);
    }

    if (!initializeStep && deepKeys.length > 0) return;

    /**
     * Dichiarazione con errori strutturali (tipo, voce 55; profondità, voce 3): i dati sono già nello store e restano.
     * Le chiavi sbagliate ricevono `false` senza chiamare la loro validate (il valore salvato non è valido), le altre
     * sono validate normalmente: la validation del gruppo resta completa, un booleano per chiave.
     */
    if (initializeStep && (wrongTypeKeys.length > 0 || deepKeys.length > 0)) {
        const invalidKeys = new Set([...wrongTypeKeys, ...deepKeys]);
        validationStatusObject[prop] = { ...validationStatusObject[prop] };

        for (const [subProp, subVal] of Object.entries(valueTransformed)) {
            if (invalidKeys.has(subProp)) {
                validationStatusObject[prop][subProp] = false;
                continue;
            }

            const isValid = runValidate(
                fnValidate[prop][subProp],
                subVal,
                store[prop][subProp],
                prop,
                subProp
            );
            if (!isValid) storeValidationFailInCreation(prop, logStyle);
            validationStatusObject[prop][subProp] = isValid;
        }

        updateMainMap(instanceId, { ...state, validationStatusObject });
        return;
    }

    /**
     * Valida ogni chiave una sola volta e filtra quelle che passano il controllo strict. Il risultato è conservato per
     * validationStatusObject.
     *
     * - La validazione viene effettuata sempre, a prescindere che il dato sia effettivamente cambiato.
     * - Questo garantisce più sicurezza.
     * - L'oggetto (controlled) non è pensato per le performance.
     * - Per le performance conviene utilizzare una proprietà normale.
     * - Conseguenza voluta (readme §__skipEqual, test/docs/INCOERENZE.md voce 61): skipEqual vale per l'intero set, non
     *   per chiave. Se il set non è saltato, anche una chiave uguale al valore salvato (ripassata da uno spread) riceve
     *   il nuovo esito della validate. Differenza visibile solo con validate basate su `oldValue` o su stato esterno.
     */
    const strictObjectResult = Object.entries(valueTransformed)
        .map((item) => {
            const [subProp, subVal] = item;
            const isValid = runValidate(
                fnValidate[prop][subProp],
                subVal,
                store[prop][subProp],
                prop,
                subProp
            );

            return {
                strictCheck:
                    !useStrict || strict[prop][subProp] !== true || isValid,
                item,
                isValid,
            };
        })
        .filter(({ strictCheck }) => strictCheck === true);

    /**
     * If all Object prop fail strict check return
     */
    const areStrictFailed = strictObjectResult.length === 0;
    if (areStrictFailed) return;

    /**
     * Get new Object with only the keys that passed the strict check
     */
    const newValParsedByStrict = Object.fromEntries(
        strictObjectResult.map(({ item }) => item)
    );

    /**
     * Update value and fire callback associated
     */
    const oldObjectValues = store[prop];
    const newObjectValues = {
        ...store[prop],
        ...newValParsedByStrict,
    };

    /**
     * Check if all modified prop have skipEqual = true;
     */
    const shouldSkipEqual = Object.keys(newValParsedByStrict).every(
        (subProp) => skipEqual[prop][subProp] === true
    );

    /**
     * Check if all old props value is equal new props value.
     */
    const isPrevValueEqualNew =
        shouldSkipEqual &&
        Object.entries(newObjectValues).every(([key, value]) => {
            return checkEquality(type[prop][key], oldObjectValues[key], value);
        });

    /**
     * If shouldSkipEqual = true and previous object is equal new object return. If at least one modified property of
     * the object has skipEqual set to false then the entire object is considered mutated even if all values are equal
     *
     * - Prima di scrivere la validation (test/docs/INCOERENZE.md voce 60): un set saltato da skipEqual non tocca la
     *   validation, che descrive i valori salvati (non cambiati), come un set rifiutato (voce 58).
     */
    if (isPrevValueEqualNew && !initializeStep) return;

    /**
     * Copia alla scrittura (test/docs/INCOERENZE.md voce 53), come il valore del gruppo (`store[prop] = { ...}`): watch ed
     * emit ricevono `validationStatusObject[prop]`, che non deve cambiare dopo. Da qui in poi si scrive solo sul nuovo
     * oggetto, non ancora consegnato a nessuno.
     */
    validationStatusObject[prop] = { ...validationStatusObject[prop] };

    /**
     * Store the validation result of the keys that passed the strict check in validationStatusObject (keys discarded by
     * strict keep their previous status).
     */
    for (const { item, isValid: validateResult } of strictObjectResult) {
        const [subProp] = item;
        /**
         * In creation step advise if some props is not valid
         */
        if (!validateResult && initializeStep) {
            storeValidationFailInCreation(prop, logStyle);
        }

        validationStatusObject[prop][subProp] = validateResult;
    }

    /**
     * Finally update Object.
     */
    store[prop] = newObjectValues;

    /**
     * Update map before fire addToComputedWaitList
     */
    updateMainMap(instanceId, { ...state, store, validationStatusObject });

    if (!fireCallback || initializeStep) {
        return;
    }

    runCallbackQueue({
        watcherByProp,
        prop,
        newValue: store[prop],
        oldValue: oldObjectValues,
        validationValue: validationStatusObject[prop],
        instanceId,
    });

    /**
     * AddToComputedWaitLsit get and update map.
     */
    addToComputedWaitList({ instanceId, prop });
    for (const id of bindInstanceBy) {
        addToComputedWaitList({ instanceId: id, prop });
    }
};

/**
 * Here we decided if is normal prop or object prop.
 *
 * @param {import('./type').storeSetAction} params
 * @returns {void}
 */
export const storeSetEntryPoint = ({
    instanceId,
    prop,
    value,
    fireCallback = true,
    clone = false,
    useStrict = true,
    action,
    initializeStep = false,
}) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const { store, type } = state;
    if (!store) return;

    const logStyle = getLogStyle();

    /**
     * Check if prop exist in store
     */
    if (!Object.hasOwn(store, prop)) {
        storeSetWarning(prop, logStyle);
        return;
    }

    /**
     * Prop congelata (freezeProp): la scrittura è saltata in silenzio. Vale per set, update e proxi.
     */
    if (state.frozenProp.has(prop)) return;

    /**
     * Id value is Map or Set or Object create a new old value. This is mutable primitive, if it passed by reference
     * mutate the original.
     */
    const previousValue = clone
        ? cloneValueOrGet({ value: store[prop] })
        : store[prop];

    /**
     * Check if newValue is a param or function. Id prop type is a function or last value is a function skip.
     */
    const valueParsed = action === STORE_UPDATE ? value(previousValue) : value;

    /**
     * Check if is an Object to stringyFy ( default is max depth === 2 )
     */
    const isCustomObject = type[prop] === TYPE_IS_ANY;

    /**
     * State is an Object
     */
    if (!isCustomObject && storeType.isObject(previousValue)) {
        setObj({
            instanceId,
            prop,
            val: valueParsed,
            fireCallback,
            useStrict,
            initializeStep,
        });

        return;
    }

    /**
     * State is a normal prop.
     */
    setProp({
        instanceId,
        prop,
        val: valueParsed,
        fireCallback,
        useStrict,
        initializeStep,
    });
};

/**
 * Merge all state from current instance and bind store.
 */

/**
 * @param {object} params
 * @param {Record<string, any>} params.store
 * @param {string[]} params.bindInstance
 * @returns {Record<string, any>}
 */
const mergeStoreFromBindInstance = ({ store, bindInstance }) => {
    return bindInstance.reduce((previous, current) => {
        const currentState = getStateFromMainMap(current);
        if (!currentState) return previous;
        const { store: currentStore } = currentState;

        return { ...previous, ...currentStore };
    }, store);
};

/**
 * Main function to fire computed. Check for all computed in instance.
 *
 * @param {string} instanceId
 */
const fireComputed = (instanceId) => {
    /**
     * Get fresh data.
     */
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const {
        computedPropsQueue,
        computedByProp,
        computedSkippedByFreeze,
        callbackComputed,
        store,
        bindInstance,
    } = state;

    /**
     * Filter computed callback that has some prop changed as dependencies.
     *
     * - La chiave di computedByProp corrisponde alle proprietá usate all' interno della callback dei computed.
     * - Filtriamo i computed da aggiornare controllando utilizzando solo quelli che hanno una `keys` tracciata in
     *   computedPropsQueue.
     */
    const computedToRun = new Set([
        ...computedSkippedByFreeze,
        ...[...computedPropsQueue].flatMap((prop) => [
            ...(computedByProp.get(prop) ?? []),
        ]),
    ]);

    /**
     * Filtriamo da callbackComputed gli item che hanno un match cone computedToRun
     */
    const computedMatched = [...(callbackComputed ?? [])].filter(({ prop }) =>
        computedToRun.has(prop)
    );

    /**
     * Target già congelato: inutile calcolare un risultato che non verrà scritto. Resta segnato, `unFreezeProp` prenota
     * il ricalcolo con i valori di quel momento.
     */
    const computedFiltered = computedMatched.filter(({ prop }) => {
        if (!state.frozenProp.has(prop)) return true;

        computedSkippedByFreeze.add(prop);
        return false;
    });

    /**
     * Merge current store with bindInstance.
     */
    const storeMerged = mergeStoreFromBindInstance({ store, bindInstance });

    /**
     * Reset running mode.
     *
     * - Prima di eseguire le funzioni dei computed: se una lancia, lo store non resta con `computedRunning` alzato e il
     *   prossimo cambio prenota un nuovo ricalcolo ( INCOERENZA 93 ).
     */
    updateMainMap(instanceId, {
        ...state,
        computedPropsQueue: new Set(),
        computedRunning: false,
    });

    /**
     * Loop and fire computed with changed value
     */
    const computedValues = computedFiltered.map(({ prop, keys, fn }) => {
        /**
         * Get dependencies current state;
         */
        const valuesToObject = Object.fromEntries(
            keys.map((item) => [item, storeMerged[item]])
        );

        return {
            prop,
            value: fn(valuesToObject),
        };
    });

    /**
     * Update computed value after computedRunning is ended.
     */
    for (const { prop, value } of computedValues) {
        /**
         * Target congelato: `storeSetEntryPoint` salterebbe la scrittura in silenzio e il target resterebbe vecchio. Lo
         * segniamo, `unFreezeProp` prenota il ricalcolo. Controllo fatto qui e non prima del calcolo: un watcher del
         * target precedente può congelare il successivo.
         */
        if (getStateFromMainMap(instanceId)?.frozenProp.has(prop)) {
            computedSkippedByFreeze.add(prop);
            continue;
        }

        computedSkippedByFreeze.delete(prop);
        storeSetEntryPoint({
            instanceId,
            prop,
            value,
            action: STORE_SET,
        });
    }
};

/**
 * Prenota `fireComputed` al loop successivo, una sola volta per store.
 *
 * @param {string} instanceId
 * @returns {void}
 */
const scheduleComputed = (instanceId) => {
    const state = getStateFromMainMap(instanceId);
    if (!state || state.computedRunning) return;

    updateMainMap(instanceId, { ...state, computedRunning: true });
    useNextLoop(() => fireComputed(instanceId));
};

/**
 * Prop scongelata: se è il target di un computed saltato durante il freeze, prenota il ricalcolo.
 *
 * @param {object} params
 * @param {string} params.instanceId
 * @param {string} params.prop
 * @returns {void}
 */
export const recoverComputedSkippedByFreeze = ({ instanceId, prop }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state?.computedSkippedByFreeze.has(prop)) return;

    scheduleComputed(instanceId);
};

/**
 * When a prop is updated (set or emit), add prop to computed waiting list.
 *
 * - At the end of current event loop fire computed.
 * - ComputedPropsQueue save all props for computed check.
 * - At this time we don't know if prop is a dependency.
 * - ComputedRunning is reset in fireComputed function.
 * - The same function is used both for current instance and binded instance.
 *
 * Note: addToComputedWaitList performs an additional map update even when called from setProp/setObj which have already
 * updated the state.
 *
 * This redundancy is intentional and acceptable:
 *
 * 1. The cost is negligible (shallow copy of ~15 properties)
 * 2. Maintains the autonomy of addToComputedWaitList for other entry points (emit)
 * 3. Avoids complications in passing pre-loaded state
 *
 * Atomicity is guaranteed by the single-threaded nature of JavaScript.
 *
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string} param.prop
 * @returns {void}
 */
export const addToComputedWaitList = ({ instanceId, prop }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const { computedPropsQueue, computedByProp } = state;
    if (!computedByProp.has(prop)) return;

    /**
     * Update computedPropsQueue.
     */
    computedPropsQueue.add(prop);
    updateMainMap(instanceId, {
        ...state,
        computedPropsQueue,
    });

    scheduleComputed(instanceId);
};

/**
 * Check for circular dependencies using DFS.
 *
 * - Creiamo un grafo completo delle dipendenze per assicurarci che tutte li chiavi ( dipendenze ) non riportino a
 *   targetProp.
 *
 * @example
 *     storeTest.computed(
 *     () => proxi.a,
 *     () => proxi.c + 1      // prop: 'a', keys: ['c']
 *     );
 *
 *     storeTest.computed(
 *     () => proxi.b,
 *     () => proxi.a + 1      // prop: 'b', keys: ['a']
 *     );
 *
 *     storeTest.computed(
 *     () => proxi.c,
 *     () => proxi.b + 1      // prop: 'c', keys: ['b']
 *     );
 *
 *     Dipendenze:
 *     a dipende da c
 *     b dipende da a
 *     c dipende da b
 *
 *     Verifica ciclo su c:
 *
 *     1. targetProp: c | targetKeys: [b]
 *     Quale computed calcola b? -> il computed con prop b (keys: [a])
 *
 *     2. targetProp: c | targetKeys: [a]
 *     Quale computed calcola a? -> il computed con prop a (keys: [c])
 *
 *     3. targetProp: c | targetKeys: [c]
 *     targetKeys include targetProp! -> dipendenza circolare
 *
 * @param {string} targetProp - La prop corrente da analizzare.
 * @param {string[]} targetKeys - Le chiavi correnti da analizzare.
 * @param {Set<{ prop: string; fn: (arg0: Record<string, any>) => void; keys: string[] }>} callbackComputed
 * @param {Set<string>} [visited] - Prop giá visitata.
 * @returns {boolean}
 */
const hasCircularDependencies = (
    targetProp,
    targetKeys,
    callbackComputed,
    visited = new Set()
) => {
    /**
     * Se una delle dipendenze è il target stesso, abbiamo una dipendenza circolare.
     *
     * - Le dipendenze possono attraversare piu computed.
     */
    if (targetKeys.includes(targetProp)) return true;

    for (const key of targetKeys) {
        /**
         * Se una prop è già stata esplorata in questo percorso, la saltiamo.
         *
         * - Evita loop infiniti nel grafo (es. a -> b -> a -> b ...)
         */
        if (visited.has(key)) continue;
        visited.add(key);

        /**
         * Trova il computed che produce questa key.
         *
         * - Se `key` è prodotta da un computed, dobbiamo esplorare le dipendenze di QUEL computed (ricorsione).
         * - Così seguiamo la catena: c dipende da b, b dipende da a, a dipende da c? -> CICLO!
         */
        const computedForKey = [...callbackComputed].find(
            ({ prop }) => prop === key
        );

        if (
            /**
             * Esplora ricorsivamente le dipendenze del computed trovato.
             *
             * - `targetProp` rimane fisso: è il computed che stiamo aggiungendo.
             * - Se nelle dipendenze transitive ritorna a `targetProp`, abbiamo un ciclo.
             * - `computedForKey.keys` sono le nuove dipendenze da esplorare.
             */
            computedForKey &&
            hasCircularDependencies(
                targetProp,
                computedForKey.keys,
                callbackComputed,
                visited
            )
        ) {
            return true;
        }
    }

    return false;
};

/**
 * Save callback in map store. Circular dependencies are already checked by `storeComputedEntryPoint`.
 *
 * @param {import('./type').MobStoreComputedAction} params
 * @returns {void}
 */
const storeComputedAction = ({ instanceId, prop, keys, fn }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const { callbackComputed, computedByProp } = state;

    /**
     * Per ogni key usata come dipendenza tracciamo la prop che il computed andrá a modificare.
     *
     * - Questo ci permetterá filtrare solo i computed da aggiornare senza dover filtrare da tutta la lista dei computed.
     * - Key -> proprietá usata all' interno della callback dei computed.
     * - Values -> proprietá che il computed andrá ad aggiornare.
     */
    for (const key of keys) {
        if (!computedByProp.has(key)) {
            computedByProp.set(key, new Set());
        }

        computedByProp.get(key)?.add(prop);
    }

    callbackComputed.add({
        prop,
        keys,
        fn,
    });

    updateMainMap(instanceId, {
        ...state,
        callbackComputed,
        computedByProp,
    });
};

/**
 * Initialize first computed values.
 *
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string[]} param.keys
 * @param {string} param.prop
 * @param {(arg0: { [key: string]: any }) => void} param.callback
 * @returns {void}
 */
const initializeComputedProp = ({ instanceId, prop, keys, callback }) => {
    const state = getStateFromMainMap(instanceId);
    if (!state) return;

    const { store, bindInstance, frozenProp, computedSkippedByFreeze } = state;

    /**
     * Target già congelato: il valore iniziale sarà saltato, si calcola quando la prop viene scongelata.
     */
    if (frozenProp.has(prop)) computedSkippedByFreeze.add(prop);

    /**
     * Merge current store with bindInstance.
     */
    const storeMerged = mergeStoreFromBindInstance({ store, bindInstance });

    /**
     * Create object with values for computed function.
     *
     * - Return a tuple [key, value],[key, value].
     * - Transform in an object {key, value}
     */
    const valuesObject = Object.fromEntries(
        keys
            .map((key) => {
                if (Object.hasOwn(storeMerged, key))
                    return [key, storeMerged[key]];
                return;
            })
            .filter((item) => item !== undefined)
    );

    /**
     * Get prop value.
     */
    const value = callback(valuesObject);

    /**
     * Update computed prop. On initialization will not fire callback or computed prop. Only update value This methods
     * update storeMap itself.
     */
    storeSetEntryPoint({
        instanceId,
        prop,
        value,
        fireCallback: false,
        clone: false,
        action: STORE_SET,
    });
};

/**
 * @param {Object} param
 * @param {string} param.instanceId
 * @param {string[]} param.keys
 * @param {string} param.prop
 * @param {(arg0: { [key: string]: any }) => void} param.callback
 * @returns {{ success: boolean }} - `success: false` se il computed è rifiutato: non scrive e non notifica nulla.
 */
export const storeComputedEntryPoint = ({
    instanceId,
    prop,
    keys,
    callback,
}) => {
    /**
     * Only one computed per prop is allowed.
     */
    const isComputed = checkIfPropIsComputed({
        instanceId,
        prop,
    });

    if (isComputed) return { success: false };

    const state = getStateFromMainMap(instanceId);
    if (!state) return { success: false };

    /**
     * Target inesistente, o di uno store collegato: non sarebbe mai scrivibile.
     */
    if (!Object.hasOwn(state.store, prop)) {
        storeSetWarning(prop, getLogStyle());
        return { success: false };
    }

    /**
     * If there is no dependencies get keys from proxi used in callback.
     */
    const keysDetected =
        keys.length === 0
            ? (() => {
                  initializeCurrentDependencies();
                  callback({});
                  return getCurrentDependencies();
              })()
            : keys;

    /**
     * Dipendenze circolari: controllo prima di calcolare, un computed rifiutato non deve toccare il target.
     */
    if (hasCircularDependencies(prop, keysDetected, state.callbackComputed)) {
        storeComputedKeyUsedWarning(keysDetected, getLogStyle());
        return { success: false };
    }

    /**
     * Valorize computed first time without callback.
     */
    initializeComputedProp({
        instanceId,
        prop,
        keys: keysDetected,
        callback,
    });

    /**
     * Update callbackComputed.
     */
    storeComputedAction({
        instanceId,
        prop,
        keys: keysDetected,
        fn: callback,
    });

    return { success: true };
};
