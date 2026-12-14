/**
 * Repeat con un aggiornamento in corso: un secondo avvio dello stesso repeat e il freeze della prop osservata
 * condiviso con altri moduli. Gira NEL BROWSER.
 *
 * - INCOERENZA 69: la guardia del repeat (`activeRepeatMap`) controllava prima di `await beforeUpdate()` e registrava
 *   dopo. Un secondo avvio nel `beforeUpdate` del primo (es. `emit`, che il freeze non blocca) passava il controllo:
 *   due `updateRepeater` in parallelo, con key il DOM perdeva le righe. Ora controllo e registrazione sono insieme,
 *   prima di qualunque `await`, e il secondo avvio viene scartato.
 * - INCOERENZA 70: il freeze era un flag per prop. Il primo modulo che finiva (es. un invalidate sulla stessa prop)
 *   scongelava la prop anche per il repeat ancora in corso, e un `setState` passava; la fine di un aggiornamento
 *   cancellava anche un `freezeProp` dell'utente. Ora MobJs conta i moduli che tengono la prop e tiene a parte il
 *   blocco dell'utente: la prop si scongela quando nessuno la tiene più.
 *
 * Spec: docs/data/mob-js/{repeat,freeze-prop,unfreeze-prop}.json; ARCHITETTURA.md §7.3, I10, §14 O6.
 */
import { MobJs, MobJsInternal, htmlObject } from '@mobJs';
import { done, test, eq, ok, settle } from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';
import { assertModulesConsistent } from '../../infra/mob-js-modules-check.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @type {Record<string, Record<string, any>>} */
const paramsByTag = {};

/** Avvii di `beforeUpdate` del repeat, per host. */
/** @type {Record<string, number>} */
const beforeCount = {};

/** Durata del `beforeUpdate` del repeat, per host (ms). */
/** @type {Record<string, number>} */
const repeatDelay = {
    'test-concurrent-keyed': 10,
    'test-concurrent-shared': 20,
    'test-concurrent-fuzz': 10,
};

const hosts = [
    { tag: 'test-concurrent-keyed', withInvalidate: false },
    { tag: 'test-concurrent-shared', withInvalidate: true },
    { tag: 'test-concurrent-fuzz', withInvalidate: true },
].map(({ tag, withInvalidate }) =>
    MobJs.createComponent({
        tag,
        component: (params) => {
            paramsByTag[tag] = params;
            beforeCount[tag] = 0;
            const { repeat, invalidate, getState } = params;
            return htmlObject({
                className: tag,
                content: [
                    withInvalidate
                        ? {
                              className: 'inv-wrap',
                              content: invalidate({
                                  observe: ['items'],
                                  render: () =>
                                      htmlObject({
                                          className: `${tag}-inv`,
                                          content: getState()
                                              .items.map((item) => item.id)
                                              .join(),
                                      }),
                              }),
                          }
                        : {},
                    {
                        className: 'rep-wrap',
                        content: repeat({
                            observe: 'items',
                            key: 'id',
                            beforeUpdate: async () => {
                                beforeCount[tag]++;
                                await wait(repeatDelay[tag]);
                            },
                            render: ({ current }) =>
                                htmlObject({
                                    className: `${tag}-row`,
                                    content: current.value.id,
                                }),
                        }),
                    },
                ],
            });
        },
        state: {
            items: { __value: [{ id: 'a' }], __type: Array },
        },
    })
);

await mountApp({
    components: hosts,
    layout: () =>
        htmlObject({ content: hosts.map((component) => ({ component })) }),
});

const list = (ids) => ids.split(',').map((id) => ({ id }));

/** @param {string} tag */
const read = (tag) => {
    const p = paramsByTag[tag];
    return {
        state: p
            .getState()
            .items.map((item) => item.id)
            .join(),
        dom: [...document.querySelectorAll(`.${tag}-row`)]
            .map((node) => node.textContent)
            .join(),
        inv: document.querySelector(`.${tag}-inv`)?.textContent,
        frozen: MobJsInternal.componentMap.get(p.id)?.state.getFrozenProps(),
    };
};

/**
 * @param {string} tag
 * @param {string} ids
 */
const resetTo = async (tag, ids) => {
    paramsByTag[tag].setState('items', list(ids));
    await wait(repeatDelay[tag] + 30);
    await settle();
    beforeCount[tag] = 0;
};

await test('69: emit durante beforeUpdate (sincrono e dopo un task): un solo aggiornamento, DOM uguale allo stato', async () => {
    const tag = 'test-concurrent-keyed';
    const p = paramsByTag[tag];
    for (const [when, next] of [
        ['sincrono', 'c,d'],
        ['sincrono', 'a,b,c,d,e'],
        ['task', 'c,d'],
        ['task', 'a,b,c,d,e'],
    ]) {
        await resetTo(tag, 'z');
        p.setState('items', list(next));
        if (when === 'task') await wait(0);
        p.emit('items');
        await wait(repeatDelay[tag] + 30);
        await settle();
        const { state, dom } = read(tag);
        eq(state, next, `${when} ${next}: stato`);
        eq(dom, next, `${when} ${next}: DOM`);
        eq(beforeCount[tag], 1, `${when} ${next}: il secondo avvio è scartato`);
    }
    await assertModulesConsistent();
});

await test('69: emit dopo la fine dell aggiornamento: nuovo aggiornamento normale', async () => {
    const tag = 'test-concurrent-keyed';
    await resetTo(tag, 'a,b');
    paramsByTag[tag].emit('items');
    await wait(repeatDelay[tag] + 30);
    await settle();
    eq(beforeCount[tag], 1);
    eq(read(tag).dom, 'a,b');
});

await test('70: invalidate veloce sulla stessa prop: la prop resta congelata finché il repeat aggiorna', async () => {
    const tag = 'test-concurrent-shared';
    const p = paramsByTag[tag];
    await resetTo(tag, 'z');
    p.setState('items', list('c,d'));
    await wait(5);
    eq(read(tag).inv, 'c,d', 'l invalidate ha già finito');
    ok(
        read(tag).frozen.includes('items'),
        'repeat ancora in corso: prop congelata'
    );
    p.setState('items', list('q,r'));
    eq(read(tag).state, 'c,d', 'setState scartato durante l aggiornamento');
    await wait(repeatDelay[tag] + 30);
    await settle();
    const { state, dom, inv, frozen } = read(tag);
    eq(state, 'c,d');
    eq(dom, 'c,d');
    eq(inv, 'c,d');
    eq(frozen.length, 0, 'a fine aggiornamento la prop è libera');
});

await test('70: freezeProp dell utente resta attivo dopo un aggiornamento del repeat', async () => {
    const tag = 'test-concurrent-keyed';
    const p = paramsByTag[tag];
    await resetTo(tag, 'a,b');
    p.freezeProp('items');
    p.emit('items');
    await wait(repeatDelay[tag] + 30);
    await settle();
    eq(
        beforeCount[tag],
        1,
        'emit avvia l aggiornamento anche con la prop congelata'
    );
    ok(read(tag).frozen.includes('items'), 'il freeze dell utente resta');
    p.setState('items', list('x'));
    eq(read(tag).state, 'a,b', 'setState scartato');
    p.unFreezeProp('items');
    eq(read(tag).frozen.length, 0);
    p.setState('items', list('x'));
    await wait(repeatDelay[tag] + 30);
    await settle();
    eq(read(tag).dom, 'x');
});

await test('70: unFreezeProp dell utente durante un aggiornamento non toglie il freeze del repeat', async () => {
    const tag = 'test-concurrent-shared';
    const p = paramsByTag[tag];
    await resetTo(tag, 'z');
    p.setState('items', list('c,d'));
    await wait(5);
    p.unFreezeProp('items');
    ok(read(tag).frozen.includes('items'), 'il repeat tiene ancora la prop');
    p.setState('items', list('q,r'));
    eq(read(tag).state, 'c,d', 'setState scartato');
    await wait(repeatDelay[tag] + 30);
    await settle();
    eq(read(tag).dom, 'c,d');
    eq(read(tag).frozen.length, 0);
});

await test('69/70: sequenza casuale di setState ed emit con repeat e invalidate sulla stessa prop: DOM, invalidate e currentData coerenti', async () => {
    const tag = 'test-concurrent-fuzz';
    const p = paramsByTag[tag];
    const repeatId = MobJsInternal.repeatIdsMap.get(p.id)?.[0]?.repeatId;
    let seed = 20_261_214;
    const rnd = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed / 2_147_483_648;
    };
    const randomIds = () =>
        ['a', 'b', 'c', 'd', 'e', 'f'].filter(() => rnd() > 0.4).join(',');

    for (let step = 0; step < 12; step++) {
        repeatDelay[tag] = 2 + Math.floor(rnd() * 15);
        const first = randomIds();
        p.setState('items', first ? list(first) : []);
        const actions = 1 + Math.floor(rnd() * 3);
        for (let action = 0; action < actions; action++) {
            await wait(Math.floor(rnd() * 20));
            if (rnd() > 0.5) {
                p.emit('items');
            } else {
                const ids = randomIds();
                p.setState('items', ids ? list(ids) : []);
            }
        }
        await wait(60);
        await settle();
        const { state, dom, inv, frozen } = read(tag);
        const currentData =
            MobJsInternal.repeatInstancesMap.get(repeatId)?.currentData ?? [];
        eq(dom, state, `passo ${step}: DOM`);
        eq(inv, state, `passo ${step}: invalidate`);
        eq(
            currentData.map((item) => item.id).join(),
            state,
            `passo ${step}: currentData`
        );
        eq(frozen.length, 0, `passo ${step}: prop libera a code ferme`);
    }
    await assertModulesConsistent();
});

await test('a code ferme: nessuna prop congelata, nessun repeat attivo', async () => {
    await settle();
    for (const tag of Object.keys(paramsByTag)) {
        eq(read(tag).frozen.length, 0, tag);
    }
    eq(MobJsInternal.activeRepeatMap.size, 0);
});

done();
