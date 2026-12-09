/**
 * Primo avvio del loop di MobCore: il tempo del loop deve seguire quello reale e un time tween deve durare quanto
 * `duration` anche nei primi frame del processo.
 *
 * Una frequenza per file (la misura degli fps vale per processo): `first-run-{60,120}hz.test.js`.
 *
 * Regressione INCOERENZA 8 (src/js/todo/test-concept/INCOERENZE.md): al primo avvio `handle-frame.js` scambiava il
 * tempo dall'import al primo frame per un lag e compensava avanzando di `round(1000 / fps)` con `fps` iniziale 60: a
 * 120Hz il tempo del loop correva al doppio. Ora il primo frame è trattato come una ripartenza.
 *
 * Spec: docs/data/mob-motion/tween-spring-lerp.json ("duration: The animation duration in milliseconds").
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { advance, warmup, getNow } from '../../../infra/fake-browser.js';

const { MobTween } = await import('../../../../src/js/mob/mob-motion/index.js');
const { MobCore } = await import('../../../../src/js/mob/mob-core/index.js');

/**
 * @param {number} hz
 * @param {{ todo?: string }} [options]
 */
export const firstRun = (hz, options = {}) => {
    before(async () => {
        await warmup(hz);
        // Come nel browser: tra l'import e il primo frame del loop passa del tempo (caricamento della pagina).
        await advance(1000, hz);
    });

    test(
        `@${hz}Hz primo avvio del loop: time segue il tempo reale, un tween da 1000ms dura 1000ms`,
        options,
        async () => {
            /** @type {{ now: number; time: number }[]} */
            const samples = [];
            let running = true;
            const loop = () =>
                MobCore.useNextFrame(({ time }) => {
                    samples.push({ now: getNow(), time });
                    if (running) loop();
                });
            MobCore.useFrame(() => loop());

            const tween = MobTween.createTimeTween({
                data: { x: 0 },
                duration: 1000,
            });
            const start = getNow();
            let doneAt = 0;
            tween.goTo({ x: 100 }).then(() => (doneAt = getNow() - start));
            await advance(500, hz);

            const first = samples[0];
            const last = samples.at(-1);
            assert.ok(first && last);
            const real = last.now - first.now;
            const loopTime = last.time - first.time;

            await advance(1500, hz);
            running = false;
            await advance(100, hz);
            tween.destroy();

            assert.ok(
                Math.abs(loopTime - real) <= 20,
                `tempo del loop ${loopTime}ms in ${Math.round(real)}ms reali`
            );
            assert.ok(
                Math.abs(doneAt - 1000) <= 50,
                `tween completato dopo ${Math.round(doneAt)}ms`
            );
        }
    );
};
