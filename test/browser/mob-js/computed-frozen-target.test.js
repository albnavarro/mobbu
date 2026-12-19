/**
 * Repeat e invalidate che osservano una prop calcolata (`computed`), con una dipendenza che cambia durante il loro
 * aggiornamento. Gira NEL BROWSER.
 *
 * Caso tipo: lista filtrata, `filter` → computed `visible` → repeat. Durante l'aggiornamento MobJs congela `visible`
 * (ARCHITETTURA.md di MobJs §7.3). Il computed ricalcola, ma la scrittura sul target congelato è saltata: a fine
 * aggiornamento `visible` e il DOM devono comunque corrispondere all'ultimo `filter`.
 *
 * Spec: src/js/mob/mob-core/store/doc/ARCHITETTURA.md §9, §14 O2.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { done, test, eq, settle } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ALL = ['a', 'ab', 'abc', 'b', 'bc'];

/** @param {string} filter */
const expected = (filter) => ALL.filter((id) => id.includes(filter)).join();

/** @type {Record<string, Record<string, any>>} */
const paramsByTag = {};

const BEFORE_UPDATE = 20;

/**
 * `asyncRow`: ogni riga contiene un componente con funzione asincrona, il parse tiene aperto l'aggiornamento.
 *
 * @type {{ tag: string; module: 'repeat' | 'invalidate'; delay: number; asyncRow?: boolean }[]}
 */
const VARIANTS = [
    { tag: 'test-computed-repeat', module: 'repeat', delay: 0 },
    {
        tag: 'test-computed-repeat-slow',
        module: 'repeat',
        delay: BEFORE_UPDATE,
    },
    {
        tag: 'test-computed-repeat-async-row',
        module: 'repeat',
        delay: 0,
        asyncRow: true,
    },
    { tag: 'test-computed-invalidate', module: 'invalidate', delay: 0 },
    {
        tag: 'test-computed-invalidate-slow',
        module: 'invalidate',
        delay: BEFORE_UPDATE,
    },
];

const AsyncRow = MobJs.createComponent({
    tag: 'test-computed-async-row',
    component: async () => {
        await wait(BEFORE_UPDATE);
        return htmlObject({ className: 'async-row' });
    },
});

const hosts = VARIANTS.map(({ tag, module, delay, asyncRow }) =>
    MobJs.createComponent({
        tag,
        component: (params) => {
            paramsByTag[tag] = params;
            const { repeat, invalidate, computed, getState } = params;
            computed(
                'visible',
                ({ filter }) =>
                    ALL.filter((id) => id.includes(filter)).map((id) => ({
                        id,
                    })),
                ['filter']
            );
            const hook =
                delay > 0 ? { beforeUpdate: async () => wait(delay) } : {};
            return htmlObject({
                className: tag,
                content:
                    module === 'repeat'
                        ? repeat({
                              observe: 'visible',
                              key: 'id',
                              ...hook,
                              render: ({ current }) =>
                                  htmlObject({
                                      className: `${tag}-row`,
                                      content: asyncRow
                                          ? [
                                                current.value.id,
                                                { component: AsyncRow },
                                            ]
                                          : current.value.id,
                                  }),
                          })
                        : invalidate({
                              observe: ['visible'],
                              ...hook,
                              render: () =>
                                  htmlObject({
                                      content: getState().visible.map(
                                          ({ id }) => ({
                                              className: `${tag}-row`,
                                              content: id,
                                          })
                                      ),
                                  }),
                          }),
            });
        },
        state: {
            filter: '',
            visible: { __value: [], __type: Array },
        },
    })
);

await mountApp({
    components: [AsyncRow, ...hosts],
    layout: () =>
        htmlObject({ content: hosts.map((component) => ({ component })) }),
});

/** @param {string} tag */
const read = (tag) => {
    const p = paramsByTag[tag];
    const { filter, visible } = p.getState();
    return {
        filter,
        visible: visible.map(({ id }) => id).join(),
        dom: [...document.querySelectorAll(`.${tag}-row`)]
            .map((node) => node.textContent)
            .join(),
        frozen: MobJsInternal.componentMap
            .get(p.id)
            ?.state.getFrozenProps()
            .join(),
    };
};

/**
 * Attende che filtro, stato, DOM e freeze corrispondano a `filter`, e che restino così a code ferme. Se non succede
 * entro il limite il confronto finale mostra cosa manca.
 *
 * @param {string} tag
 * @param {string} filter
 */
const expectFilter = async (tag, filter) => {
    const wanted = JSON.stringify({
        filter,
        visible: expected(filter),
        dom: expected(filter),
        frozen: '',
    });
    const limit = performance.now() + 1000;
    while (JSON.stringify(read(tag)) !== wanted && performance.now() < limit) {
        await wait(5);
    }
    await settle();
    eq(JSON.stringify(read(tag)), wanted);
};

/**
 * Attende che il modulo abbia congelato `visible`: aggiornamento in corso.
 *
 * @param {string} tag
 */
const untilFrozen = async (tag) => {
    for (let i = 0; i < 50; i++) {
        if (read(tag).frozen === 'visible') return true;
        await wait(0);
    }
    return false;
};

for (const { tag } of VARIANTS) {
    await test(`${tag}: filtro cambiato prima e dopo l aggiornamento, DOM allineato`, async () => {
        for (const filter of ['', 'a', 'bc', '']) {
            paramsByTag[tag].setState('filter', filter);
            await expectFilter(tag, filter);
        }
    });

    await test(`${tag}: filtro cambiato DURANTE l aggiornamento, stato e DOM seguono l ultimo filtro`, async () => {
        paramsByTag[tag].setState('filter', 'bc');
        await expectFilter(tag, 'bc');

        paramsByTag[tag].setState('filter', ''); // aggiunge righe
        eq(await untilFrozen(tag), true, 'aggiornamento in corso');
        paramsByTag[tag].setState('filter', 'a');
        await expectFilter(tag, 'a');
        await assertModulesConsistent();
    });
}

done();
