/**
 * Parallax: valore = (scroll + punto di allineamento − offset dell'elemento) / (10 − range) / 2, zero nel punto
 * neutro (`align`). Range (velocità), align (center, top, bottom, start, numero), reverse, onSwitch, opacity
 * (opacityStart/opacityEnd), elemento fuori viewport, propierties 'tween', destroy. Gira NEL BROWSER con scroll reale
 * della finestra (viewport 1280×800).
 *
 * Geometria comune: elementi alti 200px con top a 2000px. align 'center' → neutro quando il centro dell'elemento è al
 * centro dello schermo (scrollY 1700).
 *
 * Spec: docs/data/mob-motion/parallax.json, docs/snippets/mob-motion/parallax-*.js;
 * src/js/todo/test-concept/MOB-MOTION.md §5 "Browser".
 */
import { MobScroll, MobTween } from '@mobMotion';
import { test, eq, done } from '../../infra/browser-harness.js';
import { stage, frames, scrollToY } from '../../infra/mob-motion-dom.js';

const root = stage(
    '<div class="page" style="position:relative;height:6000px"></div>'
);
const page = /** @type {HTMLElement} */ (root.querySelector('.page'));

let left = 0;

/** @returns {HTMLElement} */
const box = () => {
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;top:2000px;left:${left}px;width:20px;height:200px`;
    left += 25;
    page.append(el);
    return el;
};

/** @param {Record<string, any>} options */
const parallax = (options) => {
    const instance = MobScroll.createParallax({ propierties: 'y', ...options });
    instance.init();
    return instance;
};

const FORCE_3D = 'translate3d(0px, 0px, 0px) ';

/** @param {HTMLElement} el */
const transform = (el) => el.style.transform.split(FORCE_3D).join('');

/**
 * @param {number[]} positions
 * @param {() => any} read
 * @param {{ scrollEnd?: boolean }} [options]
 */
const sample = async (positions, read, { scrollEnd = false } = {}) => {
    const out = [];
    for (const y of positions) {
        await scrollToY(y, { scrollEnd });
        out.push(read());
    }
    return out;
};

/** @param {number[]} values */
const translateY = (values) =>
    values.map((value) => `translateY(${value}px)`).join();

await test('align center (default): neutro al centro dello schermo, lineare, segno dato dalla direzione', async () => {
    await scrollToY(0);
    const el = box();
    const instance = parallax({ item: el, range: 2 });
    // (scroll - 1700) / 8 / 2
    const values = await sample([1300, 1500, 1700, 1900, 2100], () =>
        transform(el)
    );
    eq(values.join(), translateY([-25, -12.5, 0, 12.5, 25]));
    instance.destroy();
});

await test('range: più alto (verso 10) = più veloce', async () => {
    await scrollToY(0);
    const slow = box();
    const fast = box();
    const a = parallax({ item: slow, range: 2 });
    const b = parallax({ item: fast, range: 6 });
    await scrollToY(1300);
    eq(
        `${transform(slow)} ${transform(fast)}`,
        'translateY(-25px) translateY(-50px)'
    );
    a.destroy();
    b.destroy();
});

await test("align top, bottom, start: neutro con l'elemento sul bordo alto / basso, o a scroll 0", async () => {
    await scrollToY(0);
    const top = box();
    const bottom = box();
    const start = box();
    const instances = [
        parallax({ item: top, range: 2, align: 'top' }),
        parallax({ item: bottom, range: 2, align: 'bottom' }),
        parallax({ item: start, range: 2, align: 'start' }),
    ];
    // top: (scroll - 2000) / 16; bottom: (scroll + 600 - 2000) / 16; start: scroll / 16.
    const values = await sample([1400, 2000], () =>
        [transform(top), transform(bottom), transform(start)].join(' ')
    );
    eq(
        values.join(' | '),
        [
            'translateY(-37.5px) translateY(0px) translateY(87.5px)',
            'translateY(0px) translateY(37.5px) translateY(125px)',
        ].join(' | ')
    );
    for (const instance of instances) instance.destroy();
});

// INCOERENZA 18 (corretta): align numerico = percentuale dello schermo dal bordo basso, sul top dell'elemento.
await test('align numerico: neutro con il top dell’elemento ad align% dal bordo basso (0 = basso, 100 = alto)', async () => {
    await scrollToY(0);
    const els = [box(), box(), box()];
    const instances = [0, 25, 100].map((align, index) =>
        parallax({ item: els[index], range: 2, align })
    );
    // top dell'elemento a 800 (0), 600 (25), 0 (100) px dal bordo alto → scroll 1200, 1400, 2000.
    const read = () => els.map((el) => transform(el)).join(' ');
    const values = await sample([1200, 1400, 2000], read);
    eq(values[0].split(' ')[0], 'translateY(0px)', 'align 0');
    eq(values[1].split(' ')[1], 'translateY(0px)', 'align 25');
    eq(values[2].split(' ')[2], 'translateY(0px)', 'align 100');
    // Pendenza come gli altri align: (scroll - neutro) / 16.
    eq(values[2].split(' ')[1], 'translateY(37.5px)', 'align 25 a 2000');
    for (const instance of instances) instance.destroy();
});

await test('reverse: segno invertito', async () => {
    await scrollToY(0);
    const el = box();
    const instance = parallax({ item: el, range: 2, reverse: true });
    const values = await sample([1300, 2100], () => transform(el));
    eq(values.join(), translateY([25, -25]));
    instance.destroy();
});

await test('onSwitch: in-stop, in-back, out-stop, out-back intorno al punto neutro', async () => {
    await scrollToY(0);
    const names = ['in-stop', 'in-back', 'out-stop', 'out-back'];
    const els = names.map(() => box());
    const instances = names.map((onSwitch, index) =>
        parallax({ item: els[index], range: 2, onSwitch })
    );
    const read = () => els.map((el) => transform(el)).join(' ');
    const [before, after] = await sample([1300, 2100], read);
    // Prima del neutro (valore negativo) e dopo (positivo).
    eq(
        before,
        'translateY(-25px) translateY(-25px) translateY(0px) translateY(25px)'
    );
    eq(
        after,
        'translateY(0px) translateY(-25px) translateY(25px) translateY(25px)'
    );
    for (const instance of instances) instance.destroy();
});

await test('opacity (default opacityStart 100, opacityEnd 0): da 0 entrando dal basso a 1 al bordo alto', async () => {
    await scrollToY(0);
    const el = box();
    const instance = parallax({ item: el, propierties: 'opacity' });
    const values = await sample(
        [1200, 1600, 2000, 2200],
        () => el.style.opacity
    );
    eq(values.join(), '0,0.5,1,1');
    instance.destroy();
});

await test('opacity con opacityStart 50 e opacityEnd 25: da 0 a 50vh a 1 a 25vh (top dell’elemento)', async () => {
    await scrollToY(0);
    const el = box();
    const instance = parallax({
        item: el,
        propierties: 'opacity',
        opacityStart: 50,
        opacityEnd: 25,
    });
    const values = await sample(
        [1500, 1600, 1700, 1800, 1900],
        () => el.style.opacity
    );
    eq(values.join(), '0,0,0.5,1,1');
    instance.destroy();
});

await test('fuori viewport: nessun aggiornamento (resta l’ultimo valore)', async () => {
    await scrollToY(0);
    const el = box();
    const instance = parallax({ item: el, range: 2 });
    await scrollToY(1300);
    eq(transform(el), 'translateY(-25px)');
    await scrollToY(0);
    eq(transform(el), 'translateY(-25px)');
    instance.destroy();
});

await test("propierties 'tween': scrollerTween, from = valore nel punto neutro, to moltiplicatore", async () => {
    await scrollToY(0);
    /** @type {any[]} */
    const values = [];
    const tween = MobTween.createScrollerTween({
        from: { x: 10 },
        to: { x: 100 },
    });
    tween.subscribe(({ x }) => values.push(x));
    const instance = parallax({
        item: box(),
        propierties: 'tween',
        tween,
        range: 2,
    });
    const result = await sample([1700, 1300, 2100], () => values.at(-1), {
        scrollEnd: true,
    });
    // range ignorato (solo built-in): progresso = (scroll - 1700) / (2 * durata 10), x = from + (to - from) * progresso
    // / durata. Neutro: from; ±400px → ±2 durate → 10 ∓ 180.
    eq(result.join(), '10,-170,190');
    instance.destroy();
    tween.destroy();
});

await test('destroy: nessun aggiornamento dopo', async () => {
    await scrollToY(0);
    const el = box();
    const instance = parallax({ item: el, range: 2 });
    await scrollToY(1300);
    instance.destroy();
    await frames(2);
    await scrollToY(1500);
    eq(transform(el), '');
});

await scrollToY(0);
done();
