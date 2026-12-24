import { MobCore, MobDetectBindKey } from '../../../mob-core';
import { watchById } from '../../component/action/watch';
import { invalidateTick } from '../../queue/tick-invalidate';
import { repeaterTick } from '../../queue/tick-repeater';
import { getEnclosingObserved } from '../module-containers';

/**
 * Shared by bindText, bindObject and bindEffect: when to draw, what to observe, when to stop.
 *
 * @param {object} params
 * @param {string} params.id - Scope: the component that declares the bind.
 * @param {HTMLElement} params.element
 * @param {string[]} params.observe - Explicit dependencies.
 * @param {import('./type').BindDraw} params.draw
 * @returns {{ update: () => Promise<void>; firstDraw: () => void; track: import('./type').Track }}
 */
export const createBindWatcher = ({ id, element, observe, draw }) => {
    const ref = new WeakRef(element);
    let isRunning = false;

    /**
     * False after the unsubscribe: the bind is over, a draw still waiting for its frame must not observe again.
     */
    let isActive = true;

    /**
     * @type {Map<string, () => void>}
     */
    const watchers = new Map();

    /**
     * Undefined if the bind is over or the node is garbage collected.
     *
     * @returns {HTMLElement | undefined}
     */
    const getNode = () => (isActive ? ref.deref() : undefined);

    /**
     * As above, or if the node is detached.
     *
     * @returns {HTMLElement | undefined}
     */
    const getConnected = () => {
        const node = getNode();
        return node?.isConnected ? node : undefined;
    };

    const unsubscribe = () => {
        isActive = false;
        for (const unwatch of watchers.values()) unwatch();
        watchers.clear();
    };

    /**
     * Repeat and invalidate first: the node can be removed by the same change.
     */
    const update = async () => {
        await repeaterTick();
        await invalidateTick();

        if (!getConnected()) {
            unsubscribe();
            return;
        }

        /**
         * Wait for all props is settled.
         */
        if (isRunning) return;
        isRunning = true;

        MobCore.useNextLoop(() => {
            MobCore.useFrame(() => {
                isRunning = false;
                const node = getConnected();

                if (node) draw(node, track);
                else unsubscribe();
            });
        });
    };

    /**
     * For the binds that do not draw in the first render ( bindEffect ): once, even if nothing is observed.
     */
    const firstDraw = () => {
        MobCore.useFrame(() => {
            const node = getNode();
            if (node) draw(node, track);
        });
    };

    /**
     * @param {string[]} props
     * @returns {void}
     */
    const watch = (props) => {
        for (const prop of props) {
            if (watchers.has(prop)) continue;
            watchers.set(prop, watchById(id, prop, update));
        }
    };

    /**
     * Synchronous code only: the detection uses a global variable.
     *
     * @type {import('./type').Track}
     */
    const track = (fn) => {
        MobDetectBindKey.initializeCurrentDependencies();
        const result = fn();
        watch(MobDetectBindKey.getCurrentDependencies());
        return result;
    };

    /**
     * The props of the enclosing modules are always observed, even if the bind never reads them: a plain DOM node has no
     * life cycle, the notification that removes it is the only one that can unsubscribe it.
     */
    watch([...observe, ...getEnclosingObserved({ id, node: element })]);

    return { update, firstDraw, track };
};

/**
 * Bind that renders a string ( bindText, bindObject ): replace the content only if the output is changed.
 *
 * @param {object} params
 * @param {string} params.id
 * @param {HTMLElement} params.element
 * @param {string[]} params.observe
 * @param {(track: import('./type').Track) => string} params.render
 * @param {string} params.initialRender
 * @returns {void}
 */
export const createContentBind = ({
    id,
    element,
    observe,
    render,
    initialRender,
}) => {
    let lastRender = initialRender;

    const { update, track } = createBindWatcher({
        id,
        element,
        observe,
        draw: (node, trackReads) => {
            const content = render(trackReads);
            if (content === lastRender) return;

            lastRender = content;
            node.textContent = '';
            node.insertAdjacentHTML('afterbegin', content);
        },
    });

    /**
     * First tracked read. Different output: the state is changed between the first render and this initialization ( the
     * watchers did not exist yet, e.g. bind inside a repeater item rendered while the parse was running ): run the
     * missed update.
     */
    if (render(track) !== initialRender) update();
};
