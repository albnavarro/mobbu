/**
 * Helper per i test DOM di MobMotion. Gira NEL BROWSER (viewport 1280×800, vedi browser-runner.js).
 *
 * - `stage(html)`: azzera i margini della pagina e inserisce l'HTML di prova in `#root`.
 * - `frames(n)`: attende n requestAnimationFrame.
 * - `scrollToY(y, { scrollEnd })`: scroll programmatico della finestra, poi evento scroll e qualche frame (con
 *   `scrollEnd` anche la fine scroll di MobCore).
 * - `waitFor(fn)`: ripete `fn` a ogni frame finché non restituisce un valore truthy.
 * - `waitMs(ms)`: attende `ms` di tempo reale (test che misurano il tempo, es. debounce).
 *
 * Vedi test/docs/MOB-MOTION.md §5 "Browser".
 */
import { MobCore } from '@mobCore';

/** @param {number} [count] */
export const frames = async (count = 1) => {
    for (let i = 0; i < count; i++) {
        await new Promise((resolve) =>
            requestAnimationFrame(() => resolve(undefined))
        );
    }
};

/**
 * @param {string} html
 * @returns {HTMLElement}
 */
export const stage = (html) => {
    document.documentElement.style.margin = '0';
    document.body.style.margin = '0';
    const root = /** @type {HTMLElement} */ (document.querySelector('#root'));
    root.innerHTML = html;
    return root;
};

/** Promise risolta alla prossima fine scroll di MobCore. */
export const nextScrollEnd = () =>
    new Promise((resolve) => {
        const unsubscribe = MobCore.useScrollEnd(() => {
            unsubscribe();
            resolve(undefined);
        });
    });

/**
 * Scroll della finestra fino a `y` (o `x` con `axis: 'x'`), poi l'evento `scroll` e 3 frame: i render legati allo
 * scroll (MobCore.useScroll → useFrame) sono avvenuti. Con `scrollEnd: true` attende anche la fine scroll di MobCore
 * (debounce ~200ms) per i render "a fine scroll". Se la posizione non cambia non c'è evento: solo i frame.
 *
 * @param {number} value
 * @param {{ axis?: 'x' | 'y'; scrollEnd?: boolean }} [options]
 */
export const scrollToY = async (
    value,
    { axis = 'y', scrollEnd = false } = {}
) => {
    const before = axis === 'y' ? window.scrollY : window.scrollX;
    if (before === value) {
        await frames(3);
        return;
    }
    const end = scrollEnd ? nextScrollEnd() : undefined;
    const scrolled = new Promise((resolve) =>
        window.addEventListener('scroll', () => resolve(undefined), {
            once: true,
        })
    );
    if (axis === 'y') window.scrollTo(0, value);
    else window.scrollTo(value, 0);
    await scrolled;
    await end;
    await frames(3);
};

/**
 * Attende almeno `ms` millisecondi di tempo reale, un frame alla volta.
 *
 * Per i test che misurano proprio il tempo reale (es. debounce di 200ms in
 * `test/browser/mob-core/debounced-events.test.js`), non come attesa "per sicurezza".
 *
 * @param {number} ms
 */
export const waitMs = async (ms) => {
    const start = performance.now();
    while (performance.now() - start < ms) await frames(1);
};

/**
 * @template T
 * @param {() => T} fn
 * @param {{ timeout?: number; label?: string }} [options]
 * @returns {Promise<T>}
 */
export const waitFor = async (
    fn,
    { timeout = 3000, label = 'waitFor' } = {}
) => {
    const start = performance.now();
    while (performance.now() - start < timeout) {
        const value = fn();
        if (value) return value;
        await frames(1);
    }
    throw new Error(`${label}: condizione non raggiunta in ${timeout}ms`);
};

/**
 * Scroll graduale della finestra fino a `value`, `step` px per frame (velocità realistica: i meccanismi che dipendono
 * dalla velocità, come l'anticipo del pin, non vedono salti). Poi fine scroll di MobCore e 3 frame.
 *
 * @param {number} value
 * @param {{ step?: number }} [options]
 */
export const scrollGradually = async (value, { step = 20 } = {}) => {
    let current = window.scrollY;
    while (current !== value) {
        current =
            value > current
                ? Math.min(value, current + step)
                : Math.max(value, current - step);
        window.scrollTo(0, current);
        await frames(1);
    }
    await nextScrollEnd();
    await frames(3);
};
