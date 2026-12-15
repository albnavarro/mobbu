/**
 * Coerenza dello stato interno di repeat e invalidate. Gira NEL BROWSER.
 *
 * I test di memoria confrontano solo le `size` delle mappe: non vedono un id vecchio rimasto dentro un array di
 * `repeatIdsMap` (la chiave è il componente, la size non cambia), un'istanza registrata sotto lo scope sbagliato, né
 * dati dell'istanza scollegati dal DOM. Questo controllo legge il contenuto delle mappe e lo confronta con il rendering.
 *
 * Invarianti (a code ferme, `settleQueues()`):
 *
 * - **Mappe degli id ↔ mappe delle istanze** (repeat e invalidate): ogni chiave di `repeatIdsMap`/`invalidateIdsMap` è
 *   un componente vivo; ogni id compare una sola volta, ha la sua istanza, e sta nell'array del suo `scopeId`; ogni
 *   istanza è registrata nell'array del suo `scopeId`. Un array vuoto è ammesso (componente che ha avuto moduli e ora
 *   non più: la chiave sparisce con il componente).
 * - **Istanza**: `initialized`, host (`<mobjs-repeat>`/`<mobjs-invalidate>`) consumato, contenitore (`element`)
 *   collegato al DOM e dentro l'elemento del componente scope; le
 *   prop osservate esistono nello stato dello scope; `unsubscribe` è una funzione (repeat) o un array lungo quanto
 *   `observed` (invalidate). Ogni modulo ha un contenitore dedicato (repeat.json, invalidate.json): nessun contenitore
 *   condiviso tra due moduli.
 * - **Repeat vs DOM**: il contenitore ha un figlio per voce di `currentData` (una radice per item). `currentData` è una
 *   sottosequenza ordinata dello stato osservato (uguale senza key, deduplicata per key). `componentChildren` coincide
 *   con i componenti di `componentMap` che hanno `componentRepeatId` uguale; per ognuno la radice dell'item
 *   (`repeaterInnerWrap ?? element`) è figlia diretta del contenitore e `currentRepeaterState` ha l'indice di quella
 *   radice e il valore `currentData[indice]`. `nativeDOMChildren` coincide in ordine con i figli del
 *   contenitore (indice e valore di `currentData`); con contenitore condiviso non trattiene nodi fuori dal contenitore.
 * - **Componenti**: nessun componente di `componentMap` con l'elemento staccato dal DOM (es. componenti di un render
 *   precedente di invalidate non distrutti).
 * - **Proxi `current` ↔ stato salvato** (solo per gli item registrati con `trackRepeatProxi`): il proxi passato al
 *   `render` dell'item in posizione `i` restituisce `index === i` e `value` uguale a `currentData[i]`, e coincide con
 *   `currentRepeaterState` di ogni componente dell'item. I nodi nativi hanno solo il proxi (nessun
 *   `currentRepeaterState`, `delegateEvents` non passa value/index). Il proxi non è salvato dalla
 *   libreria (closure passata al render, ricalcola da `currentData` a ogni lettura): il test lo registra e lega il token
 *   alla radice dell'item, con l'attributo `PROXI_TOKEN_ATTR` (nodi nativi, wrapper) o la prop `PROXI_TOKEN_PROP` via
 *   `staticProps` (componente radice dell'item). Lo leggono `bindProps`/`bindObject`/`bindText` del render;
 *   `currentRepeaterState` lo leggono `bindEvents`/`delegateEvents` e `bindProps` (secondo e terzo argomento della
 *   callback): un disallineamento fa vedere un item e riportare un altro.
 *
 * Spec: docs/data/mob-js/{repeat,invalidate}.json; test/docs/MOB-JS.md §5.
 */
import { MobJsInternal } from '@mobJs';
import { settleQueues } from './mob-js-app.js';

/** Prop (da dichiarare nel componente, passata con `staticProps`) con il token del proxi dell'item. */
export const PROXI_TOKEN_PROP = 'proxiToken';

/** Attributo con il token del proxi sulla radice nativa (o wrapper) dell'item. */
export const PROXI_TOKEN_ATTR = 'data-proxi-token';

/**
 * Proxi `current` registrati dai render dei test, per token.
 *
 * @type {Map<string, Record<string, any>>}
 */
export const repeatProxiRegistry = new Map();

let proxiChecks = 0;

/**
 * Registra il proxi `current` ricevuto dal `render` di un repeat e restituisce il token da legare alla radice
 * dell'item (`PROXI_TOKEN_ATTR` o `staticProps({ [PROXI_TOKEN_PROP]: token })`).
 *
 * @param {Record<string, any>} current
 * @returns {string}
 */
export const trackRepeatProxi = (current) => {
    const token = `proxi-${repeatProxiRegistry.size}`;
    repeatProxiRegistry.set(token, current);
    return token;
};

/**
 * Numero di item il cui proxi è stato confrontato dall'ultima chiamata (controllo che si misuri qualcosa).
 *
 * @returns {number}
 */
export const takeProxiCheckCount = () => {
    const count = proxiChecks;
    proxiChecks = 0;
    return count;
};

/**
 * Uguaglianza profonda per dati di stato (primitivi, array, oggetti semplici).
 *
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
const deepEqual = (a, b) => {
    if (Object.is(a, b)) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b)
        return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    return (
        keysA.length === keysB.length &&
        keysA.every((key) => deepEqual(a[key], b[key]))
    );
};

/**
 * `sub` è una sottosequenza ordinata di `list` (uguaglianza profonda).
 *
 * @param {any[]} sub
 * @param {any[]} list
 * @returns {boolean}
 */
const isOrderedSubsequence = (sub, list) => {
    let cursor = 0;
    return sub.every((item) => {
        while (cursor < list.length && !deepEqual(list[cursor], item)) cursor++;
        if (cursor >= list.length) return false;
        cursor++;
        return true;
    });
};

/** @param {any} value */
const short = (value) => {
    const text = JSON.stringify(value);
    return text && text.length > 80 ? `${text.slice(0, 77)}...` : text;
};

/**
 * Mappa degli id ↔ mappa delle istanze, e controlli comuni dell'istanza.
 *
 * @param {object} params
 * @param {'repeat' | 'invalidate'} params.name
 * @param {Map<string, Record<string, string>[]>} params.idsMap
 * @param {Map<string, any>} params.instancesMap
 * @param {string} params.idField
 * @param {string[]} params.problems
 */
const checkMaps = ({ name, idsMap, instancesMap, idField, problems }) => {
    const { componentMap } = MobJsInternal;

    /** @type {Map<string, string>} moduleId → chiave (scopeId) dell'array in cui compare */
    const registeredIn = new Map();

    for (const [scopeId, list] of idsMap) {
        if (!componentMap.has(scopeId))
            problems.push(
                `${name}IdsMap: chiave ${scopeId} non è un componente vivo (${list.length} id)`
            );

        for (const entry of list) {
            const moduleId = entry[idField];
            if (registeredIn.has(moduleId)) {
                problems.push(
                    `${name}IdsMap: ${moduleId} compare più volte (${registeredIn.get(moduleId)}, ${scopeId})`
                );
                continue;
            }
            registeredIn.set(moduleId, scopeId);
            if (!instancesMap.has(moduleId))
                problems.push(
                    `${name}IdsMap[${scopeId}]: ${moduleId} senza istanza in ${name}InstancesMap`
                );
        }
    }

    for (const [moduleId, instance] of instancesMap) {
        const label = `${name} ${moduleId}`;
        const { scopeId, element, host, initialized, observed, unsubscribe } =
            instance;

        if (registeredIn.get(moduleId) !== scopeId)
            problems.push(
                `${label}: scopeId ${scopeId} ma registrato in ${name}IdsMap[${registeredIn.get(moduleId) ?? '—'}]`
            );

        if (!initialized) problems.push(`${label}: non inizializzato`);

        if (host) problems.push(`${label}: host <mobjs-${name}> non consumato`);

        if (!element) {
            problems.push(`${label}: nessun contenitore`);
        } else if (!element.isConnected) {
            problems.push(`${label}: contenitore staccato dal DOM`);
        }

        const scope = componentMap.get(scopeId ?? '');
        if (!scope) {
            problems.push(
                `${label}: scopeId ${scopeId} non è un componente vivo`
            );
            continue;
        }

        if (element && !scope.element.contains(element))
            problems.push(
                `${label}: contenitore fuori dall'elemento dello scope ${scopeId}`
            );

        const state = scope.state.get();
        const observedList = name === 'repeat' ? [observed] : observed;
        for (const prop of observedList) {
            if (!(prop in state))
                problems.push(
                    `${label}: prop osservata ${prop} assente nello stato dello scope`
                );
        }

        if (name === 'repeat' && typeof unsubscribe !== 'function')
            problems.push(`${label}: unsubscribe non è una funzione`);

        if (
            name === 'invalidate' &&
            (!Array.isArray(unsubscribe) ||
                unsubscribe.length !== observed.length ||
                !unsubscribe.every((fn) => typeof fn === 'function'))
        )
            problems.push(
                `${label}: unsubscribe ${Array.isArray(unsubscribe) ? unsubscribe.length : typeof unsubscribe} per ${observed.length} prop osservate`
            );
    }
};

/**
 * Contenuto di un'istanza di repeat rispetto al DOM e allo stato.
 *
 * @param {string} repeatId
 * @param {any} instance
 * @param {Map<string, string[]>} componentsByRepeatId
 * @param {Set<string>} sharedContainerScopes
 * @param {string[]} problems
 */
const checkRepeatContent = (
    repeatId,
    instance,
    componentsByRepeatId,
    sharedContainerScopes,
    problems
) => {
    const { componentMap } = MobJsInternal;
    const label = `repeat ${repeatId}`;
    const {
        element,
        scopeId,
        observed,
        currentData,
        componentChildren,
        nativeDOMChildren,
    } = instance;
    if (!element?.isConnected) return;

    const children = [...element.children];

    /*
     * Contenitore condiviso con altri nodi (fuori dalla regola del contenitore dedicato, voluto dal test): figli e voci
     * non sono 1:1, salta i controlli che contano o ordinano i figli.
     */
    const dedicated = !sharedContainerScopes.has(
        componentMap.get(scopeId)?.componentName ?? ''
    );

    if (dedicated && children.length !== currentData.length)
        problems.push(
            `${label}: ${children.length} figli nel contenitore per ${currentData.length} voci di currentData`
        );

    const stateValue = componentMap.get(scopeId)?.state.get()?.[observed];
    if (
        Array.isArray(stateValue) &&
        !isOrderedSubsequence(currentData, stateValue)
    )
        problems.push(
            `${label}: currentData ${short(currentData)} non deriva dallo stato ${observed} ${short(stateValue)}`
        );

    /* componentChildren ↔ componentMap */
    const childSet = new Set(componentChildren);
    if (childSet.size !== componentChildren.length)
        problems.push(`${label}: componentChildren con id duplicati`);

    const expected = componentsByRepeatId.get(repeatId) ?? [];
    const missing = expected.filter((id) => !childSet.has(id));
    if (missing.length > 0)
        problems.push(
            `${label}: componenti con componentRepeatId ${repeatId} assenti da componentChildren: ${missing.join()}`
        );

    for (const id of componentChildren) {
        const component = componentMap.get(id);
        if (!component) {
            problems.push(
                `${label}: componentChildren contiene ${id}, non più in componentMap`
            );
            continue;
        }

        if (component.componentRepeatId !== repeatId)
            problems.push(
                `${label}: componentChildren contiene ${id} con componentRepeatId ${component.componentRepeatId}`
            );

        const root = component.repeaterInnerWrap ?? component.element;
        const index = children.indexOf(root);
        if (index === -1) {
            problems.push(
                `${label}: la radice dell'item del componente ${id} non è figlia del contenitore`
            );
            continue;
        }

        const { currentRepeaterState } = component;
        if (currentRepeaterState?.index !== index)
            problems.push(
                `${label}: componente ${id} in posizione ${index} con currentRepeaterState.index ${currentRepeaterState?.index}`
            );

        if (!deepEqual(currentRepeaterState?.current, currentData[index]))
            problems.push(
                `${label}: componente ${id} in posizione ${index}, current ${short(currentRepeaterState?.current)} ≠ currentData ${short(currentData[index])}`
            );
    }

    /* nativeDOMChildren */
    if (dedicated) {
        /*
         * Item con componenti: la radice salvata non si usa, e può essere ancora il segnaposto di un componente
         * asincrono, sostituito dopo il salvataggio.
         */
        const componentRoots = new Set(
            componentChildren.map((/** @type {string} */ id) => {
                const component = componentMap.get(id);
                return component?.repeaterInnerWrap ?? component?.element;
            })
        );

        if (nativeDOMChildren.length !== children.length)
            problems.push(
                `${label}: ${nativeDOMChildren.length} nativeDOMChildren per ${children.length} figli del contenitore`
            );

        for (const [position, item] of nativeDOMChildren.entries()) {
            if (
                item.element !== children[position] &&
                !componentRoots.has(children[position])
            )
                problems.push(
                    `${label}: nativeDOMChildren[${position}] non è il figlio ${position} del contenitore`
                );
            if (item.index !== position)
                problems.push(
                    `${label}: nativeDOMChildren[${position}].index ${item.index}`
                );
            if (!deepEqual(item.value, currentData[position]))
                problems.push(
                    `${label}: nativeDOMChildren[${position}].value ${short(item.value)} ≠ currentData ${short(currentData[position])}`
                );
        }
    } else {
        const outside = nativeDOMChildren.filter(
            (/** @type {any} */ item) => !children.includes(item.element)
        );
        if (outside.length > 0)
            problems.push(
                `${label}: nativeDOMChildren trattiene ${outside.length} nodi fuori dal contenitore`
            );
    }

    if (dedicated)
        checkRepeatProxi({
            label,
            children,
            currentData,
            componentChildren,
            problems,
        });
};

/**
 * Proxi `current` registrati ↔ posizione nel DOM, `currentData`, `currentRepeaterState`. I nodi nativi hanno solo il
 * proxi (nessun `currentRepeaterState`; `nativeDOMChildren` è un registro interno, già confrontato con `currentData`).
 *
 * @param {object} params
 * @param {string} params.label
 * @param {Element[]} params.children
 * @param {any[]} params.currentData
 * @param {string[]} params.componentChildren
 * @param {string[]} params.problems
 */
const checkRepeatProxi = ({
    label,
    children,
    currentData,
    componentChildren,
    problems,
}) => {
    const { componentMap } = MobJsInternal;

    /* Componenti dell'item, per radice. */
    /** @type {Map<Element, any[]>} */
    const componentsByRoot = new Map();
    for (const id of componentChildren) {
        const component = componentMap.get(id);
        if (!component) continue;
        const root = component.repeaterInnerWrap ?? component.element;
        componentsByRoot.set(root, [
            ...(componentsByRoot.get(root) ?? []),
            component,
        ]);
    }

    for (const [index, root] of children.entries()) {
        const components = componentsByRoot.get(root) ?? [];
        const token =
            root.getAttribute(PROXI_TOKEN_ATTR) ??
            components
                .map((component) => component.state.get()?.[PROXI_TOKEN_PROP])
                .find(Boolean);
        if (!token) continue;

        const proxi = repeatProxiRegistry.get(token);
        if (!proxi) {
            problems.push(
                `${label}: item ${index}, token ${token} non registrato`
            );
            continue;
        }
        proxiChecks++;

        const proxiIndex = proxi.index;
        const proxiValue = proxi.value;
        const at = `${label}: item in posizione ${index}`;

        if (proxiIndex !== index)
            problems.push(`${at}, proxi.index ${proxiIndex}`);

        if (!deepEqual(proxiValue, currentData[index]))
            problems.push(
                `${at}, proxi.value ${short(proxiValue)} ≠ currentData ${short(currentData[index])}`
            );

        for (const component of components) {
            const { currentRepeaterState } = component;
            if (
                currentRepeaterState?.index !== proxiIndex ||
                !deepEqual(currentRepeaterState?.current, proxiValue)
            )
                problems.push(
                    `${at}, componente ${component.id}: currentRepeaterState ${short(currentRepeaterState)} ≠ proxi ${short({ current: proxiValue, index: proxiIndex })}`
                );
        }
    }
};

/**
 * @typedef {object} ModulesCheckOptions
 * @property {string[]} [sharedContainerScopes] - Tag dei componenti i cui repeat condividono di proposito il
 *   contenitore con altri nodi (contro la regola del contenitore dedicato): per quei repeat niente controllo 1:1 tra figli
 *   del contenitore e voci di `currentData`, né dell'ordine di `nativeDOMChildren`.
 */

/**
 * Elenco delle violazioni degli invarianti (vuoto se tutto è coerente). Da chiamare a code ferme.
 *
 * @param {ModulesCheckOptions} [options]
 * @returns {string[]}
 */
export const checkModulesConsistency = ({
    sharedContainerScopes = [],
} = {}) => {
    const {
        componentMap,
        repeatIdsMap,
        repeatInstancesMap,
        invalidateIdsMap,
        invalidateInstancesMap,
    } = MobJsInternal;

    /** @type {string[]} */
    const problems = [];

    checkMaps({
        name: 'repeat',
        idsMap: repeatIdsMap,
        instancesMap: repeatInstancesMap,
        idField: 'repeatId',
        problems,
    });
    checkMaps({
        name: 'invalidate',
        idsMap: invalidateIdsMap,
        instancesMap: invalidateInstancesMap,
        idField: 'invalidateId',
        problems,
    });

    /* Contenitori dedicati: nessun elemento condiviso tra due moduli. */
    /** @type {Map<Element, string>} */
    const owners = new Map();
    const modules = [
        ...[...repeatInstancesMap].map(([id, { element }]) => ({
            label: `repeat ${id}`,
            element,
        })),
        ...[...invalidateInstancesMap].map(([id, { element }]) => ({
            label: `invalidate ${id}`,
            element,
        })),
    ];
    for (const { label, element } of modules) {
        if (!element) continue;
        const owner = owners.get(element);
        if (owner) {
            problems.push(`${owner} e ${label} condividono il contenitore`);
        } else {
            owners.set(element, label);
        }
    }

    /* Componenti: indice per repeat e componenti staccati. */
    /** @type {Map<string, string[]>} */
    const componentsByRepeatId = new Map();
    for (const [id, component] of componentMap) {
        if (!component.element?.isConnected)
            problems.push(
                `componente ${id} (${component.componentName}) in componentMap con l'elemento staccato dal DOM`
            );
        const { componentRepeatId } = component;
        if (componentRepeatId)
            componentsByRepeatId.set(componentRepeatId, [
                ...(componentsByRepeatId.get(componentRepeatId) ?? []),
                id,
            ]);
    }

    for (const [repeatId, instance] of repeatInstancesMap)
        checkRepeatContent(
            repeatId,
            instance,
            componentsByRepeatId,
            new Set(sharedContainerScopes),
            problems
        );

    return problems;
};

/**
 * Attende le code ferme e lancia con l'elenco delle violazioni. Pensato per `afterEach(assertModulesConsistent)` e
 * per i passi intermedi dei test.
 *
 * @param {ModulesCheckOptions} [options]
 * @returns {Promise<void>}
 */
export const assertModulesConsistent = async (options) => {
    await settleQueues();
    const problems = checkModulesConsistency(options);
    if (problems.length > 0)
        throw new Error(
            `stato interno di repeat/invalidate incoerente:\n${problems.join('\n')}`
        );
};
