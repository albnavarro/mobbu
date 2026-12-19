import { ARRAY, isPlainObject, MAP, SET, TYPE_IS_ANY } from './store-type';

/**
 * `has`: una chiave assente e una con valore `undefined` danno lo stesso `get` (INCOERENZA 86).
 *
 * @param {Map<any, any>} m1
 * @param {Map<any, any>} m2
 * @returns {boolean}
 */
const areMapsEqual = (m1, m2) =>
    m1.size === m2.size &&
    m1.keys().every((key) => m2.has(key) && m1.get(key) === m2.get(key));

/**
 * @param {Set<any>} a
 * @param {Set<any>} b
 * @returns {boolean}
 */
const areSetsEqual = (a, b) =>
    a.size === b.size && [...a].every((value) => b.has(value));

/**
 * Confronta due array per uguaglianza posizionale.
 *
 * L'ordine degli elementi è significativo: due array sono uguali solo se hanno la stessa lunghezza e ogni elemento
 * nella stessa posizione è uguale.
 *
 * - Utilizza esclusivamente `areObjectsEqual` per il confronto degli elementi.
 * - Questa funzione è sufficiente per tutti i tipi: per primitive esegue un veloce strict equality (===), per oggetti
 *   esegue deep comparison ricorsiva.
 *
 * @param {any[]} a
 * @param {any[]} b
 * @returns {boolean}
 */
const areArrayEquals = (a, b) => {
    /**
     * Lunghezze diverse = non possono essere uguali
     */
    if (a.length !== b.length) return false;

    /**
     * Confronto posizionale:
     *
     * - Ogni elemento deve corrispondere alla stessa index
     */
    for (const [i, element] of a.entries()) {
        if (!areObjectsEqual(element, b[i])) {
            return false;
        }
    }

    return true;
};

/**
 * Deep comparison of two values. Optimized for performance with early exits and circular reference protection.
 *
 * @param {any} a
 * @param {any} b
 * @param {WeakMap<object, WeakSet<object>>} [seen] - Circular reference tracker
 * @returns {boolean}
 */
const areObjectsEqual = (a, b, seen = new WeakMap()) => {
    /**
     * Same reference (includes both null, both undefined, same object)
     */
    if (a === b) return true;

    /**
     * One is null/undefined, the other is not
     */
    if (a == null || b == null) return false;

    /**
     * Different types
     */
    const typeA = typeof a;
    const typeB = typeof b;
    /**
     * Primitives (already checked === above, so they're different)
     */
    if (typeA !== typeB || typeA !== 'object') return false;

    /**
     * Circular reference protection
     */
    if (seen.has(a)) {
        const seenSet = seen.get(a);
        if (seenSet?.has(b)) return true;
    }

    /**
     * Track this comparison
     */
    if (!seen.has(a)) seen.set(a, new WeakSet());
    seen.get(a)?.add(b);

    /**
     * Arrays - positional comparison (order matters)
     */
    const isArrayA = Array.isArray(a);
    const isArrayB = Array.isArray(b);
    if (isArrayA !== isArrayB) return false;

    if (isArrayA) {
        if (a.length !== b.length) return false;
        for (const [i, element] of a.entries()) {
            if (!areObjectsEqual(element, b[i], seen)) return false;
        }
        return true;
    }

    /**
     * Date
     */
    if (a instanceof Date && b instanceof Date) {
        return a.getTime() === b.getTime();
    }
    if (a instanceof Date || b instanceof Date) return false;

    /**
     * RegExp
     */
    if (a instanceof RegExp && b instanceof RegExp) {
        return a.source === b.source && a.flags === b.flags;
    }

    if (a instanceof RegExp || b instanceof RegExp) return false;

    /**
     * Map
     */
    if (a instanceof Map && b instanceof Map) {
        if (a.size !== b.size) return false;
        for (const [key, val] of a) {
            if (!b.has(key) || !areObjectsEqual(val, b.get(key), seen)) {
                return false;
            }
        }
        return true;
    }
    if (a instanceof Map || b instanceof Map) return false;

    /**
     * Set
     */
    if (a instanceof Set && b instanceof Set) {
        if (a.size !== b.size) return false;
        for (const val of a) {
            if (!b.has(val)) return false;
        }
        return true;
    }

    /**
     * Istanze di classe e oggetti nativi: uguali solo se sono lo stesso riferimento, già controllato sopra.
     */
    if (!isPlainObject(a) || !isPlainObject(b)) return false;

    /**
     * Plain objects
     */
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;

    for (const key of keysA) {
        if (
            !Object.prototype.hasOwnProperty.call(b, key) ||
            !areObjectsEqual(a[key], b[key], seen)
        )
            return false;
    }

    return true;
};

/**
 * Confronto usato da `__skipEqual` e, nei gruppi, per decidere se chiamare `__transform`.
 *
 * - I valori possono non essere del tipo dichiarato: il valore iniziale resta nello store anche se sbagliato, e nei gruppi
 *   il confronto precede il controllo del tipo. Con Array, Map e Set due valori non entrambi del tipo dichiarato sono
 *   diversi: il `set` prosegue ed è il controllo del tipo a dare il warning (INCOERENZA 86).
 *
 * @param {any} type
 * @param {any} oldValue
 * @param {any} newValue
 * @returns {boolean}
 */
export const checkEquality = (type, oldValue, newValue) => {
    switch (type) {
        case TYPE_IS_ANY: {
            return areObjectsEqual(oldValue, newValue);
        }

        case ARRAY:
        case Array: {
            return (
                Array.isArray(oldValue) &&
                Array.isArray(newValue) &&
                areArrayEquals(oldValue, newValue)
            );
        }

        case SET:
        case Set: {
            return (
                oldValue instanceof Set &&
                newValue instanceof Set &&
                areSetsEqual(oldValue, newValue)
            );
        }

        case MAP:
        case Map: {
            return (
                oldValue instanceof Map &&
                newValue instanceof Map &&
                areMapsEqual(oldValue, newValue)
            );
        }

        default: {
            return oldValue === newValue;
        }
    }
};
