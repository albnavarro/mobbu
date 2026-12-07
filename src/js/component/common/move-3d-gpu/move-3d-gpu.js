import { MobCore } from '@mobCore';
import { htmlObject } from '@mobJs';
import { MobMotionCore, MobTween } from '@mobMotion';
import { getMove3DDimension } from '@commonComponent/move-3d/utils';
import { createSvg3DScene } from '@utils/svg-3d-gpu';
import {
    getMaxBendAngle,
    getNodeTarget,
    getOrbitMatrix,
    resolveNodeMotion,
} from './utils';

const NOOP = () => {};

/**
 * @import {MobComponent} from '@mobJsType'
 */

/**
 * Move3DGPU: the orbit of Move3D (pointer, drag, scroll) on a scene of `@utils/svg-3d-gpu`. The library builds and draws
 * the scene, this component moves it: the scene matrix (`ax` / `ay`) and the values of every node (depth, rotation,
 * bend).
 *
 * @type {MobComponent<import('./type').Move3DGPUType>}
 */
export const Move3DGPUFunction = ({
    onMount,
    setRef,
    getRef,
    watch,
    computed,
    getSelfProxi,
    bindEffect,
}) => {
    const proxi = getSelfProxi();

    /**
     * Pointer / orbit state (same logic of Move3D).
     */
    let height = 0;
    let width = 0;
    let offSetLeft = 0;
    let offSetTop = 0;
    let lastX = 0;
    let dragX = 0;
    let lastY = 0;
    let dragY = 0;
    let isOnDrag = false;
    let isFirstDrag = false;
    let pageCoord = { x: 0, y: 0 };
    let lastScrolledTop = 0;
    let unsubscribeTouchStart = NOOP;
    let unsubscribeTouchEnd = NOOP;
    let unsubscribeTouchDown = NOOP;
    let unsubscribeTouchUp = NOOP;
    let unsubscribeTouchMove = NOOP;
    let unsubscribeScroll = NOOP;
    let isDestroyed = false;
    let hasInitialPose = false;

    /**
     * The first build is done: from here a change of the props rebuilds the scene, also while a lost gpu device is being
     * restored (the scene builds the mesh of the new nodes when the renderer is back).
     */
    let hasBuilt = false;

    /**
     * Svg -> WebGPU scene, created on mount (needs the canvas).
     *
     * @type {import('@utils/svg-3d-gpu/create-scene').Svg3DScene<import('./type').Move3DGPUNodeProps> | null}
     */
    let scene = null;

    /**
     * Orbit props of every node, by node index.
     *
     * @type {import('./utils').NodeMotion[]}
     */
    let motions = [];

    /**
    @type {any[]}
    */
    let nodeLerps = [];

    /**
    @type {(() => void)[]}
    */
    let unsubscribeLerps = [];

    let spring = MobTween.createSpring({ data: { delta: 0, ax: 0, ay: 0 } });

    /**
     * @param {HTMLElement} element
     */
    const updateSize = (element) => {
        ({ height, width, offSetTop, offSetLeft } = getMove3DDimension({
            element,
        }));

        scene?.resize({ width, height });
    };

    const destroyNodes = () => {
        for (const unsubscribe of unsubscribeLerps) unsubscribe();
        for (const lerp of nodeLerps) lerp.destroy();
        unsubscribeLerps = [];
        nodeLerps = [];
    };

    /**
     * (Re)build the scene from svg + shape, then the per node tweens.
     */
    const buildScene = () => {
        if (!scene) return;
        destroyNodes();

        const { nodes, previousNodes, isSameTree } = scene.build({
            svg: proxi.svg,
            shape: proxi.shape,
            extrude: proxi.extrude,
            material: proxi.material,
            wireframe: proxi.wireframe,
            bevel: proxi.bevel,
            prepare: proxi.prepare,
            taper: proxi.taper,
            detail: proxi.detail,
            theme: proxi.theme,
            getMaxBendAngle: (bend) =>
                getMaxBendAngle(
                    bend,
                    Math.hypot(proxi.xLimit, proxi.yLimit),
                    proxi.factor
                ),
        });

        motions = nodes.map(({ schema }) => resolveNodeMotion(schema));

        /**
         * Same tree (e.g. a variant that changes only materials / wireframe): nodes keep their current pose instead of
         * restarting from rest.
         */
        if (isSameTree) {
            for (const node of nodes) {
                if (motions[node.index].animate)
                    node.values = { ...previousNodes[node.index].values };
            }
        }

        nodeLerps = nodes.map((node) => {
            const lerp = MobTween.createLerp({
                data: { ...node.values },
            });

            /**
             * @param {import('@utils/svg-3d-gpu/scene/nodes').NodeValues} values
             */
            const update = ({ depth, rotateX, rotateY, bend }) => {
                node.values = { depth, rotateX, rotateY, bend };
                scene?.requestRender();
            };

            unsubscribeLerps.push(
                lerp.subscribe(update),
                lerp.onComplete(update)
            );

            return lerp;
        });
    };

    /**
     * @param {number} delta
     */
    const moveNodes = (delta) => {
        if (!scene) return;

        for (const node of scene.getNodes()) {
            const motion = motions[node.index];
            if (!motion.animate) continue;

            const target = getNodeTarget({
                node,
                motion,
                delta,
                factor: proxi.factor,
            });

            void nodeLerps[node.index]?.goTo(target).catch(() => {});
        }
    };

    /**
     * @param {number} ax
     * @param {number} ay
     */
    const setOrbit = (ax, ay) => {
        if (!scene) return;

        getOrbitMatrix({ ax, ay, out: scene.sceneMatrix });
        scene.requestRender();
    };

    const onMouseUp = () => {
        isOnDrag = false;
    };

    const onMove = () => {
        const { vw, vh } =
            proxi.centerToViewoport || proxi.drag
                ? { vw: window.innerWidth, vh: window.innerHeight }
                : { vw: width, vh: height };

        const x = pageCoord.x;
        const y = pageCoord.y;

        const { xgap, ygap } = (() => {
            if (!isOnDrag) return { xgap: 0, ygap: 0 };

            if (isFirstDrag) {
                isFirstDrag = false;
                return { xgap: 0, ygap: 0 };
            }

            return { xgap: x - lastX, ygap: y - lastY };
        })();

        if (isOnDrag) {
            dragX += xgap;
            dragY += ygap;
        }

        const { xInMotion, yInMotion } = isOnDrag
            ? { xInMotion: dragX, yInMotion: dragY }
            : { xInMotion: x, yInMotion: y };

        const { ax, ay } =
            proxi.centerToViewoport || proxi.drag
                ? {
                      ax: -(vw / 2 - xInMotion) / proxi.xDepth,
                      ay: (vh / 2 - yInMotion) / proxi.yDepth,
                  }
                : {
                      ax: -(vw / 2 - (xInMotion - offSetLeft)) / proxi.xDepth,
                      ay: (vh / 2 - (yInMotion - offSetTop)) / proxi.yDepth,
                  };

        lastX = x;
        lastY = y;

        if (Math.abs(ax) > proxi.xLimit) dragX -= xgap;
        if (Math.abs(ay) > proxi.yLimit) dragY -= ygap;

        const axClamped = MobMotionCore.clamp(ax, -proxi.xLimit, proxi.xLimit);
        const ayClamped = MobMotionCore.clamp(ay, -proxi.yLimit, proxi.yLimit);

        const delta = Math.hypot(Math.abs(ayClamped), Math.abs(axClamped));

        void spring
            .goTo({ delta, ax: axClamped, ay: ayClamped })
            .catch(() => {});

        moveNodes(delta);
    };

    /**
     * @param {number} scrollY
     */
    const onScroll = (scrollY) => {
        if (lastScrolledTop !== scrollY) {
            pageCoord.y -= lastScrolledTop;
            lastScrolledTop = scrollY;
            pageCoord.y += lastScrolledTop;
        }

        onMove();
    };

    /**
     * @param {{ page: { x: number; y: number } }} params
     * @returns {boolean}
     */
    const isDraggable = ({ page }) => {
        return (
            page.y > offSetTop &&
            page.y < offSetTop + height &&
            page.x > offSetLeft &&
            page.x < offSetLeft + width
        );
    };

    /**
     * @param {{ page: { x: number; y: number } }} params
     */
    const onMouseDown = ({ page }) => {
        if (!isDraggable({ page })) return;

        isOnDrag = true;
        isFirstDrag = true;
    };

    const addScrollListener = () => {
        unsubscribeScroll();

        unsubscribeScroll = proxi.useScroll
            ? MobCore.useScroll(({ scrollY }) => {
                  onScroll(scrollY);
              })
            : NOOP;
    };

    onMount(({ element }) => {
        const { canvas } = getRef();
        proxi.afterInit(element);

        /**
         * Draw inside the rAF, not in the next tick: with `deferredNextTick: true` the next tick runs in a setTimeout
         * after the frame, the canvas would be presented one frame later than the DOM.
         *
         * Called by a tween subscriber (the common case) the callback is appended to the list of the running frame,
         * after every subscriber of that frame: one draw per frame with the final values. Called between frames
         * (resize, watchers) it can run before the subscribers of the next frame: a second draw follows in the same
         * frame.
         */
        scene = createSvg3DScene({
            canvas,
            requestFrame: (callback) => MobCore.useFrame(() => callback()),
            onUnsupported: () => {
                if (!isDestroyed) proxi.isUnsupported = true;
            },
        });

        const unsubscribeSpring = spring.subscribe(({ delta, ax, ay }) => {
            setOrbit(ax, ay);

            /**
             * Here proxi can be destroyed, spring action is in frame queque.
             */
            if ('onUpdate' in proxi)
                proxi.onUpdate({ delta, deltaX: ax, deltaY: ay });
        });

        const unsubscribeOnComplete = spring.onComplete(({ ax, ay }) => {
            setOrbit(ax, ay);
        });

        const unsubscribeMouseMove = MobCore.useMouseMove(({ page }) => {
            pageCoord = { x: page.x, y: page.y };
            onMove();
        });

        const unsubscribeResize = MobCore.useResize(() => {
            updateSize(element);
        });

        watch(
            () => proxi.drag,
            (value) => {
                unsubscribeTouchMove();
                unsubscribeTouchUp();
                unsubscribeTouchDown();
                unsubscribeTouchEnd();
                unsubscribeTouchStart();

                if (!value) return;

                dragX = window.innerWidth / 2;
                dragY = window.innerHeight / 2;

                unsubscribeTouchStart = MobCore.useTouchStart(({ page }) => {
                    onMouseDown({ page });
                });

                unsubscribeTouchEnd = MobCore.useTouchEnd(() => {
                    onMouseUp();
                });

                unsubscribeTouchDown = MobCore.useMouseDown(({ page }) => {
                    onMouseDown({ page });
                });

                unsubscribeTouchUp = MobCore.useMouseUp(() => {
                    onMouseUp();
                });

                unsubscribeTouchMove = MobCore.useTouchMove(({ page }) => {
                    pageCoord = { x: page.x, y: page.y };
                    onMove();
                });
            },
            { immediate: true }
        );

        watch(
            () => proxi.useScroll,
            (value, prevValue) => {
                if (value) {
                    addScrollListener();
                    return;
                }

                if (value !== prevValue) unsubscribeScroll();
            }
        );

        computed(
            () => proxi.useScroll,
            () => {
                return !proxi.drag && !proxi.centerToViewoport;
            }
        );

        /**
         * Size of the drawing: before the first build too, the scene keeps them for its layout.
         */
        scene.setOptions({
            maxWidth: proxi.maxWidth,
            fitRatio: proxi.fitRatio,
            getSvgWidth: (size) => proxi.getSvgWidth(size),
        });

        /**
         * Geometry props: rebuild the scene. Visual props: redraw.
         *
         * One watcher per prop: mobJs `watch` tracks only the first prop read by the getter. The rebuild runs on the next
         * loop, once: a variant switch can change `shape`, `theme` and the other props together (`useNextLoop` keeps one entry per
         * function), and a deformed scene takes seconds to build.
         */
        const applyRebuild = () => {
            if (isDestroyed || !hasBuilt) return;
            buildScene();
            updateSize(element);
            onMove();
        };

        const rebuildScene = () => {
            MobCore.useNextLoop(applyRebuild);
        };

        watch(() => proxi.svg, rebuildScene);
        watch(() => proxi.shape, rebuildScene);
        watch(() => proxi.extrude, rebuildScene);
        watch(() => proxi.material, rebuildScene);
        watch(() => proxi.wireframe, rebuildScene);
        watch(() => proxi.bevel, rebuildScene);
        watch(() => proxi.prepare, rebuildScene);
        watch(() => proxi.taper, rebuildScene);
        watch(() => proxi.detail, rebuildScene);
        watch(() => proxi.theme, rebuildScene);

        /**
         * The slicing of the deformations is sized on the largest orbit distance (`range`): rebuilt only when the
         * scene has some bend.
         */
        const rebuildDeformedScene = () => {
            const hasBend = scene
                ?.getNodes()
                .some(({ props }) => props.bend.isActive);
            if (hasBend) rebuildScene();
        };

        watch(() => proxi.factor, rebuildDeformedScene);
        watch(() => proxi.xLimit, rebuildDeformedScene);
        watch(() => proxi.yLimit, rebuildDeformedScene);
        watch(
            () => proxi.fitRatio,
            (fitRatio) => scene?.setOptions({ fitRatio })
        );
        watch(
            () => proxi.maxWidth,
            (maxWidth) => scene?.setOptions({ maxWidth })
        );

        /**
         * Light, view and shadows: redraw only.
         */
        const updateLight = () => {
            scene?.setOptions({
                perspective: proxi.perspective,
                ambient: proxi.ambient,
                lightDirection: proxi.lightDirection,
                environmentIntensity: proxi.environmentIntensity,
            });
        };

        updateLight();
        watch(() => proxi.environmentIntensity, updateLight);
        watch(() => proxi.perspective, updateLight);
        watch(() => proxi.ambient, updateLight);
        watch(() => proxi.lightDirection, updateLight);

        const updateShadow = () => {
            scene?.setOptions({ shadow: proxi.shadow });
        };

        updateShadow();
        watch(() => proxi.shadow, updateShadow);

        /**
         * Environment colors, resolved by the scene with the theme (css strings go through canvas parsing).
         */
        const updateEnvironment = () => {
            scene?.setOptions({
                skyColor: proxi.skyColor,
                groundColor: proxi.groundColor,
                theme: proxi.theme,
            });
        };

        updateEnvironment();
        watch(() => proxi.skyColor, updateEnvironment);
        watch(() => proxi.groundColor, updateEnvironment);
        watch(() => proxi.theme, updateEnvironment);

        /**
         * Pause drawing while the component is off screen.
         */
        const visibilityObserver = new IntersectionObserver((entries) => {
            // Entries are in chronological order: the last one is the current state.
            scene?.setVisible(entries.at(-1)?.isIntersecting ?? true);
        });

        visibilityObserver.observe(element);

        /**
         * Async WebGPU init, then the first build. A lost gpu device is handled by the scene (new renderer, same
         * nodes). A failure of the first build shows the unsupported message too.
         */
        const initScene = async () => {
            if (!scene) return;

            try {
                const isReady = await scene.init();
                if (isDestroyed || !isReady) return;

                buildScene();
                hasBuilt = true;
                updateSize(element);

                if (!hasInitialPose) {
                    hasInitialPose = true;
                    pageCoord = {
                        x: window.innerWidth / 2,
                        y: window.innerHeight / 2,
                    };
                }

                onMove();
            } catch (error) {
                console.warn('Move3DGPU: init failed', error);
                hasBuilt = false;
                scene?.destroy();
                if (!isDestroyed) proxi.isUnsupported = true;
            }
        };

        void initScene();

        MobCore.useNextLoop(() => {
            updateSize(element);
        });

        return () => {
            isDestroyed = true;
            visibilityObserver.disconnect();
            unsubscribeSpring();
            unsubscribeOnComplete();
            unsubscribeResize();
            unsubscribeMouseMove();
            unsubscribeScroll();
            unsubscribeTouchStart();
            unsubscribeTouchEnd();
            unsubscribeTouchDown();
            unsubscribeTouchUp();
            unsubscribeTouchMove();
            destroyNodes();
            spring.destroy();
            scene?.destroy();

            scene = null;
            motions = [];
            // @ts-ignore
            spring = null;
            // @ts-ignore
            pageCoord = null;
        };
    });

    return htmlObject({
        className: 'c-move-3d-gpu',
        modules: bindEffect({
            toggleClass: {
                'use-drag': () => proxi.drag,
                'is-unsupported': () => proxi.isUnsupported,
            },
        }),
        content: [
            {
                tag: 'canvas',
                className: 'canvas',
                modules: setRef('canvas'),
            },
            {
                tag: 'p',
                className: 'unsupported',
                content: proxi.unsupportedMessage,
            },
        ],
    });
};
