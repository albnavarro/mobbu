import { cssPerspective } from './gpu/mat4';
import { createRenderer } from './gpu/renderer';
import { parseSvgLayers } from './gpu/svg-to-shapes';
import {
    DEFAULT_AMBIENT,
    DEFAULT_ENVIRONMENT_INTENSITY,
    DEFAULT_GROUND_COLOR,
    DEFAULT_LIGHT_DIRECTION,
    DEFAULT_SKY_COLOR,
    resolveColor,
    resolveNormalize,
    resolveShadow,
} from './gpu/materials';
import { computeDeforms, createEmptyDeformSetup } from './gpu/deform/index';
import { DEFORM_FLOATS } from './gpu/deform/point';
import { flattenShape } from './scene/nodes';
import { buildSceneMesh } from './scene/mesh';
import { computeModels, sortTransparentNodes } from './scene/frame';
import { computeShadowProjection } from './scene/shadow';

/**
 * Svg -> WebGPU scene (`docs/README.md`): renderer, geometry, size, light, shadows and the draw of a frame. How the scene
 * moves is up to the caller: it writes `sceneMatrix` (the whole scene) and the `values` of the nodes (depth, rotation,
 * bend of each node), then asks for a frame with `requestRender`.
 */

const NOOP = () => {};
const MAX_PIXEL_RATIO = 2;

/**
 * Max device pixels of the canvas (4K): the 4x multisampled color + depth textures take ~32 bytes per pixel, above this
 * size the pixel ratio is lowered.
 */
const MAX_PIXEL_COUNT = 3840 * 2160;

/**
 * Times the renderer is created again after a lost gpu device, then `onUnsupported` is called.
 */
const MAX_RENDERER_RESTORES = 3;

/**
 * Relative scale change that rebuilds a beveled (or tapered) mesh.
 */
const BEVEL_REBUILD_THRESHOLD = 0.005;

/**
 * @template {import('./type').Svg3DNodeProps} [P=import('./type').Svg3DNodeProps]
 * @typedef {object} Svg3DGeometry
 * @property {string} svg - Svg markup (`docs/README.md` §1 for the layers).
 * @property {import('./type').Svg3DChildren<P>[]} shape - Schema tree.
 * @property {number} extrude - Default thickness of the layers, px.
 * @property {import('./type').Svg3DMaterial} material - Default material.
 * @property {import('./type').Svg3DWireframe} wireframe - Default wireframe.
 * @property {import('./type').Svg3DBevel} [bevel] - Default bevel.
 * @property {import('./type').Svg3DPrepare} [prepare] - `normalize` of the svg and default preparation of the layers.
 * @property {import('./type').Svg3DTaper} [taper] - Default taper.
 * @property {number} [detail] - Default curve resolution (segments along the viewBox width).
 * @property {import('./type').Svg3DTheme} [theme] - Theme passed to the color functions of the schema.
 * @property {(bend: import('./gpu/deform/index').ResolvedBend) => number} [getMaxBendAngle] - Largest absolute angle a
 *   bend can reach while the scene moves (`buildSceneMesh`). Default: the bend does not move.
 */

/**
 * @typedef {object} Svg3DSvgSize
 * @property {number} viewportWidth
 * @property {number} viewportHeight
 * @property {number} availableWidth - Canvas css px.
 * @property {number} availableHeight - Canvas css px.
 * @property {number} intrinsicWidth - Svg `width`.
 * @property {number} intrinsicHeight - Svg `height`.
 * @property {number} fitWidth - Largest width that keeps the drawing within `fitRatio` of the canvas on both axes,
 *   capped by `maxWidth`.
 */

/**
 * Every option has a default: `setOptions` takes any subset.
 *
 * @typedef {object} Svg3DOptions
 * @property {number} maxWidth - Css px, width of the drawing at most; the bevel radius and the preparation of the outline
 *   are given at this width. Default 1980.
 * @property {number} fitRatio - 0..1, the drawing fits this fraction of the canvas. Default 0.8.
 * @property {(size: Svg3DSvgSize) => number} getSvgWidth - Width of the drawing, capped by `maxWidth`. Default
 *   `fitWidth`.
 * @property {number} perspective - Css px, as css `perspective`. Default 1000.
 * @property {number} ambient - 0..1. Default `DEFAULT_AMBIENT`.
 * @property {[number, number, number]} lightDirection - Toward the light, css space, z > 0.
 * @property {number} environmentIntensity - >= 0.
 * @property {import('./type').Svg3DColor} skyColor
 * @property {import('./type').Svg3DColor} groundColor
 * @property {import('./type').Svg3DTheme} theme - Theme of the environment colors.
 * @property {import('./type').Svg3DShadow} shadow - Default off.
 */

/**
 * @template {import('./type').Svg3DNodeProps} [P=import('./type').Svg3DNodeProps]
 * @typedef {object} Svg3DBuildResult
 * @property {import('./scene/nodes').SceneNode<P>[]} nodes - The new nodes, at rest.
 * @property {import('./scene/nodes').SceneNode<P>[]} previousNodes - The nodes before the build.
 * @property {boolean} isSameTree - Same count and same parents: the caller can copy the pose of the previous nodes (e.g.
 *   a variant that changes only materials) instead of restarting from rest.
 */

/**
 * @template {import('./type').Svg3DNodeProps} [P=import('./type').Svg3DNodeProps]
 * @typedef {object} Svg3DScene
 * @property {() => Promise<boolean>} init - Create the renderer, false when WebGPU is not usable (`onUnsupported` is
 *   called too).
 * @property {() => boolean} isReady - The renderer exists.
 * @property {(geometry: Svg3DGeometry<P>) => Svg3DBuildResult<P>} build - Parse (cached by svg and `normalize`), flatten the
 *   schema and build the mesh. Before the first `resize` a beveled or tapered scene builds its mesh there (it depends on
 *   the scale). Without a renderer (before `init`, lost device being restored) the nodes are built, the mesh when the
 *   renderer is there.
 * @property {(options: Partial<Svg3DOptions>) => void} setOptions
 * @property {(size: { width: number; height: number }) => void} resize - Canvas css px. Fits the drawing, rebuilds the
 *   mesh when its scale changed, sizes the canvas.
 * @property {() => import('./scene/nodes').SceneNode<P>[]} getNodes
 * @property {Float32Array} sceneMatrix - Whole scene, written by the caller (identity by default, `./gpu/mat4.js`).
 * @property {() => number} getScale - Svg units -> css px of the drawing (0 before the first `resize`).
 * @property {() => void} requestRender - One draw per frame, with the values of that frame.
 * @property {(isVisible: boolean) => void} setVisible - Off screen nothing is drawn; a render requested meanwhile runs
 *   when it is visible again.
 * @property {() => void} destroy
 */

/**
 * @template {import('./type').Svg3DNodeProps} [P=import('./type').Svg3DNodeProps]
 * @param {object} params
 * @param {HTMLCanvasElement} params.canvas
 * @param {(callback: () => void) => void} [params.requestFrame] - Runs the draw in the next frame. Default
 *   `requestAnimationFrame`. With mobMotion tweens pass `MobCore.useFrame`: the draw runs in the same frame of the
 *   tweens, after their subscribers, with their final values.
 * @param {() => void} [params.onUnsupported] - WebGPU is not usable, the init failed, or the gpu device was lost too
 *   many times.
 * @returns {Svg3DScene<P>}
 */
export const createSvg3DScene = ({
    canvas,
    requestFrame = (callback) => requestAnimationFrame(() => callback()),
    onUnsupported = NOOP,
}) => {
    /**
     * Canvas css px.
     */
    let width = 0;
    let height = 0;
    let svgScale = 1;
    let pixelRatio = 1;

    /**
     * Scale the uploaded mesh was built with, 0 = no mesh for the current scene. A beveled scene has depth and normals
     * of the bevel in px: its mesh is built again when the scale changes (the bevel outline is cached, see
     * `gpu/bevel-mesh.js`). A beveled or prepared scene depends on the drawing scale too (`maxWidth`).
     */
    let meshScale = 0;
    let meshDrawingScale = 0;
    let hasBevel = false;
    let hasPrepare = false;

    /**
     * A tapered scene depends on the scale too: its normals are in px (`gpu/deform/taper.js`).
     */
    let hasTaper = false;

    let isRenderScheduled = false;
    let isDestroyed = false;
    let rendererRestores = 0;

    /**
     * Off screen nothing is drawn, a render requested meanwhile runs as soon as it is visible again.
     */
    let isVisible = true;
    let hasSkippedRender = false;

    /**
     * @type {Svg3DOptions}
     */
    const options = {
        maxWidth: 1980,
        fitRatio: 0.8,
        getSvgWidth: ({ fitWidth }) => fitWidth,
        perspective: 1000,
        ambient: DEFAULT_AMBIENT,
        lightDirection: DEFAULT_LIGHT_DIRECTION,
        environmentIntensity: DEFAULT_ENVIRONMENT_INTENSITY,
        skyColor: DEFAULT_SKY_COLOR,
        groundColor: DEFAULT_GROUND_COLOR,
        theme: 'light',
        shadow: { enabled: false },
    };

    /**
     * @type {((bend: import('./gpu/deform/index').ResolvedBend) => number) | undefined}
     */
    let getMaxBendAngle;

    /**
    @type {[number, number, number]}
    */
    let skyColor = DEFAULT_SKY_COLOR;

    /**
    @type {[number, number, number]}
    */
    let groundColor = DEFAULT_GROUND_COLOR;

    /**
    @type {import('./scene/nodes').SceneNode<P>[]}
    */
    let nodes = [];

    /**
    @type {import('./scene/mesh').TransparentNodeRange[]}
    */
    let transparentNodes = [];

    /**
    @type {import('./scene/mesh').ShadowCaster[]}
    */
    let shadowCasters = [];

    /**
    @type {import('./gpu/materials').ResolvedShadow}
    */
    let shadow = resolveShadow(options.shadow);

    /**
     * Reused every frame, `shadowParams.lightViewProjection` points to it.
     */
    const lightViewProjection = new Float32Array(16);

    /**
    @type {import('./gpu/renderer').Svg3DShadowParams}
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
    @type {import('./gpu/renderer').Svg3DRenderer | null}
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

    /**
     * Whole scene, written by the caller: identity until then.
     */
    const sceneMatrix = new Float32Array([
        1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
    ]);

    /**
     * Light projection fitted on the casters of this frame, null when shadows are off or nothing casts.
     *
     * @returns {import('./gpu/renderer').Svg3DShadowParams | null}
     */
    const getShadowParams = () => {
        if (!shadow.enabled || shadow.strength <= 0) return null;

        const projection = computeShadowProjection({
            casters: shadowCasters,
            models,
            deforms: deformSetup.hasDeform ? deforms : undefined,
            scale: svgScale,
            lightDirection: options.lightDirection,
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
            sceneMatrix,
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
                perspective: options.perspective,
                out: viewProjection,
            }),
            models,
            deforms,
            scale: svgScale,
            ambient: options.ambient,
            lightDirection: options.lightDirection,
            environmentIntensity: options.environmentIntensity,
            perspective: options.perspective,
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
     * Render once per frame (`requestFrame`).
     */
    const requestRender = () => {
        if (isRenderScheduled || isDestroyed) return;

        if (!isVisible) {
            hasSkippedRender = true;
            return;
        }

        isRenderScheduled = true;
        requestFrame(draw);
    };

    /**
     * Svg units -> css px with the drawing at `maxWidth`: the bevel radius and the preparation of the outline are given
     * at this scale, proportional to the drawing.
     *
     * @returns {number}
     */
    const getDrawingScale = () =>
        parsedSvg ? Math.max(0, options.maxWidth) / parsedSvg.viewBox.width : 0;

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
     * Geometry only (vertices, lines, materials, pivots): the node values are untouched. Without a renderer (lost device
     * being restored) `meshScale` stays 0: the restore builds it.
     */
    const uploadMesh = () => {
        if (!parsedSvg || !renderer) return;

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
            getMaxBendAngle,
        });
        transparentNodes = transparent;
        shadowCasters = casters;
        deformSetup = setup;
        meshScale = svgScale;
        meshDrawingScale = drawingScale;

        renderer?.setMesh({ ...mesh, nodeCount: nodes.length });
        requestRender();
    };

    /**
     * Fit the drawing in the canvas and size the canvas.
     */
    const layout = () => {
        if (!parsedSvg) return;

        /**
         * Largest width that keeps the drawing (viewBox aspect ratio) within `fitRatio` of the canvas on both axes,
         * and never above `maxWidth`.
         */
        const { viewBox } = parsedSvg;
        const maxWidth = Math.max(0, options.maxWidth);
        const fitWidth = Math.min(
            width * options.fitRatio,
            (height * options.fitRatio * viewBox.width) / viewBox.height,
            maxWidth
        );

        const svgWidth = options.getSvgWidth({
            viewportWidth: globalThis.innerWidth ?? width,
            viewportHeight: globalThis.innerHeight ?? height,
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
        pixelRatio = Math.min(
            globalThis.devicePixelRatio || 1,
            MAX_PIXEL_RATIO,
            Math.sqrt(MAX_PIXEL_COUNT / pixelCount)
        );

        renderer?.resize(width, height, pixelRatio);

        requestRender();
    };

    /**
     * @type {Svg3DScene<P>['resize']}
     */
    const resize = (size) => {
        width = size.width;
        height = size.height;
        layout();
    };

    /**
     * @type {Svg3DScene<P>['build']}
     */
    const build = ({
        svg,
        shape,
        extrude,
        material,
        wireframe,
        bevel,
        prepare,
        taper,
        detail,
        theme,
        getMaxBendAngle: maxBendAngle,
    }) => {
        const previousNodes = nodes;
        getMaxBendAngle = maxBendAngle;

        const normalize = resolveNormalize(prepare?.normalize);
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
            shape,
            extrude,
            material,
            wireframe,
            bevel,
            prepare,
            taper,
            detail,
            theme,
        });
        models = new Float32Array(Math.max(1, nodes.length) * 16);
        deforms = new Float32Array(Math.max(1, nodes.length) * DEFORM_FLOATS);

        // Owners and frames of the previous tree: the mesh of the new one sets them again (`uploadMesh`).
        deformSetup = createEmptyDeformSetup();

        const isSameTree =
            previousNodes.length === nodes.length &&
            nodes.every(
                ({ index, parent }) => previousNodes[index].parent === parent
            );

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

        /**
         * With a known size the drawing is fitted again (the scale may change with a new svg) and the mesh is built at
         * that scale: no `resize` is needed after. Before the first `resize` a beveled (or tapered) scene waits for it,
         * its mesh depends on the scale; the others are built now.
         */
        if (width > 0 && height > 0) layout();
        if (meshScale === 0 && !hasBevel && !hasTaper) uploadMesh();

        return { nodes, previousNodes, isSameTree };
    };

    /**
     * @type {Svg3DScene<P>['setOptions']}
     */
    const setOptions = (partial) => {
        Object.assign(options, partial);

        /**
         * Environment colors: resolved here (css strings go through canvas parsing), not every frame.
         */
        if (
            'skyColor' in partial ||
            'groundColor' in partial ||
            'theme' in partial
        ) {
            const colorContext = { theme: options.theme };
            skyColor = resolveColor(
                options.skyColor,
                DEFAULT_SKY_COLOR,
                colorContext
            );
            groundColor = resolveColor(
                options.groundColor,
                DEFAULT_GROUND_COLOR,
                colorContext
            );
        }

        if ('shadow' in partial) shadow = resolveShadow(options.shadow);

        if (
            'maxWidth' in partial ||
            'fitRatio' in partial ||
            'getSvgWidth' in partial
        ) {
            layout();
            return;
        }

        requestRender();
    };

    /**
     * The lost renderer has already released itself: a new one gets the mesh built again from the current nodes (their
     * values are kept) and the current size.
     */
    const onDeviceLost = () => {
        renderer = null;
        if (isDestroyed) return;

        if (rendererRestores >= MAX_RENDERER_RESTORES) {
            onUnsupported();
            return;
        }

        rendererRestores++;
        void createRendererInstance().then((isCreated) => {
            if (!isCreated || isDestroyed) return;
            meshScale = 0;
            layout();
        });
    };

    /**
     * @returns {Promise<boolean>}
     */
    const createRendererInstance = async () => {
        try {
            const gpuRenderer = await createRenderer({ canvas, onDeviceLost });

            if (isDestroyed) {
                gpuRenderer?.destroy();
                return false;
            }

            if (!gpuRenderer) {
                onUnsupported();
                return false;
            }

            renderer = gpuRenderer;
            return true;
        } catch (error) {
            console.warn('svg-3d-gpu: init failed', error);
            renderer?.destroy();
            renderer = null;
            if (!isDestroyed) onUnsupported();
            return false;
        }
    };

    return {
        init: createRendererInstance,
        isReady: () => renderer !== null && !isDestroyed,
        build,
        setOptions,
        resize,
        getNodes: () => nodes,
        sceneMatrix,
        getScale: () => svgScale,
        requestRender,
        setVisible: (value) => {
            isVisible = value;
            if (!isVisible || !hasSkippedRender) return;

            hasSkippedRender = false;
            requestRender();
        },
        destroy: () => {
            isDestroyed = true;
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
        },
    };
};
