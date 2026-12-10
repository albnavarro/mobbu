/**
 * ScrollTrigger: proprietà built-in (x, y, rotate, scale, opacity, unità px/vw), start/end con offset, reverse,
 * eventi (stato all'init, sequenza scendendo/risalendo), onTick, propierties 'tween' (scrollerTween, sequencer),
 * dynamicRange/dynamicStart/dynamicEnd, refresh, trigger/applyTo, breakpoint, ease lerp, destroy. Gira NEL BROWSER
 * con scroll reale della finestra (viewport 1280×800).
 *
 * Geometria comune: elementi alti 200px con top a 2000px; start 'bottom' (top dell'elemento sul bordo basso dello
 * schermo → scrollY 1200), end 'bottom +50vh' (top a metà schermo → scrollY 1600). Range attivo: 1200–1600.
 *
 * Spec: docs/data/mob-motion/scroll-trigger.json, docs/snippets/mob-motion/scroll-trigger-*.js;
 * test/docs/MOB-MOTION.md §5 "Browser".
 */
import { MobScroll, MobTween } from '@mobMotion';
import {
    test,
    eq,
    ok,
    captureConsole,
    done,
} from '../../infra/browser-harness.js';
import {
    stage,
    frames,
    scrollToY,
    waitFor,
} from '../../infra/mob-motion-dom.js';

const root = stage(
    '<div class="page" style="position:relative;height:6000px"></div>'
);
const page = /** @type {HTMLElement} */ (root.querySelector('.page'));

let left = 0;

/**
 * Nuovo elemento assoluto (top 2000px salvo diversa indicazione), ciascuno in una colonna diversa.
 *
 * @param {{ top?: number; height?: number }} [options]
 * @returns {HTMLElement}
 */
const box = ({ top = 2000, height = 200 } = {}) => {
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;top:${top}px;left:${left}px;width:20px;height:${height}px`;
    left += 25;
    page.append(el);
    return el;
};

/**
 * ScrollTrigger sul range 1200–1600 (salvo override), inizializzato.
 *
 * @param {Record<string, any>} options
 */
const trigger = (options) => {
    const instance = MobScroll.createScrollTrigger({
        start: 'bottom',
        end: 'bottom +50vh',
        ...options,
    });
    instance.init();
    return instance;
};

const FORCE_3D = 'translate3d(0px, 0px, 0px) ';

/**
 * Transform senza il prefisso `translate3d(0px, 0px, 0px)` che lo scroller aggiunge durante lo scroll (force3D) e
 * toglie a fine scroll (test dedicato più sotto).
 *
 * @param {HTMLElement} el
 */
const transform = (el) => el.style.transform.split(FORCE_3D).join('');

/**
 * Scorre alle posizioni date e raccoglie `read()` a ciascuna. Con `scrollEnd` attende anche la fine scroll di MobCore
 * (le subscribe dei tween arrivano qualche frame dopo lo scroll).
 *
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

await test('x con range in px: lineare tra start ed end, bloccato fuori, anche risalendo', async () => {
    await scrollToY(0);
    const el = box();
    const st = trigger({ item: el, propierties: 'x', range: '100px' });
    const values = await sample([1200, 1300, 1400, 1600, 2000, 1400, 800], () =>
        transform(el)
    );
    eq(
        values.join(),
        [0, 25, 50, 100, 100, 50, 0].map((v) => `translateX(${v}px)`).join()
    );
    st.destroy();
});

await test('proprietà built-in: y, rotate, scale (moltiplicatore da 1), opacity, unità vw', async () => {
    await scrollToY(0);
    const els = {
        y: box(),
        rotate: box(),
        scale: box(),
        opacity: box(),
        vw: box(),
    };
    const instances = [
        trigger({ item: els.y, propierties: 'y', range: '-100px' }),
        trigger({ item: els.rotate, propierties: 'rotate', range: '45deg' }),
        trigger({ item: els.scale, propierties: 'scale', range: '0.5' }),
        trigger({ item: els.opacity, propierties: 'opacity', range: '-1' }),
        trigger({ item: els.vw, propierties: 'x', range: '10vw' }),
    ];
    const read = () =>
        [
            transform(els.y),
            transform(els.rotate),
            transform(els.scale),
            els.opacity.style.opacity,
            transform(els.vw),
        ].join(' ');
    const [half, end] = await sample([1400, 1600], read);
    eq(
        half,
        'translateY(-50px) rotate(22.5deg) scale(1.25) 0.5 translateX(64px)'
    );
    eq(end, 'translateY(-100px) rotate(45deg) scale(1.5) 0 translateX(128px)');
    for (const instance of instances) instance.destroy();
});

await test('reverse: il valore va dal range a 0', async () => {
    await scrollToY(0);
    const el = box();
    const st = trigger({
        item: el,
        propierties: 'x',
        range: '100px',
        reverse: true,
    });
    const values = await sample([1200, 1400, 1600], () => transform(el));
    eq(values.join(), 'translateX(100px),translateX(50px),translateX(0px)');
    st.destroy();
});

await test("start/end con offset: 'bottom +100px' → 'top' e 'bottom' → 'top +40px -height'", async () => {
    await scrollToY(0);
    // start: top dell'elemento 100px sopra il bordo basso (1300); end: top sul bordo alto (2000).
    const a = box();
    const stA = trigger({
        item: a,
        propierties: 'x',
        range: '100px',
        start: 'bottom +100px',
        end: 'top',
    });
    // end: bordo basso dell'elemento 40px sotto il bordo alto dello schermo (top a -160 → 2160).
    const b = box();
    const stB = trigger({
        item: b,
        propierties: 'x',
        range: '96px',
        end: 'top +40px -height',
    });
    const values = await sample(
        [1300, 1650, 2000, 2160],
        () => `${transform(a)} ${transform(b)}`
    );
    eq(
        values.join(' | '),
        [
            'translateX(0px) translateX(10px)',
            'translateX(50px) translateX(45px)',
            'translateX(100px) translateX(80px)',
            'translateX(100px) translateX(96px)',
        ].join(' | ')
    );
    stA.destroy();
    stB.destroy();
});

await test('init con la pagina già dentro il range: valore applicato subito', async () => {
    await scrollToY(1400);
    const el = box();
    const st = trigger({ item: el, propierties: 'x', range: '100px' });
    await frames(3);
    eq(transform(el), 'translateX(50px)');
    st.destroy();
});

await test("eventi all'init: uno solo, che descrive la posizione (prima → onLeaveBack, dentro → onEnter, dopo → onLeave)", async () => {
    /** @type {string[]} */
    const events = [];
    /** @param {string} name */
    const listeners = (name) => ({
        onEnter: () => events.push(`${name}:enter`),
        onEnterBack: () => events.push(`${name}:enterBack`),
        onLeave: () => events.push(`${name}:leave`),
        onLeaveBack: () => events.push(`${name}:leaveBack`),
    });
    await scrollToY(1400);
    // Tre elementi: la pagina (1400) è prima, dentro, dopo i rispettivi range.
    const before = trigger({
        item: box({ top: 3000 }),
        ...listeners('before'),
    });
    const inside = trigger({
        item: box({ top: 2000 }),
        ...listeners('inside'),
    });
    const after = trigger({ item: box({ top: 1000 }), ...listeners('after') });
    await frames(3);
    eq(events.sort().join(), 'after:leave,before:leaveBack,inside:enter');
    for (const instance of [before, inside, after]) instance.destroy();
});

await test('eventi: scendendo onEnter → onLeave, risalendo onEnterBack → onLeaveBack, ciascuno una volta', async () => {
    await scrollToY(0);
    /** @type {string[]} */
    const events = [];
    const st = trigger({
        item: box(),
        onEnter: () => events.push('enter'),
        onEnterBack: () => events.push('enterBack'),
        onLeave: () => events.push('leave'),
        onLeaveBack: () => events.push('leaveBack'),
    });
    await frames(3);
    events.length = 0;
    await sample([1300, 1400, 1700, 2000, 1500, 1300, 500], () => {});
    eq(events.join(), 'enter,leave,enterBack,leaveBack');
    st.destroy();
});

await test('onTick: riceve il valore applicato', async () => {
    await scrollToY(0);
    /** @type {any[]} */
    const ticks = [];
    const st = trigger({
        item: box(),
        propierties: 'x',
        range: '100px',
        onTick: ({ value }) => ticks.push(value),
    });
    await scrollToY(1400);
    eq(ticks.at(-1), 50);
    st.destroy();
});

await test("propierties 'tween': scrollerTween pilotato dal progresso (from → to)", async () => {
    await scrollToY(0);
    /** @type {any[]} */
    const values = [];
    const tween = MobTween.createScrollerTween({
        from: { x: 10, y: 20 },
        to: { x: 40, y: 10 },
    });
    tween.subscribe((value) => values.push(value));
    const st = trigger({ item: box(), propierties: 'tween', tween });
    const result = await sample(
        [1300, 1400, 1600, 2000],
        () => {
            const { x, y } = values.at(-1);
            return `${x},${y}`;
        },
        { scrollEnd: true }
    );
    eq(result.join(' '), '17.5,17.5 25,15 40,10 40,10');
    st.destroy();
    tween.destroy();
});

await test("propierties 'tween': sequencer con goTo su una parte della durata", async () => {
    await scrollToY(0);
    /** @type {number[]} */
    const values = [];
    const sequencer = MobTween.createSequencer({ data: { x: 0 } }).goTo(
        { x: 100 },
        { start: 5, end: 10 }
    );
    sequencer.subscribe(({ x }) => values.push(x));
    const st = trigger({ item: box(), propierties: 'tween', tween: sequencer });
    // durata 10: fermo nella prima metà, poi lineare (ease di default del sequencer: easeLinear).
    const result = await sample([1300, 1400, 1500, 1600], () => values.at(-1), {
        scrollEnd: true,
    });
    eq(result.join(), '0,0,50,100');
    st.destroy();
    sequencer.destroy();
});

await test('dynamicRange, dynamicStart, dynamicEnd: funzioni rilette a ogni refresh', async () => {
    await scrollToY(0);
    const el = box();
    let range = 100;
    let endValue = 400;
    const st = MobScroll.createScrollTrigger({
        item: el,
        propierties: 'x',
        dynamicRange: () => range,
        dynamicStart: { position: 'bottom', value: () => 0 },
        dynamicEnd: { position: 'bottom', value: () => endValue },
    });
    st.init();
    await scrollToY(1400);
    eq(transform(el), 'translateX(50px)');
    range = 200;
    endValue = 800;
    st.refresh();
    await frames(3);
    // range 1200–2000: a 1400 un quarto di 200.
    eq(transform(el), 'translateX(50px)');
    await scrollToY(1600);
    eq(transform(el), 'translateX(100px)');
    st.destroy();
});

await test("refresh: ricalcola le posizioni dopo uno spostamento dell'elemento", async () => {
    await scrollToY(0);
    const el = box();
    const st = trigger({ item: el, propierties: 'x', range: '100px' });
    await scrollToY(1400);
    eq(transform(el), 'translateX(50px)');
    el.style.top = '2100px';
    st.refresh();
    await frames(3);
    eq(transform(el), 'translateX(25px)');
    st.destroy();
});

await test('trigger e applyTo: posizione letta dal trigger, stile applicato ad applyTo', async () => {
    await scrollToY(0);
    const item = box({ top: 500 });
    const triggerEl = box({ top: 2000 });
    const target = box({ top: 100 });
    const st = trigger({
        item,
        trigger: triggerEl,
        applyTo: target,
        propierties: 'x',
        range: '100px',
    });
    await scrollToY(1400);
    eq(transform(target), 'translateX(50px)');
    eq(transform(item), '');
    st.destroy();
});

await test('breakpoint: fuori dalla media query nessuno stile; dentro sì (viewport 1280)', async () => {
    await scrollToY(0);
    const off = box();
    const on = box();
    const stOff = trigger({
        item: off,
        propierties: 'x',
        range: '100px',
        breakpoint: 'xLarge',
        queryType: 'min',
    });
    const stOn = trigger({
        item: on,
        propierties: 'x',
        range: '100px',
        breakpoint: 'xLarge',
        queryType: 'max',
    });
    await scrollToY(1400);
    eq(transform(off), '');
    eq(transform(on), 'translateX(50px)');
    stOff.destroy();
    stOn.destroy();
});

await test('ease lerp: converge al valore finale', async () => {
    await scrollToY(0);
    const el = box();
    const st = trigger({
        item: el,
        propierties: 'x',
        range: '100px',
        ease: true,
        easeType: 'lerp',
    });
    await scrollToY(1600);
    await waitFor(() => transform(el) === 'translateX(100px)', {
        label: `lerp (${transform(el)})`,
    });
    st.destroy();
});

await test('force3D: translate3d durante lo scroll, tolto a fine scroll; disableForce3D: mai', async () => {
    // INCOERENZA 20 (corretta): il test precedente scrolla e distrugge la sua istanza ~100ms prima; il suo debounce di
    // fine scroll non scatta più sulle istanze di questo test (prima: translate3d tolto a scroll in corso, a caso).
    await scrollToY(0);
    const el = box();
    const plain = box();
    const st = trigger({ item: el, propierties: 'x', range: '100px' });
    const stPlain = trigger({
        item: plain,
        propierties: 'x',
        range: '100px',
        disableForce3D: true,
    });
    await scrollToY(1400);
    eq(el.style.transform, `${FORCE_3D}translateX(50px)`);
    eq(plain.style.transform, 'translateX(50px)');
    await scrollToY(1500, { scrollEnd: true });
    eq(el.style.transform, 'translateX(75px)');
    eq(plain.style.transform, 'translateX(75px)');
    st.destroy();
    stPlain.destroy();
});

await test('init chiamato due volte: warning, nessun effetto', async () => {
    const st = trigger({ item: box(), propierties: 'x', range: '100px' });
    const { warn } = await captureConsole(() => st.init());
    eq(warn.length, 1);
    ok(
        warn[0].includes('init() method cannot be launched more than once'),
        warn[0]
    );
    st.destroy();
});

await test('destroy: nessun aggiornamento dopo, stile applicato rimosso', async () => {
    await scrollToY(0);
    const el = box();
    /** @type {string[]} */
    const events = [];
    const st = trigger({
        item: el,
        propierties: 'x',
        range: '100px',
        onEnter: () => events.push('enter'),
    });
    await scrollToY(1400);
    st.destroy();
    await frames(2);
    eq(transform(el), '');
    events.length = 0;
    await scrollToY(1600);
    eq(transform(el), '');
    eq(events.length, 0);
});

// INCOERENZA 17 (corretta): destroy toglie solo lo stile applicato dall'istanza.
await test('destroy: toglie solo la proprietà applicata e will-change, conserva gli altri stili inline', async () => {
    await scrollToY(0);
    const el = box();
    const fade = box();
    el.style.color = 'red';
    const st = trigger({ item: el, propierties: 'x', range: '100px' });
    const stFade = trigger({ item: fade, propierties: 'opacity', range: '-1' });
    await scrollToY(1400);
    st.destroy();
    stFade.destroy();
    eq(el.style.transform, '');
    eq(el.style.willChange, '');
    eq(
        `${el.style.position} ${el.style.top} ${el.style.color}`,
        'absolute 2000px red'
    );
    eq(fade.style.opacity, '');
    eq(`${fade.style.position} ${fade.style.top}`, 'absolute 2000px');
});

await test("destroy con propierties 'tween': lo stile lo scrive la subscribe, viene azzerato tutto lo style inline", async () => {
    await scrollToY(0);
    const el = box();
    const tween = MobTween.createScrollerTween({
        from: { x: 0 },
        to: { x: 100 },
    });
    tween.subscribe(({ x }) => {
        el.style.translate = `${x}px`;
    });
    const st = trigger({ item: el, propierties: 'tween', tween });
    await scrollToY(1400, { scrollEnd: true });
    eq(el.style.translate, '50px');
    st.destroy();
    eq(el.getAttribute('style') ?? '', '');
    tween.destroy();
});

await scrollToY(0);
done();
