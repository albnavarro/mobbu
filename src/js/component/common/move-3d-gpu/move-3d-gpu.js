import { MobCore } from '@mobCore';
import { htmlObject } from '@mobJs';
import { MobMotionCore, MobTween } from '@mobMotion';
import { getMove3DDimension } from '@commonComponent/move-3d/utils';
import { cssPerspective } from './gpu/mat4';
import { createRenderer } from './gpu/renderer';
import { parseSvgLayers } from './gpu/svg-to-shapes';
import {
    DEFAULT_GROUND_COLOR,
    DEFAULT_SKY_COLOR,
    resolveColor,
    resolveNormalize,
    resolveShadow,
} from './gpu/materials';
import { computeDeforms, createEmptyDeformSetup } from './gpu/deform/index';
import { DEFORM_FLOATS } from './gpu/deform/point';
import {
    buildSceneMesh,
    computeModels,
    computeShadowProjection,
    flattenShape,
    getNodeTarget,
    sortTransparentNodes,
} from './utils';

const NOOP = () => {};
const MAX_PIXEL_RATIO = 2;

/**
 * Max device pixels of the canvas (4K): the 4x multisampled color + depth textures take ~32 bytes per pixel, above this
 * size the pixel ratio is lowered.
 */
const MAX_PIXEL_COUNT = 3840 * 2160;

/**
 * Times the renderer is created again after a lost gpu device, then the component shows the unsupported message.
 */
const MAX_RENDERER_RESTORES = 3;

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

    /**
     * Scale the uploaded mesh was built with, 0 = no mesh for the current scene. A beveled scene has depth and normals
     * of the bevel in px: its mesh is built again when the scale changes (the bevel outline is cached, see `gpu/bevel-mesh.js`).
     * A beveled or prepared scene depends on the drawing scale too (`maxWidth`).
     */
    let meshScale = 0;
    let meshDrawingScale = 0;
    let hasBevel = false;
    let hasPrepare = false;

    /**
     * A tapered scene depends on the scale too: its normals are in px (`gpu/deform/taper.js`).
     */
    let hasTaper = false;

    /**
     * Relative scale change that rebuilds a beveled (or tapered) mesh.
     */
    const BEVEL_REBUILD_THRESHOLD = 0.005;
    let isRenderScheduled = false;
    let isDestroyed = false;
    let rendererRestores = 0;
    let hasInitialPose = false;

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
    @type {import('./utils').ShadowCaster[]}
    */
    let shadowCasters = [];

    /**
    @type {import('./gpu/materials').ResolvedShadow}
    */
    let shadow = resolveShadow({});

    /**
     * Reused every frame, `shadowParams.lightViewProjection` points to it.
     */
    const lightViewProjection = new Float32Array(16);

    /**
    @type {import('./gpu/renderer').Move3DGpuShadowParams}
    */
    const shadowParams = {
        lightViewProjection,
        mapSize: shadow.mapSize,
        strength: 0,
        radius: 0,
        bias: 0,
        normalOffset: 0,
        taps: 16,
    };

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
     * Bend: static data from the build, per node parameters written every frame.
     *
     * @type {import('./gpu/deform/index').DeformSetup}
     */
    let deformSetup = createEmptyDeformSetup();

    /**
    @type {Float32Array}
    */
    let deforms = new Float32Array(DEFORM_FLOATS);

    /**
    @type {import('./gpu/renderer').Move3DGpuRenderer | null}
    */
    let renderer = null;

    /**
    @type {import('./gpu/svg-to-shapes').ParsedSvg | null}
    */
    let parsedSvg = null;

    /**
     * Svg markup and normalization `parsedSvg` comes from: parsing runs again only when one changes. Layers are
     * triangulated lazily by `parsedSvg.getLayer`, once per `detail`.
     *
     * @type {string | null}
     */
    let parsedSvgSource = null;

    /**
    @type {false | 'auto' | true}
    */
    let parsedSvgNormalize = false;

    /**
     * Reused every frame.
     */
    const viewProjection = new Float32Array(16);

    let spring = MobTween.createSpring({ data: { delta: 0, ax: 0, ay: 0 } });

    /**
     * Light projection fitted on the casters of this frame, null when shadows are off or nothing casts.
     *
     * @returns {import('./gpu/renderer').Move3DGpuShadowParams | null}
     */
    const getShadowParams = () => {
        if (!shadow.enabled || shadow.strength <= 0) return null;

        const projection = computeShadowProjection({
            casters: shadowCasters,
            models,
            deforms: deformSetup.hasDeform ? deforms : undefined,
            scale: svgScale,
            lightDirection: proxi.lightDirection,
            mapSize: shadow.mapSize,
            fitDepth: shadow.fitDepth,
            out: lightViewProjection,
        });

        if (!projection) return null;

        const { size, depthRange } = projection;
        const texel = size / shadow.mapSize;

        shadowParams.mapSize = shadow.mapSize;
        shadowParams.strength = shadow.strength;
        // At least a texel: the disk always blends neighbour texels (no stair steps).
        shadowParams.radius = Math.max(shadow.softness, texel) / size;
        shadowParams.bias = shadow.bias / depthRange;
        shadowParams.normalOffset = texel * 1.5;
        // Sharp edges (radius within a texel or so): 4 samples are enough, see `getShadowVisibility`.
        shadowParams.taps = shadow.softness <= texel * 1.5 ? 4 : 16;

        return shadowParams;
    };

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

        computeDeforms({
            nodes,
            setup: deformSetup,
            scale: svgScale,
            out: deforms,
        });

        renderer.render({
            viewProjection: cssPerspective({
                width,
                height,
                perspective: proxi.perspective,
                out: viewProjection,
            }),
            models,
            deforms,
            scale: svgScale,
            ambient: proxi.ambient,
            lightDirection: proxi.lightDirection,
            environmentIntensity: proxi.environmentIntensity,
            perspective: proxi.perspective,
            transparentDraws: sortTransparentNodes({
                transparentNodes,
                models,
                scale: svgScale,
                deforms: deformSetup.hasDeform ? deforms : undefined,
            }),
            skyColor,
            groundColor,
            shadow: getShadowParams(),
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

        /**
         * Draw inside the rAF, not in the next tick: with `deferredNextTick: true` the next tick runs in a setTimeout
         * after the frame, the canvas would be presented one frame later than the DOM.
         *
         * Called by a tween subscriber (the common case) the callback is appended to the list of the running frame, after
         * every subscriber of that frame: one draw per frame with the final values. Called between frames (resize,
         * watchers) it can run before the subscribers of the next frame: a second draw follows in the same frame.
         */
        MobCore.useFrame(() => draw());
    };

    /**
     * @param {HTMLElement} element
     */
    const updateSize = (element) => {
        ({ height, width, offSetTop, offSetLeft } = getMove3DDimension({
            element,
        }));

        if (!parsedSvg) return;

        /**
         * Largest width that keeps the drawing (viewBox aspect ratio) within `fitRatio` of the component on both axes,
         * and never above `maxWidth`.
         */
        const { viewBox } = parsedSvg;
        const maxWidth = Math.max(0, proxi.maxWidth);
        const fitWidth = Math.min(
            width * proxi.fitRatio,
            (height * proxi.fitRatio * viewBox.width) / viewBox.height,
            maxWidth
        );

        const svgWidth = proxi.getSvgWidth({
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            availableWidth: width,
            availableHeight: height,
            intrinsicWidth: parsedSvg.width,
            intrinsicHeight: parsedSvg.height,
            fitWidth,
        });

        // `maxWidth` is a hard cap, a custom `getSvgWidth` included.
        svgScale = Math.min(svgWidth, maxWidth) / viewBox.width;

        if (renderer && nodes.length > 0 && svgScale > 0 && isMeshStale())
            uploadMesh();

        const pixelCount = Math.max(1, width * height);
        const pixelRatio = Math.min(
            window.devicePixelRatio || 1,
            MAX_PIXEL_RATIO,
            Math.sqrt(MAX_PIXEL_COUNT / pixelCount)
        );

        renderer?.resize(width, height, pixelRatio);

        requestRender();
    };

    /**
     * @returns {boolean}
     */
    const isMeshStale = () =>
        meshScale === 0 ||
        ((hasBevel || hasTaper) &&
            Math.abs(svgScale - meshScale) >
                meshScale * BEVEL_REBUILD_THRESHOLD) ||
        ((hasBevel || hasPrepare) && getDrawingScale() !== meshDrawingScale);

    /**
     * Svg units -> css px with the drawing at `maxWidth`: the bevel radius and the preparation of the outline are given
     * at this scale, proportional to the drawing.
     *
     * @returns {number}
     */
    const getDrawingScale = () =>
        parsedSvg ? Math.max(0, proxi.maxWidth) / parsedSvg.viewBox.width : 0;

    /**
     * Geometry only (vertices, lines, materials, pivots): node tweens are untouched.
     */
    const uploadMesh = () => {
        if (!parsedSvg) return;

        const drawingScale = getDrawingScale();
        const {
            transparentNodes: transparent,
            shadowCasters: casters,
            deformSetup: setup,
            ...mesh
        } = buildSceneMesh({
            nodes,
            parsedSvg,
            svgScale,
            drawingScale,
            maxDelta: Math.hypot(proxi.xLimit, proxi.yLimit),
            factor: proxi.factor,
        });
        transparentNodes = transparent;
        shadowCasters = casters;
        deformSetup = setup;
        meshScale = svgScale;
        meshDrawingScale = drawingScale;

        renderer?.setMesh({ ...mesh, nodeCount: nodes.length });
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
        const previousNodes = nodes;
        destroyNodes();

        const svg = proxi.svg;
        const normalize = resolveNormalize(proxi.prepare?.normalize);
        if (
            !parsedSvg ||
            parsedSvgSource !== svg ||
            parsedSvgNormalize !== normalize
        ) {
            parsedSvg = parseSvgLayers({ svg, normalize });
            parsedSvgSource = svg;
            parsedSvgNormalize = normalize;
        }

        nodes = flattenShape({
            shape: proxi.shape,
            extrude: proxi.extrude,
            material: proxi.material,
            wireframe: proxi.wireframe,
            bevel: proxi.bevel,
            prepare: proxi.prepare,
            taper: proxi.taper,
            detail: proxi.detail,
            theme: proxi.theme,
        });
        models = new Float32Array(Math.max(1, nodes.length) * 16);
        deforms = new Float32Array(Math.max(1, nodes.length) * DEFORM_FLOATS);

        // Owners and frames of the previous tree: the mesh of the new one sets them again (`uploadMesh`).
        deformSetup = createEmptyDeformSetup();

        /**
         * Same tree (e.g. a variant that changes only materials / wireframe): nodes keep their current pose instead of
         * restarting from rest.
         */
        const hasSameTree =
            previousNodes.length === nodes.length &&
            nodes.every(
                ({ index, parent }) => previousNodes[index].parent === parent
            );

        if (hasSameTree) {
            for (const node of nodes) {
                if (node.props.animate)
                    node.values = { ...previousNodes[node.index].values };
            }
        }

        /**
         * A beveled (or tapered) scene waits for `updateSize` (always called right after): the scale may change with a
         * new svg, the mesh would be built twice.
         */
        hasBevel = nodes.some(
            ({ props }) => props.bevel.segments > 0 && props.bevel.radius > 0
        );
        hasPrepare = nodes.some(
            ({ props }) => props.prepare.close > 0 || props.prepare.open > 0
        );
        hasTaper = nodes.some(
            ({ props }) => props.layer && props.taper.isActive
        );
        meshScale = 0;
        if (!hasBevel && !hasTaper) uploadMesh();

        nodeLerps = nodes.map((node) => {
            const lerp = MobTween.createLerp({
                data: { ...node.values },
            });

            /**
             * @param {import('./utils').NodeValues} values
             */
            const update = ({ depth, rotateX, rotateY, bend }) => {
                node.values = { depth, rotateX, rotateY, bend };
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
         * One watcher per prop: mobJs `watch` tracks only the first prop read by the getter. The rebuild runs on the next
         * loop, once: a variant switch can change `shape`, `theme` and the other props together (`useNextLoop` keeps one entry per
         * function), and a deformed scene takes seconds to build.
         */
        const applyRebuild = () => {
            if (!renderer || isDestroyed) return;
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
         * scene has some.
         */
        const rebuildDeformedScene = () => {
            if (deformSetup.hasDeform) rebuildScene();
        };

        watch(() => proxi.factor, rebuildDeformedScene);
        watch(() => proxi.xLimit, rebuildDeformedScene);
        watch(() => proxi.yLimit, rebuildDeformedScene);
        watch(
            () => proxi.fitRatio,
            () => updateSize(element)
        );
        watch(
            () => proxi.maxWidth,
            () => updateSize(element)
        );
        watch(() => proxi.environmentIntensity, requestRender);
        watch(() => proxi.perspective, requestRender);
        watch(() => proxi.ambient, requestRender);
        watch(() => proxi.lightDirection, requestRender);

        const updateShadow = () => {
            shadow = resolveShadow(proxi.shadow);
            requestRender();
        };

        updateShadow();
        watch(() => proxi.shadow, updateShadow);

        /**
         * Environment colors: resolved here (css strings go through canvas parsing), not every frame.
         */
        const updateEnvironment = () => {
            const colorContext = { theme: proxi.theme };
            skyColor = resolveColor(
                proxi.skyColor,
                DEFAULT_SKY_COLOR,
                colorContext
            );
            groundColor = resolveColor(
                proxi.groundColor,
                DEFAULT_GROUND_COLOR,
                colorContext
            );
            requestRender();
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
            isVisible = entries.at(-1)?.isIntersecting ?? true;
            if (!isVisible || !hasSkippedRender) return;

            hasSkippedRender = false;
            requestRender();
        });

        visibilityObserver.observe(element);

        /**
         * Async WebGPU init, also used to create the renderer again when the gpu device is lost.
         */
        const initRenderer = () => {
            void createRenderer({ canvas, onDeviceLost })
                .then((gpuRenderer) => {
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

                    if (!hasInitialPose) {
                        hasInitialPose = true;
                        pageCoord = {
                            x: window.innerWidth / 2,
                            y: window.innerHeight / 2,
                        };
                    }

                    onMove();
                })
                .catch((/** @type {unknown} */ error) => {
                    console.warn('Move3DGPU: init failed', error);
                    renderer?.destroy();
                    renderer = null;
                    if (!isDestroyed) proxi.isUnsupported = true;
                });
        };

        /**
         * The lost renderer has already released itself.
         */
        function onDeviceLost() {
            renderer = null;
            if (isDestroyed) return;

            if (rendererRestores >= MAX_RENDERER_RESTORES) {
                proxi.isUnsupported = true;
                return;
            }

            rendererRestores++;
            initRenderer();
        }

        initRenderer();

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
            parsedSvgSource = null;
            nodes = [];
            transparentNodes = [];
            shadowCasters = [];
            models = new Float32Array(0);
            deforms = new Float32Array(0);
            deformSetup = createEmptyDeformSetup();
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
