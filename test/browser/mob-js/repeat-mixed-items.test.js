/**
 * Repeat con item con componente e item nativi nella stessa lista. Gira NEL BROWSER.
 *
 * Il tipo di un item può dipendere dai dati (`render` condizionale) o cambiare nel tempo (invalidate dentro l'item che
 * mostra o toglie un componente). Ogni item deve essere riusato, spostato e rimosso per il suo tipo, non per quello
 * della lista (INCOERENZA 83).
 *
 * Spec: src/js/mob/mob-js/doc/ARCHITETTURA.md §5.4, §11.1.
 */
import { MobJs, htmlObject } from '@mobJs';
import { done, test, eq } from '../../infra/browser-harness.js';
import { mountApp, settleQueues } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

const Item = MobJs.createComponent({
    tag: 'test-mixed-item',
    component: ({ bindText }) =>
        htmlObject({
            tag: 'span',
            className: 'node',
            content: bindText`${'label'}`,
        }),
    props: { label: { __value: '', __type: String } },
});

/** @type {Record<string, any>} */
let host = {};

const Host = MobJs.createComponent({
    tag: 'test-mixed-host',
    component: (params) => {
        host = params;
        const { repeat, invalidate, bindObject, bindProps } = params;

        /** @param {Record<string, any>} current */
        const component = (current) => ({
            component: Item,
            modules: bindProps(() => ({
                label: `${current.value?.label}:${current.index}`,
            })),
        });

        /** @param {Record<string, any>} current */
        const native = (current) => ({
            tag: 'span',
            className: 'node',
            content: bindObject`${() => current.value?.label}:${() => current.index}`,
        });

        /**
         * Componente se la label inizia con `c`, altrimenti nodo nativo con un invalidate dentro.
         */
        const mixed = (/** @type {any} */ { current }) =>
            current.value.label.startsWith('c')
                ? htmlObject(component(current))
                : htmlObject({
                      className: 'native',
                      content: [
                          native(current),
                          {
                              content: invalidate({
                                  observe: ['tick'],
                                  render: () => htmlObject({ tag: 'i' }),
                              }),
                          },
                      ],
                  });

        /**
         * Item sempre nativo, con un invalidate che mostra un componente solo con `open`.
         */
        const toggled = (/** @type {any} */ { current }) =>
            htmlObject({
                className: 'toggled',
                content: invalidate({
                    observe: ['open'],
                    render: () =>
                        params.getState().open
                            ? htmlObject(component(current))
                            : htmlObject(native(current)),
                }),
            });

        return htmlObject({
            content: [
                {
                    className: 'mixed-keyed',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: mixed,
                    }),
                },
                {
                    className: 'mixed-unkeyed',
                    content: repeat({ observe: 'plain', render: mixed }),
                },
                {
                    className: 'toggled-keyed',
                    content: repeat({
                        observe: 'items',
                        key: 'id',
                        render: toggled,
                    }),
                },
                {
                    className: 'toggled-unkeyed',
                    content: repeat({ observe: 'plain', render: toggled }),
                },
            ],
        });
    },
    state: {
        tick: { __value: 0, __type: Number },
        open: { __value: true, __type: Boolean },
        items: { __value: [], __type: Array },
        plain: { __value: [], __type: Array },
    },
});

/** @param {string} labels */
const list = (labels) =>
    labels
        .split(' ')
        .filter(Boolean)
        .map((label) => ({ id: label, label }));

/** @param {string} selector */
const texts = (selector) =>
    [...document.querySelectorAll(`.${selector} .node`)]
        .map((element) => element.textContent)
        .join(' ');

/** @param {string} labels */
const expected = (labels) =>
    list(labels)
        .map(({ label }, index) => `${label}:${index}`)
        .join(' ');

/** @param {string} selector */
const nodes = (selector) =>
    new Map(
        [...document.querySelectorAll(`.${selector} .node`)].map((element) => [
            element.textContent?.split(':')[0],
            element,
        ])
    );

/**
 * @param {'items' | 'plain'} prop
 * @param {string} labels
 */
const setList = async (prop, labels) => {
    host.setState(prop, list(labels));
    await settleQueues();
};

/** @param {boolean} value */
const setOpen = async (value) => {
    host.setState('open', value);
    await settleQueues();
};

await mountApp({
    components: [Host, Item],
    layout: () => htmlObject({ content: { component: Host } }),
});

const START = 'c1 n1 c2 n2 c3 n3';

const STEPS = [
    ['riordino', 'n3 c3 n2 c2 n1 c1'],
    ['rimozione di un nativo', 'c1 n1 c2 c3 n3'],
    ['rimozione di un componente', 'c1 n1 n2 c3 n3'],
    ['rimozione di entrambi', 'c1 c2 n2 n3'],
    ['restano solo nativi', 'n1 n2 n3'],
    ['restano solo componenti', 'c1 c2 c3'],
    ['aggiunte e riordino', 'n4 c3 n1 c4 c1 n3'],
    ['lista vuota', ''],
];

for (const [name, next] of STEPS) {
    await test(`INCOERENZA 83 (test/docs/INCOERENZE.md): lista mista con key: ${name}`, async () => {
        await setList('items', '');
        await setList('items', START);
        eq(texts('mixed-keyed'), expected(START));
        const before = nodes('mixed-keyed');

        await setList('items', next);
        eq(texts('mixed-keyed'), expected(next));
        const after = nodes('mixed-keyed');
        const recreated = [...after]
            .filter(
                ([label, node]) =>
                    before.has(label) && before.get(label) !== node
            )
            .map(([label]) => label);
        eq(recreated.join(' '), '', 'item ricreati invece di riusati');

        await setList('items', START);
        eq(texts('mixed-keyed'), expected(START), 'ritorno alla partenza');
        await assertModulesConsistent();
    });
}

for (const next of ['c1 n1 c2 n2 c3', 'c1 n1 c2 n2', 'c1 n1', 'c1', '']) {
    await test(`INCOERENZA 83 (test/docs/INCOERENZE.md): lista mista senza key: da 6 a ${list(next).length} item`, async () => {
        await setList('plain', '');
        await setList('plain', START);
        eq(texts('mixed-unkeyed'), expected(START));

        await setList('plain', next);
        eq(texts('mixed-unkeyed'), expected(next));

        await setList('plain', START);
        eq(texts('mixed-unkeyed'), expected(START), 'ritorno alla partenza');
        await assertModulesConsistent();
    });
}

for (const [from, to] of [
    [true, false],
    [false, true],
]) {
    await test(`INCOERENZA 83 (test/docs/INCOERENZE.md): item che cambia tipo (open ${from} → ${to}), poi lista aggiornata`, async () => {
        await setOpen(from);
        await setList('items', '');
        await setList('plain', '');
        await setList('items', 'a b c');
        await setList('plain', 'a b c');

        await setOpen(to);
        eq(texts('toggled-keyed'), expected('a b c'));

        await setList('items', 'c a d');
        eq(texts('toggled-keyed'), expected('c a d'), 'con key');

        await setList('plain', 'a');
        eq(texts('toggled-unkeyed'), expected('a'), 'senza key');
        await assertModulesConsistent();
    });
}

await test('INCOERENZA 83 (test/docs/INCOERENZE.md): sequenza casuale: liste miste e cambi di tipo', async () => {
    let seed = 8300;
    const random = (/** @type {number} */ max) => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return Math.floor((seed / 2_147_483_648) * max);
    };
    const pool = list('c1 n1 c2 n2 c3 n3 c4 n4').map(({ label }) => label);

    const randomLabels = () =>
        pool
            .map((label) => ({ label, order: random(1000) }))
            .toSorted((a, b) => a.order - b.order)
            .slice(0, random(pool.length + 1))
            .map(({ label }) => label)
            .join(' ');

    let items = '';
    let plain = pool.join(' ');
    await setList('items', items);
    await setList('plain', '');
    await setList('plain', plain);

    for (let step = 0; step < 40; step++) {
        if (random(3) === 0) await setOpen(!host.getState().open);
        items = randomLabels();
        plain = pool.slice(0, random(pool.length + 1)).join(' ');
        host.setState('plain', list(plain));
        await setList('items', items);

        eq(texts('mixed-keyed'), expected(items), `passo ${step}`);
        eq(texts('toggled-keyed'), expected(items), `passo ${step}`);
        eq(texts('mixed-unkeyed'), expected(plain), `passo ${step}`);
        eq(texts('toggled-unkeyed'), expected(plain), `passo ${step}`);
        await assertModulesConsistent();
    }
});

done();
