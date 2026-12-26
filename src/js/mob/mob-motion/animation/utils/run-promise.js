import { MobCore } from '../../../mob-core/index.js';

/**
 * Promise of a run ( time tween, spring, lerp ): one Promise per run, opened by the first call and closed on arrival
 * ( resolve ) or by an explicit stop ( reject ). Closed before being settled, so a new call can open the next one.
 */
export default class MobRunPromise {
    /**
     * @type {Promise<void> | undefined}
     */
    #promise;

    /**
     * @type {(() => void) | undefined}
     */
    #resolve;

    /**
     * @type {((value: any) => void) | undefined}
     */
    #reject;

    /**
     * @returns {void}
     */
    #close() {
        this.#promise = undefined;
        this.#resolve = undefined;
        this.#reject = undefined;
    }

    /**
     * @returns {boolean}
     */
    isOpen() {
        return this.#promise !== undefined;
    }

    /**
     * Promise of the active run.
     *
     * @returns {Promise<void> | undefined}
     */
    get() {
        return this.#promise;
    }

    /**
     * Promise of the active run, a new one if there is none.
     *
     * @returns {Promise<void>}
     */
    open() {
        this.#promise ??= new Promise((resolve, reject) => {
            this.#resolve = resolve;
            this.#reject = reject;
        });

        return this.#promise;
    }

    /**
     * @returns {void}
     */
    resolve() {
        const resolve = this.#resolve;
        this.#close();
        resolve?.();
    }

    /**
     * @returns {void}
     */
    reject() {
        const reject = this.#reject;
        this.#close();
        reject?.(MobCore.ANIMATION_STOP_REJECT);
    }
}
