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
 * Questo file: frecce, breakpoint, refresh, destroy, snap, figli; il resto in smooth-scroller.test.js. Geometria ed helper: smooth-scroller.shared.js.
 */
import { test, eq, ok, close, done } from '../../../infra/browser-harness.js';
import { frames, waitFor, waitMs } from '../../../infra/mob-motion-dom.js';
import { MobScroll } from '@mobMotion';
import {
    create,
    moved,
    settledValue,
    setup,
    wheel,
} from './smooth-scroller.shared.js';

await test('syncArrow: freccia giù/su sullo screen sposta di arrowThreshold (100)', async () => {
    const { screen, scroller } = setup();
    const instance = await create({ screen, scroller, syncArrow: true });
    const down = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        cancelable: true,
    });
    screen.dispatchEvent(down);
    eq(down.defaultPrevented, true);
    eq(await moved(scroller), 100);
    screen.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    screen.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    eq(await moved(scroller), 300);
    screen.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    eq(await moved(scroller), 200);
    instance.destroy();
});

await test('fuori dal breakpoint: rotella ignorata, nessuno stile sul contenuto', async () => {
    const { screen, scroller } = setup();
    // Viewport 1280: max-width desktop (992) non è attivo.
    const instance = await create({
        screen,
        scroller,
        queryType: 'max',
        breakpoint: 'desktop',
    });
    const event = wheel(scroller);
    eq(event.defaultPrevented, false, 'pagina libera');
    await frames(10);
    eq(scroller.style.transform, '');
    eq(scroller.style.userSelect, '');
    instance.destroy();
});

await test('refresh dopo che il contenuto cresce: la corsa segue; afterRefresh', async () => {
    const { screen, scroller } = setup();
    /** @type {any[]} */
    const refreshed = [];
    const instance = await create({
        screen,
        scroller,
        afterRefresh: (data) => refreshed.push(data),
    });
    scroller.style.height = '3000px';
    instance.refresh();
    await frames(4);
    eq(refreshed.length, 1);
    eq(refreshed[0].shouldScroll, true);
    await instance.move(100);
    eq(await settledValue(scroller), 2600);
    instance.destroy();
});

await test('destroy: rotella non più gestita, transform e stili tolti', async () => {
    const { screen, scroller } = setup();
    const instance = await create({ screen, scroller, drag: true });
    await instance.move(50);
    await settledValue(scroller);
    eq(scroller.style.userSelect, 'none');
    instance.destroy();
    await frames(5);
    eq(scroller.style.transform, '', 'transform tolto');
    eq(scroller.style.userSelect, '', 'user-select ripristinato');
    const event = wheel(scroller);
    eq(event.defaultPrevented, false, 'pagina libera');
    await frames(10);
    eq(scroller.style.transform, '');
    ok(!scroller.classList.contains('is-whelling'));
});

await test('snap: rotella veloce (raffica) → si ferma al prossimo punto (50%), non oltre', async () => {
    const { screen, scroller } = setup();
    const instance = await create({
        screen,
        scroller,
        snapPoints: [0, 50, 100],
    });
    // Nei primi 100ms dopo la costruzione la velocità non si calcola (`#lastSnapTime` parte dal costruttore).
    await waitMs(150);
    for (let i = 0; i < 6; i++) wheel(scroller);
    eq(await moved(scroller), 800);
    await frames(10);
    eq(await settledValue(scroller), 800, 'resta al punto');
    instance.destroy();
});

await test('snap: rotella lenta (scatti distanziati) → scroll libero, nessuno snap', async () => {
    const { screen, scroller } = setup();
    const instance = await create({
        screen,
        scroller,
        snapPoints: [0, 50, 100],
    });
    // Nei primi 100ms dopo la costruzione la velocità non si calcola (`#lastSnapTime` parte dal costruttore).
    await waitMs(150);
    for (let i = 0; i < 3; i++) {
        wheel(scroller);
        await waitMs(250);
    }
    eq(await settledValue(scroller), 180);
    instance.destroy();
});

await test('figli: uno scrollTrigger dentro il contenuto segue lo scroll del plugin', async () => {
    const { screen, scroller } = setup();
    const item = document.createElement('div');
    item.style.cssText =
        'position:absolute;top:1000px;height:200px;width:100px';
    scroller.append(item);
    // Range da quando il top dell'elemento tocca il fondo dello screen (1000 − 400 = 600) a quando tocca la cima (1000).
    const child = MobScroll.createScrollTrigger({
        item,
        propierties: 'x',
        range: '100px',
        start: 'bottom',
        end: 'top',
    });
    const instance = await create({ screen, scroller, children: [child] });
    await instance.move(50);
    await settledValue(scroller);
    await frames(5);
    const match = item.style.transform.match(/translateX\((-?[\d.]+)px\)/);
    ok(match, `transform '${item.style.transform}'`);
    close(Number(match?.[1]), 50, 1, 'scroll 800 = metà range');
    instance.destroy();
});

done();
