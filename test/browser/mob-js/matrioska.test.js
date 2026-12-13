/**
 * Pagine `#matrioska-repeat` e `#matrioska-invalidate` dell'app (componenti reali di `src/js/component/pages/matrioska`):
 * repeat/invalidate annidati su tre livelli nello stesso componente, con componenti in ogni item. Gira NEL BROWSER.
 *
 * Non-regressione della correzione di INCOERENZA 27 (moduli annidati distrutti con l'item): qui i moduli interni stanno
 * in un `div.level--N` dentro `MatrioskaItem`, non direttamente nella root dell'item, quindi la forma della 27 non c'è.
 * Si verifica che crescita/calo dei tre livelli e gli aggiornamenti di `counter` (bindProps verso tutti gli item) non
 * lascino residui: mappe di `MobJsInternal` e watcher dello store della pagina tornano ai valori iniziali.
 *
 * Il componente si monta senza `matrioska_repeat_page`/`matrioska_invalidate_page` (`src/js/pages/matrioska`), che
 * sotto il breakpoint tablet mostrano `OnlyTablet`.
 *
 * Spec: test/docs/INCOERENZE.md §27; test/docs/MOB-JS.md §7 "Ciclo di vita e memoria".
 */
import { MobJsInternal, htmlObject } from '@mobJs';
import { storeMap } from '../../../src/js/mob/mob-core/store/store-map.js';
import {
    MatrioskaInvalidate,
    MatrioskaRepeat,
} from '../../../src/js/component/pages/matrioska/definition.js';
import { MatrioskaItem } from '../../../src/js/component/pages/matrioska/item/definition.js';
import { DynamicListButton } from '../../../src/js/component/pages/dynamic-list/button/definition.js';
import {
    afterEach,
    test,
    eq,
    ok,
    settle,
    done,
} from '../../infra/browser-harness.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';
import { mountApp, navigate } from '../../infra/mob-js-app.js';

/**
 * Size di tutte le Map/Set di MobJsInternal più i contatori di repeat/invalidate attivi (come `memory.test.js`).
 *
 * @returns {Record<string, number>}
 */
const internalSizes = () => {
    /** @type {Record<string, number>} */
    const sizes = {};
    for (const [name, value] of Object.entries(MobJsInternal)) {
        if (value instanceof Map || value instanceof Set)
            sizes[name] = value.size;
    }
    sizes.activeRepeater = MobJsInternal.getNumberOfActiveRepeater();
    sizes.activeInvalidate = MobJsInternal.getNumberOfActiveInvalidate();
    sizes.slotPlaceholderSize = MobJsInternal.getSlotPlaceholderSize();
    return sizes;
};

/**
 * Store della pagina montata (unica istanza con quel tag).
 *
 * @param {string} tag
 * @returns {any}
 */
const pageStore = (tag) => {
    const entries = [...MobJsInternal.componentMap.values()].filter(
        (/** @type {any} */ item) => item.componentName === tag
    );
    eq(entries.length, 1, `istanze di ${tag}`);
    return entries[0].state;
};

/**
 * Size interne più i watcher per prop dello store della pagina (prefisso `watch:`).
 *
 * @param {string} tag
 * @returns {Record<string, number>}
 */
const snapshot = (tag) => {
    const sizes = internalSizes();
    const state = storeMap.get(pageStore(tag).getId());
    for (const [prop, map] of state.watcherByProp)
        sizes[`watch:${prop}`] = map.size;
    return sizes;
};

/**
 * @param {Record<string, number>} actual
 * @param {Record<string, number>} expected
 * @param {string} label
 */
const sameSizes = (actual, expected, label) => {
    const diff = Object.keys({ ...actual, ...expected })
        .filter((key) => (actual[key] ?? 0) !== (expected[key] ?? 0))
        .map((key) => `${key}: ${expected[key] ?? 0} → ${actual[key] ?? 0}`);
    if (diff.length > 0)
        throw new Error(`${label}, size diverse:\n${diff.join('\n')}`);
};

let nextKey = 100;

/** @param {number} length */
const list = (length) =>
    Array.from({ length }, () => {
        nextKey++;
        return { key: nextKey, value: `v${nextKey}` };
    });

/**
 * @param {string} tag
 * @param {'level1' | 'level2' | 'level3'} prop
 * @param {number} length
 */
const setLevel = async (tag, prop, length) => {
    pageStore(tag).set(prop, list(length));
    await settle();
    await assertModulesConsistent();
};

await mountApp({
    components: [
        MatrioskaRepeat,
        MatrioskaInvalidate,
        MatrioskaItem,
        DynamicListButton,
    ],
    routes: [
        {
            hash: 'home',
            layout: () => htmlObject({ className: 'home', content: 'home' }),
            props: {},
        },
        {
            hash: 'matrioska-repeat',
            layout: () => htmlObject({ component: MatrioskaRepeat }),
            props: {},
        },
        {
            hash: 'matrioska-invalidate',
            layout: () => htmlObject({ component: MatrioskaInvalidate }),
            props: {},
        },
        { hash: 'pageNotFound', layout: () => '404', props: {} },
    ],
    options: { pageNotFound: 'pageNotFound' },
});

afterEach(assertModulesConsistent);

const initial = internalSizes();

/** Item per livello: `.is-3` sono due per item del terzo livello. */
const counts = () => ({
    l1: document.querySelectorAll('.is-1').length,
    l2: document.querySelectorAll('.is-2').length,
    l3: document.querySelectorAll('.is-3').length,
});

for (const [route, tag] of [
    ['matrioska-repeat', 'page-matrioska-repeat'],
    ['matrioska-invalidate', 'page-matrioska-invalidate'],
]) {
    await test(`${route}: livelli che crescono e tornano alla size iniziale, nessun residuo`, async () => {
        await navigate(route);
        const store = pageStore(tag);
        const { level1, level2, level3 } = store.get();
        const start = snapshot(tag);

        for (let round = 0; round < 2; round++) {
            await setLevel(tag, 'level1', 4);
            await setLevel(tag, 'level2', 4);
            await setLevel(tag, 'level3', 4);
            const grown = counts();
            eq(grown.l1, 4, 'item di primo livello');
            eq(grown.l2, 4 * 4, 'item di secondo livello');
            eq(grown.l3, 4 * 4 * 4 * 2, 'item di terzo livello');
            ok(
                internalSizes().componentMap > start.componentMap,
                'componenti in più a livelli pieni'
            );

            // Calo in ordine diverso dalla crescita: prima l'esterno, poi gli interni.
            await setLevel(tag, 'level1', level1.length);
            await setLevel(tag, 'level3', level3.length);
            await setLevel(tag, 'level2', level2.length);
            sameSizes(snapshot(tag), start, `giro ${round}`);
        }

        // Svuotamento completo del primo livello e ripristino.
        await setLevel(tag, 'level1', 0);
        eq(counts().l1, 0, 'primo livello vuoto');
        await setLevel(tag, 'level1', level1.length);
        sameSizes(
            snapshot(tag),
            start,
            'primo livello svuotato e ripristinato'
        );
    });

    await test(`${route}: aggiornamenti di counter (bindProps verso tutti gli item) non accumulano`, async () => {
        const store = pageStore(tag);
        await setLevel(tag, 'level1', 3);
        await setLevel(tag, 'level2', 3);
        const reference = snapshot(tag);
        for (let i = 0; i < 5; i++) {
            store.update('counter', (/** @type {number} */ value) => value + 1);
            await settle();
        }
        sameSizes(snapshot(tag), reference, 'dopo 5 incrementi');
    });

    await test(`${route}: cambio rotta, size interne iniziali`, async () => {
        await navigate('home');
        sameSizes(internalSizes(), initial, 'rotta home');
    });
}

done();
