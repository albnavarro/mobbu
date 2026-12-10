/**
 * Plugin `MobMouseParallax`: l'elemento si sposta seguendo il mouse (spring). Gira NEL BROWSER (viewport 1280×800).
 *
 * Spec: nessuna doc del sito; intento dal modulo src/js/mob/mob-motion/plugin/mouse-parallax/mouse-parallax.js
 * (+ type.d.ts): spostamento = distanza del mouse dal centro diviso `rangeX`/`rangeY` (default 100). Centro della
 * finestra con `centerToViewoport` (default true), altrimenti centro dell'elemento nella pagina (segue lo scroll).
 */
import { MobMouseParallax } from '@mobMotionPlugin';
import { test, eq, close, done } from '../../../infra/browser-harness.js';
import {
    stage,
    frames,
    waitFor,
    scrollToY,
} from '../../../infra/mob-motion-dom.js';

const root = stage(
    '<div class="page" style="position:relative;height:4000px"></div>'
);
const page = /** @type {HTMLElement} */ (root.querySelector('.page'));

/** Elemento 300×200 a left 200, top 1000. */
const box = () => {
    const el = document.createElement('div');
    el.style.cssText =
        'position:absolute;left:200px;top:1000px;width:300px;height:200px';
    page.append(el);
    return el;
};

/**
 * @param {number} clientX
 * @param {number} clientY
 */
const mouse = (clientX, clientY) =>
    window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY }));

/**
 * Spostamento letto dal transform (`translateX(…) translateY(…)`).
 *
 * @param {HTMLElement} el
 */
const offsetOf = (el) => {
    const match = el.style.transform.match(
        /translateX\((-?[\d.]+)px\) translateY\((-?[\d.]+)px\)/
    );
    if (!match) throw new Error(`transform: '${el.style.transform}'`);
    return { x: Number(match[1]), y: Number(match[2]) };
};

/**
 * Spostamento finale: attende che la spring parta (`translate3D` durante il moto) e si fermi (onComplete: transform
 * senza `translate3D`).
 *
 * @param {HTMLElement} el
 */
const settledOffset = async (el) => {
    await waitFor(() => /translate3d/i.test(el.style.transform), {
        label: 'spring partita',
    });
    await waitFor(() => el.style.transform.startsWith('translateX'), {
        label: 'spring ferma',
    });
    return offsetOf(el);
};

await test('centro della finestra (default): (mouse − centro) / 100', async () => {
    await scrollToY(0);
    const el = box();
    const parallax = new MobMouseParallax({ item: el });
    parallax.init();
    mouse(1000, 600);
    const { x, y } = await settledOffset(el);
    close(x, (1000 - 640) / 100, 0.05, 'x');
    close(y, (600 - 400) / 100, 0.05, 'y');
    mouse(140, 100);
    const back = await settledOffset(el);
    close(back.x, -5, 0.05, 'x a sinistra');
    close(back.y, -3, 0.05, 'y in alto');
    parallax.destroy();
    el.remove();
});

await test('rangeX/rangeY: dividono la distanza', async () => {
    await scrollToY(0);
    const el = box();
    const parallax = new MobMouseParallax({ item: el, rangeX: 20, rangeY: 50 });
    parallax.init();
    mouse(840, 500);
    const { x, y } = await settledOffset(el);
    close(x, 200 / 20, 0.05, 'x');
    close(y, 100 / 50, 0.05, 'y');
    parallax.destroy();
    el.remove();
});

await test('centro della finestra: lo scroll non cambia lo spostamento (conta la posizione sullo schermo)', async () => {
    await scrollToY(0);
    const el = box();
    const parallax = new MobMouseParallax({ item: el });
    parallax.init();
    mouse(1000, 600);
    await settledOffset(el);
    await scrollToY(300);
    await frames(10);
    eq(/translate3d/i.test(el.style.transform), false, 'nessun moto');
    const { x, y } = offsetOf(el);
    close(x, 3.6, 0.05, 'x');
    close(y, 2, 0.05, 'y');
    parallax.destroy();
    el.remove();
});

await test('centerToViewoport false: rispetto al centro dell’elemento nella pagina, lo scroll sposta il punto', async () => {
    await scrollToY(0);
    const el = box();
    const parallax = new MobMouseParallax({
        item: el,
        centerToViewoport: false,
    });
    parallax.init();
    // Centro dell'elemento nella pagina: (350, 1100).
    mouse(500, 600);
    const first = await settledOffset(el);
    close(first.x, (500 - 350) / 100, 0.05, 'x');
    close(first.y, (600 - 1100) / 100, 0.05, 'y');
    // Mouse fermo, pagina scorsa di 300: il puntatore è 300px più in basso nella pagina.
    await scrollToY(300);
    const scrolled = await settledOffset(el);
    close(scrolled.x, 1.5, 0.05, 'x invariata');
    close(scrolled.y, (900 - 1100) / 100, 0.05, 'y dopo lo scroll');
    parallax.destroy();
    el.remove();
});

await test('destroy: il mouse non sposta più l’elemento', async () => {
    await scrollToY(0);
    const el = box();
    const parallax = new MobMouseParallax({ item: el });
    parallax.init();
    mouse(740, 500);
    const before = await settledOffset(el);
    parallax.destroy();
    const transform = el.style.transform;
    mouse(100, 100);
    await frames(20);
    eq(el.style.transform, transform);
    close(before.x, 1, 0.05);
    el.remove();
});

await scrollToY(0);
done();
