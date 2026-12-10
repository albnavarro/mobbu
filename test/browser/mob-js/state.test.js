/**
 * Stato del componente: getState, setState, updateState, proxi (getProxi/getSelfProxi), watch, computed,
 * freezeProp/unFreezeProp, emit/emitAsync, props non scrivibili dal figlio, watcher rimossi con il componente. Gira
 * NEL BROWSER.
 *
 * Il comportamento dello store è già coperto in Node (test/node/mob-core/store/): qui si verifica il collegamento
 * con il componente (chiavi stringa e proxi, componente rimosso).
 *
 * Spec: docs/data/mob-js/{get-state,set-state,update-state,get-proxi,watch,computed,freeze-prop,unfreeze-prop,
 * emit,emit-async}.json e snippet omonimi; src/js/todo/test-concept/MOB-JS.md §7 "Base".
 */
import { MobJs, htmlObject } from '@mobJs';
import {
    test,
    eq,
    ok,
    settle,
    captureConsole,
    done,
} from '../../infra/browser-harness.js';
import { mountApp } from '../../infra/mob-js-app.js';

/** Attende i watcher dello store (`useNextLoop`). */
const nextLoop = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Parametri della funzione componente, esposti ai test. */
/** @type {Record<string, any>} */
let c = {};

/** @type {Record<string, any>} */
let child = {};

const Child = MobJs.createComponent({
    tag: 'test-state-child',
    component: (params) => {
        child = params;
        return htmlObject({ className: 'state-child' });
    },
    props: { label: { __value: 'child', __type: String } },
});

const Stateful = MobJs.createComponent({
    tag: 'test-stateful',
    component: (params) => {
        c = params;
        return htmlObject({
            className: 'stateful',
            content: { component: Child },
        });
    },
    state: {
        counter: { __value: 0, __type: Number },
        label: { __value: 'a', __type: String },
        state1: { __value: 1, __type: Number },
        state2: { __value: 2, __type: Number },
        sum: { __value: 0, __type: Number },
        sumExplicit: { __value: 0, __type: Number },
        list: { __value: [1], __type: Array },
    },
});

await mountApp({
    components: [Stateful],
    layout: () => htmlObject({ component: Stateful }),
});

await test('getState: valori correnti', () => {
    const { counter, label, list } = c.getState();
    eq(counter, 0);
    eq(label, 'a');
    eq(list.join(), '1');
});

await test('setState con chiave stringa e con chiave proxi', () => {
    const proxi = c.getProxi();
    c.setState('label', 'b');
    eq(c.getState().label, 'b');
    c.setState(() => proxi.label, 'c');
    eq(c.getState().label, 'c');
});

await test('updateState con chiave stringa e con chiave proxi', () => {
    const proxi = c.getProxi();
    c.updateState('counter', (/** @type {number} */ value) => value + 1);
    c.updateState(
        () => proxi.counter,
        (/** @type {number} */ value) => value + 10
    );
    eq(c.getState().counter, 11);
});

await test('proxi: lettura e scrittura; getSelfProxi sullo stesso stato', () => {
    const proxi = c.getProxi();
    const self = c.getSelfProxi();
    proxi.counter = 20;
    eq(self.counter, 20);
    self.counter++;
    eq(c.getState().counter, 21);
});

await test('setState con valore non valido per il tipo: warning, valore invariato', async () => {
    const { warn } = await captureConsole(() => c.setState('counter', 'x'));
    eq(c.getState().counter, 21);
    ok(warn.length > 0, 'warning');
});

await test('watch (stringa e proxi): newValue, oldValue; unwatch', async () => {
    const proxi = c.getProxi();
    /** @type {any[]} */
    const calls = [];
    const unwatchA = c.watch(
        'label',
        (/** @type {any} */ value, /** @type {any} */ old) =>
            calls.push(['string', value, old])
    );
    const unwatchB = c.watch(
        () => proxi.label,
        (/** @type {any} */ value, /** @type {any} */ old) =>
            calls.push(['proxi', value, old])
    );
    proxi.label = 'd';
    await nextLoop();
    eq(
        JSON.stringify(calls),
        JSON.stringify([
            ['string', 'd', 'c'],
            ['proxi', 'd', 'c'],
        ])
    );

    unwatchA();
    unwatchB();
    proxi.label = 'e';
    await nextLoop();
    eq(calls.length, 2);
});

await test('computed con proxi: dipendenze rilevate, aggiornato al cambio', async () => {
    const proxi = c.getProxi();
    c.computed('sum', () => proxi.state1 + proxi.state2);
    await nextLoop();
    eq(c.getState().sum, 3);
    proxi.state1 = 10;
    await nextLoop();
    eq(c.getState().sum, 12);
});

await test('computed con dipendenze esplicite (chiavi proxi)', async () => {
    const proxi = c.getProxi();
    c.computed(
        () => proxi.sumExplicit,
        (/** @type {any} */ { state1, state2 }) => state1 * state2,
        [() => proxi.state1, () => proxi.state2]
    );
    await nextLoop();
    eq(c.getState().sumExplicit, 20);
    proxi.state2 = 3;
    await nextLoop();
    eq(c.getState().sumExplicit, 30);
});

await test('target di un computed non scrivibile (setState): warning, valore invariato', async () => {
    const { warn } = await captureConsole(() => c.setState('sum', 0));
    eq(c.getState().sum, 13);
    ok(warn.length > 0, 'warning');
});

await test('freezeProp (stringa o proxi) blocca setState/updateState con chiave stringa', () => {
    const proxi = c.getProxi();
    c.freezeProp('counter');
    c.setState('counter', 100);
    c.updateState('counter', (/** @type {number} */ value) => value + 1);
    eq(c.getState().counter, 21);
    c.unFreezeProp('counter');

    c.freezeProp(() => proxi.counter);
    c.setState('counter', 100);
    eq(c.getState().counter, 21);
    c.unFreezeProp(() => proxi.counter);
});

await test('unFreezeProp riabilita le modifiche', () => {
    c.freezeProp('counter');
    c.unFreezeProp('counter');
    c.setState('counter', 22);
    eq(c.getState().counter, 22);
});

// INCOERENZA 13 (src/js/todo/test-concept/INCOERENZE.md), corretta il 2026-12-10: i due test seguenti erano todo.
await test('freezeProp blocca setState/updateState con chiave proxi', () => {
    const proxi = c.getProxi();
    c.freezeProp('counter');
    try {
        c.setState(() => proxi.counter, 100);
        c.updateState(
            () => proxi.counter,
            (/** @type {number} */ value) => value + 1
        );
        eq(c.getState().counter, 22);
    } finally {
        c.unFreezeProp('counter');
        c.setState('counter', 22);
    }
});

await test('freezeProp blocca la scrittura diretta sul proxi: in silenzio, nessun watch', async () => {
    const proxi = c.getProxi();
    /** @type {any[]} */
    const calls = [];
    const unwatch = c.watch('counter', (/** @type {any} */ value) =>
        calls.push(value)
    );
    c.freezeProp(() => proxi.counter);
    try {
        const { warn, error } = await captureConsole(() => {
            proxi.counter = 100; // nessun TypeError
        });
        await nextLoop();
        eq(c.getState().counter, 22);
        eq(calls.length, 0, 'watch');
        eq(warn.length + error.length, 0, 'console');
    } finally {
        unwatch();
        c.unFreezeProp('counter');
    }
    proxi.counter = 23;
    eq(c.getState().counter, 23, 'dopo unFreezeProp');
    c.setState('counter', 22);
});

await test('emit (stringa e proxi): i watcher scattano senza cambiare valore', async () => {
    const proxi = c.getProxi();
    /** @type {any[]} */
    const calls = [];
    const unwatch = c.watch('counter', (/** @type {any} */ value) =>
        calls.push(value)
    );
    c.emit('counter');
    c.emit(() => proxi.counter);
    await nextLoop();
    eq(calls.join(), '22,22');
    unwatch();
});

await test('emitAsync: risolve dopo i watcher', async () => {
    /** @type {any[]} */
    const calls = [];
    const unwatch = c.watch('label', async (/** @type {any} */ value) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        calls.push(value);
    });
    await c.emitAsync('label');
    eq(calls.join(), 'e');
    unwatch();
});

await test('props: il figlio non può modificarle con setState/updateState: warning, valore invariato', async () => {
    const { warn } = await captureConsole(() => {
        child.setState('label', 'changed');
        child.updateState('label', () => 'changed');
    });
    eq(child.getState().label, 'child');
    ok(warn.length > 0, 'warning da setState');
});

await test('props: scrittura dal proxi del figlio rifiutata, valore invariato', async () => {
    const proxi = child.getProxi();
    let threw = false;
    await captureConsole(() => {
        try {
            proxi.label = 'changed';
        } catch {
            threw = true;
        }
    });
    eq(child.getState().label, 'child');
    ok(threw, 'TypeError in strict mode (set del proxi rifiutato)');
});

await test('componente rimosso: i suoi watcher non scattano più', async () => {
    /** @type {any[]} */
    const calls = [];
    c.watch('label', (/** @type {any} */ value) => calls.push(value));
    const proxi = c.getProxi();
    c.remove();
    await settle();
    eq(document.querySelector('.stateful'), null);
    await captureConsole(() => {
        try {
            proxi.label = 'after-remove';
        } catch {
            // proxi di uno store distrutto: la scrittura può essere rifiutata
        }
    });
    await nextLoop();
    eq(calls.length, 0);
});

done();
