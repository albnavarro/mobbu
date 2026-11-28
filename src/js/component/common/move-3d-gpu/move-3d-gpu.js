import { MobCore } from '@mobCore';
import { htmlObject } from '@mobJs';
import { MobMotionCore, MobTween } from '@mobMotion';
import { getMove3DDimension } from '@commonComponent/move-3d/utils';
import { cssPerspective } from './gpu/mat4';
import { createRenderer } from './gpu/renderer';
import { parseSvgLayers } from './gpu/svg-to-shapes';
import { resolveEnvironmentColor } from './gpu/materials';
import {
    buildSceneMesh,
    computeModels,
    flattenShape,
    getNodeTarget,
    sortTransparentNodes,
} from './utils';

const NOOP = () => {};
const MAX_PIXEL_RATIO = 2;

/**
 * Default environment (rgb, can exceed 1): slightly cool sky, warm dark ground.
 *
 * @type {[number, number, number]}
 */
const DEFAULT_SKY_COLOR = [1.2, 1.2, 1.25];

/**
@type {[number, number, number]}
*/
const DEFAULT_GROUND_COLOR = [0.3, 0.28, 0.26];

/**
 * @import {MobComponent} from '@mobJsType'
 */

/**
@type {MobComponent<import('./type').Move3DGPUType>}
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

    /**
     * Scene state.
     */
    let sceneAx = 0;
    let sceneAy = 0;
    let svgScale = 1;
    let isRenderScheduled = false;
    let isDestroyed = false;

    /**
     * Off screen the component does not draw, a render requested meanwhile runs as soon as it is visible again.
     */
    let isVisible = true;
    let hasSkippedRender = false;

    /**
    @type {[number, number, number]}
    */
    let skyColor = DEFAULT_SKY_COLOR;

    /**
    @type {[number, number, number]}
    */
    let groundColor = DEFAULT_GROUND_COLOR;

    /**
    @type {import('./utils').Move3DGpuNode[]}
    */
    let nodes = [];

    /**
    @type {import('./utils').TransparentNodeRange[]}
    */
    let transparentNodes = [];

    /**
    @type {any[]}
    */
    let nodeLerps = [];

    /**
    @type {(() => void)[]}
    */
    let unsubscribeLerps = [];

    /**
    @type {Float32Array}
    */
    let models = new Float32Array(16);

    /**
    @type {import('./gpu/renderer').Move3DGpuRenderer | null}
    */
    let renderer = null;

    /**
    @type {import('./gpu/svg-to-shapes').ParsedSvg | null}
    */
    let parsedSvg = null;

    let spring = MobTween.createSpring({ data: { delta: 0, ax: 0, ay: 0 } });

    const draw = () => {
        isRenderScheduled = false;
        if (isDestroyed || !renderer || width === 0 || height === 0) return;

        computeModels({
            nodes,
            ax: sceneAx,
            ay: sceneAy,
            scale: svgScale,
            out: models,
        });

        renderer.render({
            viewProjection: cssPerspective({
                width,
                height,
                perspective: proxi.perspective,
            }),
            models,
            scale: svgScale,
            ambient: proxi.ambient,
            lightDirection: proxi.lightDirection,
            environmentIntensity: proxi.environmentIntensity,
            perspective: proxi.perspective,
            transparentDraws: sortTransparentNodes({
                transparentNodes,
                models,
                scale: svgScale,
            }),
            skyColor,
            groundColor,
        });
    };

    /**
     * Render once per frame, after every tween of the frame has been updated.
     */
    const requestRender = () => {
        if (isRenderScheduled || isDestroyed) return;

        if (!isVisible) {
            hasSkippedRender = true;
            return;
        }

        isRenderScheduled = true;

        MobCore.useFrame(() => {
            MobCore.useNextTick(() => draw());
        });
    };

    /**
     * @param {HTMLElement} element
     */
    const updateSize = (element) => {
        ({ height, width, offSetTop, offSetLeft } = getMove3DDimension({
            element,
        }));

        if (!parsedSvg) return;

        const svgWidth = proxi.getSvgWidth({
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            intrinsicWidth: parsedSvg.width,
            intrinsicHeight: parsedSvg.height,
        });

        svgScale = svgWidth / parsedSvg.viewBox.width;

        renderer?.resize(
            width,
            height,
            Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
        );

        requestRender();
    };

    const destroyNodes = () => {
        for (const unsubscribe of unsubscribeLerps) unsubscribe();
        for (const lerp of nodeLerps) lerp.destroy();
        unsubscribeLerps = [];
        nodeLerps = [];
    };

    /**
     * (Re)build geometry and per node tweens from svg + shape.
     */
    const buildScene = () => {
        destroyNodes();

        parsedSvg = parseSvgLayers({ svg: proxi.svg });
        nodes = flattenShape({
            shape: proxi.shape,
            extrude: proxi.extrude,
            material: proxi.material,
        });
        models = new Float32Array(Math.max(1, nodes.length) * 16);

        const mesh = buildSceneMesh({ nodes, parsedSvg });
        const { vertices, vertexCount, materials, opaqueVertexCount } = mesh;
        transparentNodes = mesh.transparentNodes;

        renderer?.setMesh({
            vertices,
            vertexCount,
            nodeCount: nodes.length,
            materials,
            opaqueVertexCount,
        });

        nodeLerps = nodes.map((node) => {
            const lerp = MobTween.createLerp({
                data: { depth: 0, rotateX: 0, rotateY: 0 },
            });

            /**
             * @param {{ depth: number; rotateX: number; rotateY: number }} values
             */
            const update = ({ depth, rotateX, rotateY }) => {
                node.values = { depth, rotateX, rotateY };
                requestRender();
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
        for (const node of nodes) {
            if (!node.props.animate) continue;

            const target = getNodeTarget({
                node,
                delta,
                factor: proxi.factor,
            });

            void nodeLerps[node.index]?.goTo(target).catch(() => {});
        }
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

        const unsubscribeSpring = spring.subscribe(({ delta, ax, ay }) => {
            sceneAx = ax;
            sceneAy = ay;
            requestRender();

            /**
             * Here proxi can be destroyed, spring action is in frame queque.
             */
            if ('onUpdate' in proxi)
                proxi.onUpdate({ delta, deltaX: ax, deltaY: ay });
        });

        const unsubscribeOnComplete = spring.onComplete(({ ax, ay }) => {
            sceneAx = ax;
            sceneAy = ay;
            requestRender();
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
         * Geometry props: rebuild the scene. Visual props: redraw.
         *
         * One watcher per prop: mobJs `watch` tracks only the first prop read by the getter.
         */
        const rebuildScene = () => {
            if (!renderer) return;
            buildScene();
            updateSize(element);
            onMove();
        };

        watch(() => proxi.svg, rebuildScene);
        watch(() => proxi.shape, rebuildScene);
        watch(() => proxi.extrude, rebuildScene);
        watch(() => proxi.material, rebuildScene);
        watch(() => proxi.environmentIntensity, requestRender);
        watch(() => proxi.perspective, requestRender);
        watch(() => proxi.ambient, requestRender);
        watch(() => proxi.lightDirection, requestRender);

        /**
         * Environment colors: resolved here (css strings go through canvas parsing), not every frame.
         */
        const updateEnvironment = () => {
            skyColor = resolveEnvironmentColor(
                proxi.skyColor,
                DEFAULT_SKY_COLOR
            );
            groundColor = resolveEnvironmentColor(
                proxi.groundColor,
                DEFAULT_GROUND_COLOR
            );
            requestRender();
        };

        updateEnvironment();
        watch(() => proxi.skyColor, updateEnvironment);
        watch(() => proxi.groundColor, updateEnvironment);

        /**
         * Pause drawing while the component is off screen.
         */
        const visibilityObserver = new IntersectionObserver(([entry]) => {
            isVisible = entry?.isIntersecting ?? true;
            if (!isVisible || !hasSkippedRender) return;

            hasSkippedRender = false;
            requestRender();
        });

        visibilityObserver.observe(element);

        /**
         * Async WebGPU init.
         */
        void createRenderer({ canvas }).then((gpuRenderer) => {
            if (isDestroyed) {
                gpuRenderer?.destroy();
                return;
            }

            if (!gpuRenderer) {
                proxi.isUnsupported = true;
                return;
            }

            renderer = gpuRenderer;
            buildScene();
            updateSize(element);

            pageCoord = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
            onMove();
        });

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
            renderer?.destroy();

            renderer = null;
            parsedSvg = null;
            nodes = [];
            transparentNodes = [];
            models = new Float32Array(0);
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
