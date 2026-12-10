/**
 * Plugin `MobSmoothScroller`: scroll morbido di un contenuto dentro un contenitore (`screen`), con rotella, drag,
 * frecce, snap e figli (parallax/scrollTrigger) guidati. Gira NEL BROWSER (viewport 1280×800).
 *
 * Spec: nessuna doc del sito; intento dal modulo src/js/mob/mob-motion/plugin/smooth-scroller/smooth-scroller.js e dai
 * commenti di type.d.ts: ogni scatto della rotella sposta di `speed` px (default 60) entro [0, contenuto − screen],
 * `move(percent)`/`set(percent)`, `onUpdate` (valore senza easing), `onTick` (valore animato, `parentIsMoving` false
 * all'ultimo), `afterInit`/`afterRefresh` con `shouldScroll`, `snapPoints` in percentuale con soglia di velocità,
 * breakpoint (fuori dal breakpoint il plugin non fa nulla). Note di memoria: snap con velocity re-arm (non cambiare il
 * modello), `is-whelling` per gesto.
 *
 * Questo file: rotella, limiti, move/set, orizzontale, drag, is-whelling; opzioni, snap, figli e destroy in smooth-scroller-options.test.js. Geometria ed helper: smooth-scroller.shared.js.
 */
import { test, eq, ok, close, done } from '../../../infra/browser-harness.js';
import { frames, waitFor, waitMs } from '../../../infra/mob-motion-dom.js';
import {
    create,
    moved,
    settledValue,
    setup,
    wheel,
} from './smooth-scroller.shared.js';

await test('afterInit: shouldScroll vero se il contenuto supera lo screen, falso altrimenti', async () => {
    for (const [size, expected] of /** @type {const} */ ([
        [2000, true],
        [300, false],
    ])) {
        const { screen, scroller } = setup({ size });
        /** @type {any[]} */
        const calls = [];
        const instance = await create({
            screen,
            scroller,
            afterInit: (data) => calls.push(data),
        });
        eq(calls.length, 1, `size ${size}`);
        eq(calls[0].shouldScroll, expected, `size ${size}`);
        instance.destroy();
        await frames(4);
    }
});

await test('rotella sul contenuto: scorre di speed (60), scroll della pagina bloccato; onUpdate e onTick', async () => {
    const { screen, scroller } = setup();
    /** @type {any[]} */
    const updates = [];
    /** @type {any[]} */
    const ticks = [];
    const instance = await create({
        screen,
        scroller,
        onUpdate: (data) => updates.push(data),
        onTick: (data) => ticks.push(data),
    });
    // Init (refresh) chiama già onUpdate e onTick con 0: si conta da qui.
    updates.length = 0;
    ticks.length = 0;
    const event = wheel(scroller);
    eq(event.defaultPrevented, true, 'preventDefault');
    eq(await moved(scroller), 60);
    await frames(2);
    eq(updates.length, 1, 'onUpdate una volta per scatto');
    eq(updates[0].value, -60);
    close(updates[0].percent, (60 / 1600) * 100, 1e-9, 'percent');
    const last = ticks.at(-1);
    eq(last.value, -60, 'onTick finale');
    eq(last.parentIsMoving, false, 'ultimo tick: fermo');
    ok(
        ticks.slice(0, -1).every((t) => t.parentIsMoving),
        'tick intermedi in moto'
    );
    wheel(scroller);
    wheel(scroller);
    eq(await moved(scroller), 180, 'scatti sommati');
    wheel(scroller, { y: -1 });
    eq(await moved(scroller), 120, 'verso l’alto');
    instance.destroy();
});

await test('rotella fuori dal contenuto: nessun effetto, pagina libera', async () => {
    const { screen, scroller, outside } = setup();
    const instance = await create({ screen, scroller });
    const event = wheel(outside);
    eq(event.defaultPrevented, false);
    await frames(10);
    ok(
        !/translate3d/i.test(scroller.style.transform),
        scroller.style.transform
    );
    instance.destroy();
});

await test('limiti: non sotto 0 né oltre contenuto − screen', async () => {
    const { screen, scroller } = setup();
    const instance = await create({ screen, scroller, speed: 1000 });
    wheel(scroller, { y: -1 });
    await frames(10);
    ok(!/translate3d/i.test(scroller.style.transform), 'fermo a 0');
    wheel(scroller);
    wheel(scroller);
    eq(await moved(scroller), 1600);
    instance.destroy();
});

await test('move(percent) e set(percent)', async () => {
    const { screen, scroller } = setup();
    const instance = await create({ screen, scroller });
    await instance.move(50);
    eq(await settledValue(scroller), 800, 'move');
    instance.set(25);
    await frames(3);
    eq(await settledValue(scroller), 400, 'set');
    await instance.move(100);
    eq(await settledValue(scroller), 1600);
    instance.destroy();
});

await test('orizzontale: translateX; useHorizontalScroll usa l’asse con lo spostamento maggiore', async () => {
    const { screen, scroller } = setup({ direction: 'horizontal', size: 3000 });
    const instance = await create({
        screen,
        scroller,
        direction: 'horizontal',
        useHorizontalScroll: true,
    });
    wheel(scroller);
    eq(await moved(scroller), 60, 'rotella verticale');
    ok(
        scroller.style.transform.startsWith('translateX'),
        scroller.style.transform
    );
    wheel(scroller, { x: 1, y: 0.2 });
    eq(await moved(scroller), 120, 'trackpad orizzontale');
    await instance.move(100);
    eq(await settledValue(scroller), 2200, 'corsa 3000 − 800');
    instance.destroy();
});

await test('drag: trascinando il contenuto scorre; il click dopo un drag oltre 30px è annullato', async () => {
    const { screen, scroller } = setup();
    const link = /** @type {HTMLElement} */ (scroller.querySelector('.link'));
    const instance = await create({ screen, scroller, drag: true });
    eq(link.getAttribute('draggable'), 'false', 'link non trascinabili');
    link.dispatchEvent(
        new MouseEvent('mousedown', {
            clientX: 100,
            clientY: 300,
            bubbles: true,
        })
    );
    for (const y of [280, 250, 220, 200]) {
        link.dispatchEvent(
            new MouseEvent('mousemove', {
                clientX: 100,
                clientY: y,
                bubbles: true,
            })
        );
        await frames(1);
    }
    link.dispatchEvent(
        new MouseEvent('mouseup', { clientX: 100, clientY: 200, bubbles: true })
    );
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    eq(click.defaultPrevented, true, 'click annullato');
    eq(await settledValue(scroller), 100);
    instance.destroy();
});

await test('senza drag: mousedown + mousemove non scorrono', async () => {
    const { screen, scroller } = setup();
    const instance = await create({ screen, scroller });
    scroller.dispatchEvent(
        new MouseEvent('mousedown', {
            clientX: 100,
            clientY: 300,
            bubbles: true,
        })
    );
    scroller.dispatchEvent(
        new MouseEvent('mousemove', {
            clientX: 100,
            clientY: 100,
            bubbles: true,
        })
    );
    scroller.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await frames(10);
    ok(
        !/translate3d/i.test(scroller.style.transform),
        scroller.style.transform
    );
    instance.destroy();
});

await test('is-whelling sul contenuto durante la rotella, tolta ~500ms dopo', async () => {
    const { screen, scroller } = setup();
    const instance = await create({ screen, scroller });
    wheel(scroller);
    ok(scroller.classList.contains('is-whelling'), 'aggiunta');
    await waitFor(() => !scroller.classList.contains('is-whelling'), {
        label: 'tolta',
    });
    instance.destroy();
});

done();
