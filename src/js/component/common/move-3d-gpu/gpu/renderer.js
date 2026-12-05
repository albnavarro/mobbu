import { DEFORM_FLOATS } from './deform/point';
import { LINE_STRIDE, VERTEX_STRIDE } from './extrude';
import { getCssPerspectiveDepth } from './mat4';
import { MATERIAL_STRIDE } from './materials';
import { MOVE_3D_GPU_SHADER } from './shader';

/**
 * Also INTERSECTION_SAMPLES in shader.js.
 */
const SAMPLE_COUNT = 4;
const DEPTH_FORMAT = 'depth32float';

/**
 * Node id target of the intersection lines (node index + 1, 0 = background): up to 65535 nodes.
 */
const NODE_ID_FORMAT = 'r16uint';

/**
 * Intersection lines: two visible surfaces closer than this (css px, along the view) at a node boundary count as
 * touching. Below the 1px gap of layers stacked with `initialDepth`, above the depth buffer precision.
 */
const INTERSECTION_TOLERANCE = 0.05;

/**
 * Max search distance of the intersection pass (device px): lines up to ~8 device px wide.
 */
const MAX_INTERSECTION_REACH = 4;

/**
 * Depth bias of the solids that write depth (opaque, `hidden` wireframe): wireframe lines lie exactly on the surfaces
 * and win the depth test only because the solids are pushed back a little.
 *
 * - `depthBias`: constant part, ~0.005px at z = 0 (depth32float, see `cssPerspective`). Smaller than the paint order
 *   step between shapes (0.02px): a solid of another node even 1px in front still hides the lines.
 * - `depthBiasSlopeScale`: lines are screen aligned quads, on a surface seen at a grazing angle its depth changes fast
 *   across the line width. The slope term (in device px of the surface) keeps lines up to ~4 device px of half width
 *   on top of it.
 * - `depthBiasClamp`: limit on very grazing walls (~4px at z = 0), so they do not let through what is behind them.
 */
const SOLID_DEPTH_BIAS = {
    depthBias: 20,
    depthBiasSlopeScale: 4,
    depthBiasClamp: 0.001,
};

/**
 * Shadow pass (depth from the light): walls of the extruded solids are almost parallel to a frontal light, their depth
 * changes fast across a texel. The slope term pushes them back by about a texel, clamped to a few px on a typical depth
 * range (the clamp is in light depth units, 0..1). The constant part of the bias is in the shader (`shadow.z`, css px
 * from the component).
 */
const SHADOW_DEPTH_BIAS = {
    depthBias: 0,
    depthBiasSlopeScale: 1.5,
    depthBiasClamp: 0.002,
};

/**
 * Uniform block: mat4 (64) + light vec4 (16) + params vec4 (16) + sky vec4 (16) + ground vec4 (16) + viewport vec4
 * (16) + light view projection mat4 (64) + shadow vec4 (16) + intersection vec4 (16).
 */
const UNIFORM_SIZE = 240;

/**
 * WebGPU flag constants (spec values), local copies: the globals are not typed in the TS dom lib.
 */
const SHADER_STAGE_VERTEX = 0x1;
const SHADER_STAGE_FRAGMENT = 0x2;
const BUFFER_USAGE_COPY_DST = 0x8;
const BUFFER_USAGE_VERTEX = 0x20;
const BUFFER_USAGE_UNIFORM = 0x40;
const BUFFER_USAGE_STORAGE = 0x80;
const TEXTURE_USAGE_TEXTURE_BINDING = 0x04;
const TEXTURE_USAGE_RENDER_ATTACHMENT = 0x10;

/**
 * @typedef {object} Move3DGpuRenderer
 * @property {(arg0: {
 *     vertices: Float32Array;
 *     vertexCount: number;
 *     nodeCount: number;
 *     materials: Float32Array;
 *     opaqueVertexCount: number;
 *     hiddenRange: { first: number; count: number };
 *     lines: Float32Array;
 *     testedLineCount: number;
 *     xrayLineCount: number;
 *     intersectionLineWidth: number;
 *     hasSilhouettes?: boolean;
 * }) => void} setMesh - `intersectionLineWidth` (css px, 0 = off): widest intersection / silhouette line, the pass
 *   runs only when it is above 0. `hasSilhouettes`: the pass looks for silhouettes too.
 * @property {(width: number, height: number, pixelRatio: number) => void} resize
 * @property {(arg0: {
 *     viewProjection: Float32Array;
 *     models: Float32Array;
 *     deforms: Float32Array;
 *     scale: number;
 *     ambient: number;
 *     lightDirection: [number, number, number];
 *     environmentIntensity: number;
 *     perspective: number;
 *     transparentDraws: readonly { first: number; count: number }[];
 *     skyColor: [number, number, number];
 *     groundColor: [number, number, number];
 *     shadow: Move3DGpuShadowParams | null;
 * }) => void} render - `transparentDraws` must be sorted back to front. `shadow` null: no shadow pass. `deforms`:
 *   `DEFORM_FLOATS` per node (`deform/index.js`, `computeDeforms`).
 * @property {() => void} destroy
 */

/**
 * @typedef {object} Move3DGpuShadowParams
 * @property {Float32Array} lightViewProjection - World (css px) -> light clip space.
 * @property {number} mapSize - Texels.
 * @property {number} strength - 0..1.
 * @property {number} radius - Sampling disk radius, uv units.
 * @property {number} bias - Light depth units.
 * @property {number} normalOffset - Css px.
 * @property {number} taps - Samples per pixel: 4 (sharp, fixed 2x2 pattern) or 16 (soft, rotated disk).
 */

/**
 * Pipelines depend only on the canvas format: compiled off the main thread (`createRenderPipelineAsync`), all together.
 *
 * @typedef {object} Move3DGpuPipelines
 * @property {GPURenderPipeline} opaque
 * @property {GPURenderPipeline} depthOnly
 * @property {GPURenderPipeline} transparentBack
 * @property {GPURenderPipeline} transparentFront
 * @property {GPURenderPipeline} testedLine
 * @property {GPURenderPipeline} xrayLine
 * @property {GPURenderPipeline} shadow
 * @property {GPURenderPipeline} opaqueWithId
 * @property {GPURenderPipeline} depthOnlyWithId
 * @property {GPURenderPipeline} intersection
 */

/**
 * @returns {boolean}
 */
const hasWebGpuApi = () => {
    return typeof navigator !== 'undefined' && 'gpu' in navigator;
};

/**
 * Cached result: the check runs once per session.
 *
 * @type {Promise<boolean> | null}
 */
let webGpuSupport = null;

/**
 * Strict WebGPU check.
 *
 * `navigator.gpu` alone is not enough: Chrome exposes the api even when no adapter is available (blocklisted gpu,
 * disabled hardware acceleration, ...), `requestAdapter()` then resolves null ("No available adapters"). The check
 * requests an adapter and a device, then releases the device (an adapter can create only one device, the renderer
 * requests its own).
 *
 * @returns {Promise<boolean>}
 */
export const isWebGpuAvailable = () => {
    if (webGpuSupport) return webGpuSupport;

    webGpuSupport = (async () => {
        if (!hasWebGpuApi()) return false;

        try {
            const adapter = await navigator.gpu.requestAdapter();
            if (!adapter) return false;

            const device = await adapter.requestDevice();
            device.destroy();
            return true;
        } catch {
            return false;
        }
    })();

    return webGpuSupport;
};

/**
 * Create the WebGPU renderer, resolve null when WebGPU is not usable.
 *
 * @param {object} params
 * @param {HTMLCanvasElement} params.canvas
 * @param {() => void} [params.onDeviceLost] - The gpu device was lost (driver reset, suspended tab, ...) and not by
 *   `destroy()`: the renderer is dead, it has already released itself. Create a new one to draw again.
 * @returns {Promise<Move3DGpuRenderer | null>}
 */
export const createRenderer = async ({ canvas, onDeviceLost }) => {
    if (!hasWebGpuApi()) return null;

    /**
    @type {GPUDevice | null}
    */
    let device = null;

    try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) return null;
        device = await adapter.requestDevice();
    } catch {
        return null;
    }

    const context = /** @type {GPUCanvasContext | null} */ (
        canvas.getContext('webgpu')
    );
    if (!context) {
        device.destroy();
        return null;
    }

    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'premultiplied' });

    const shaderModule = device.createShaderModule({
        code: MOVE_3D_GPU_SHADER,
    });

    const bindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: SHADER_STAGE_VERTEX | SHADER_STAGE_FRAGMENT,
                buffer: { type: 'uniform' },
            },
            {
                binding: 1,
                visibility: SHADER_STAGE_VERTEX | SHADER_STAGE_FRAGMENT,
                buffer: { type: 'read-only-storage' },
            },
            {
                // Vertex too: the wireframe vertex shader reads the line width.
                binding: 2,
                visibility: SHADER_STAGE_VERTEX | SHADER_STAGE_FRAGMENT,
                buffer: { type: 'read-only-storage' },
            },
            {
                // Bend (`deform/`): 3 and 4 are the textures of the intersection pass.
                binding: 5,
                visibility: SHADER_STAGE_VERTEX,
                buffer: { type: 'read-only-storage' },
            },
        ],
    });

    /**
     * Group 1, main pass only: the shadow pass writes the same texture, it can not be bound while it is an attachment.
     */
    const shadowBindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: SHADER_STAGE_FRAGMENT,
                texture: { sampleType: 'depth' },
            },
            {
                binding: 1,
                visibility: SHADER_STAGE_FRAGMENT,
                sampler: { type: 'comparison' },
            },
        ],
    });

    const pipelineLayout = device.createPipelineLayout({
        bindGroupLayouts: [bindGroupLayout, shadowBindGroupLayout],
    });

    const shadowPipelineLayout = device.createPipelineLayout({
        bindGroupLayouts: [bindGroupLayout],
    });

    /**
     * Intersection pass: node ids + depth of the solids, read back (multisampled).
     */
    const intersectionBindGroupLayout = device.createBindGroupLayout({
        entries: [
            {
                binding: 0,
                visibility: SHADER_STAGE_FRAGMENT,
                buffer: { type: 'uniform' },
            },
            {
                binding: 2,
                visibility: SHADER_STAGE_FRAGMENT,
                buffer: { type: 'read-only-storage' },
            },
            {
                binding: 3,
                visibility: SHADER_STAGE_FRAGMENT,
                texture: { sampleType: 'uint', multisampled: true },
            },
            {
                binding: 4,
                visibility: SHADER_STAGE_FRAGMENT,
                texture: { sampleType: 'depth', multisampled: true },
            },
        ],
    });

    const intersectionPipelineLayout = device.createPipelineLayout({
        bindGroupLayouts: [intersectionBindGroupLayout],
    });

    /**
    @type {GPUVertexState}
    */
    const vertexState = {
        module: shaderModule,
        entryPoint: 'vertexMain',
        buffers: [
            {
                arrayStride: VERTEX_STRIDE,
                attributes: [
                    { shaderLocation: 0, offset: 0, format: 'float32x3' },
                    { shaderLocation: 1, offset: 12, format: 'float32x3' },
                    { shaderLocation: 2, offset: 24, format: 'float32x3' },
                    { shaderLocation: 3, offset: 36, format: 'float32' },
                ],
            },
        ],
    };

    /**
     * Transparent pipelines: premultiplied alpha blending, depth tested against the opaque solids but not written (a
     * glass surface must not hide what is behind it).
     *
     * @param {string} entryPoint
     * @returns {Promise<GPURenderPipeline>}
     */
    const createTransparentPipeline = (entryPoint) => {
        return device.createRenderPipelineAsync({
            layout: pipelineLayout,
            vertex: vertexState,
            fragment: {
                module: shaderModule,
                entryPoint,
                targets: [
                    {
                        format,
                        blend: {
                            color: {
                                srcFactor: 'one',
                                dstFactor: 'one-minus-src-alpha',
                                operation: 'add',
                            },
                            alpha: {
                                srcFactor: 'one',
                                dstFactor: 'one-minus-src-alpha',
                                operation: 'add',
                            },
                        },
                    },
                ],
            },
            primitive: { topology: 'triangle-list', cullMode: 'none' },
            depthStencil: {
                format: DEPTH_FORMAT,
                depthWriteEnabled: false,
                depthCompare: 'less',
            },
            multisample: { count: SAMPLE_COUNT },
        });
    };

    /**
     * Solids of `hidden` wireframe nodes: depth only (no color, trivial fragment shader), they hide the lines behind
     * them.
     */
    const depthOnlyPipeline = device.createRenderPipelineAsync({
        layout: pipelineLayout,
        vertex: vertexState,
        fragment: {
            module: shaderModule,
            entryPoint: 'fragmentDepthOnly',
            targets: [{ format, writeMask: 0 }],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
            format: DEPTH_FORMAT,
            depthWriteEnabled: true,
            depthCompare: 'less',
            ...SOLID_DEPTH_BIAS,
        },
        multisample: { count: SAMPLE_COUNT },
    });

    /**
     * Wireframe pipelines: one instance per segment, 6 vertices (screen space quad). Premultiplied alpha blending,
     * depth never written; `xray` lines ignore the depth test.
     *
     * @param {boolean} isDepthTested
     * @returns {Promise<GPURenderPipeline>}
     */
    const createLinePipeline = (isDepthTested) => {
        return device.createRenderPipelineAsync({
            layout: pipelineLayout,
            vertex: {
                module: shaderModule,
                entryPoint: 'lineVertexMain',
                buffers: [
                    {
                        arrayStride: LINE_STRIDE,
                        stepMode: 'instance',
                        attributes: [
                            {
                                shaderLocation: 0,
                                offset: 0,
                                format: 'float32x3',
                            },
                            {
                                shaderLocation: 1,
                                offset: 12,
                                format: 'float32x3',
                            },
                            {
                                shaderLocation: 2,
                                offset: 24,
                                format: 'float32',
                            },
                        ],
                    },
                ],
            },
            fragment: {
                module: shaderModule,
                entryPoint: 'lineFragmentMain',
                targets: [
                    {
                        format,
                        blend: {
                            color: {
                                srcFactor: 'one',
                                dstFactor: 'one-minus-src-alpha',
                                operation: 'add',
                            },
                            alpha: {
                                srcFactor: 'one',
                                dstFactor: 'one-minus-src-alpha',
                                operation: 'add',
                            },
                        },
                    },
                ],
            },
            primitive: { topology: 'triangle-list', cullMode: 'none' },
            depthStencil: {
                format: DEPTH_FORMAT,
                depthWriteEnabled: false,
                depthCompare: isDepthTested ? 'less' : 'always',
            },
            multisample: { count: SAMPLE_COUNT },
        });
    };

    const opaquePipeline = device.createRenderPipelineAsync({
        layout: pipelineLayout,
        vertex: vertexState,
        fragment: {
            module: shaderModule,
            entryPoint: 'fragmentMain',
            targets: [{ format }],
        },
        primitive: {
            topology: 'triangle-list',
            // Caps and walls are generated with mixed winding: depth test is enough for closed solids.
            cullMode: 'none',
        },
        depthStencil: {
            format: DEPTH_FORMAT,
            depthWriteEnabled: true,
            depthCompare: 'less',
            ...SOLID_DEPTH_BIAS,
        },
        multisample: { count: SAMPLE_COUNT },
    });

    /**
     * Same solids of `opaque` / `depthOnly`, plus the node id target: used only when intersection lines are on.
     */
    const opaqueWithIdPipeline = device.createRenderPipelineAsync({
        layout: pipelineLayout,
        vertex: vertexState,
        fragment: {
            module: shaderModule,
            entryPoint: 'fragmentMainWithId',
            targets: [{ format }, { format: NODE_ID_FORMAT }],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
            format: DEPTH_FORMAT,
            depthWriteEnabled: true,
            depthCompare: 'less',
            ...SOLID_DEPTH_BIAS,
        },
        multisample: { count: SAMPLE_COUNT },
    });

    const depthOnlyWithIdPipeline = device.createRenderPipelineAsync({
        layout: pipelineLayout,
        vertex: vertexState,
        fragment: {
            module: shaderModule,
            entryPoint: 'fragmentDepthOnlyWithId',
            targets: [{ format, writeMask: 0 }, { format: NODE_ID_FORMAT }],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
            format: DEPTH_FORMAT,
            depthWriteEnabled: true,
            depthCompare: 'less',
            ...SOLID_DEPTH_BIAS,
        },
        multisample: { count: SAMPLE_COUNT },
    });

    /**
     * Full screen triangle, premultiplied alpha over the solids. No depth attachment: the pass only samples the depth
     * (the lines come from the depth itself).
     */
    const intersectionPipeline = device.createRenderPipelineAsync({
        layout: intersectionPipelineLayout,
        vertex: { module: shaderModule, entryPoint: 'fullscreenVertexMain' },
        fragment: {
            module: shaderModule,
            entryPoint: 'intersectionFragmentMain',
            targets: [
                {
                    format,
                    blend: {
                        color: {
                            srcFactor: 'one',
                            dstFactor: 'one-minus-src-alpha',
                            operation: 'add',
                        },
                        alpha: {
                            srcFactor: 'one',
                            dstFactor: 'one-minus-src-alpha',
                            operation: 'add',
                        },
                    },
                },
            ],
        },
        primitive: { topology: 'triangle-list' },
        multisample: { count: SAMPLE_COUNT },
    });

    /**
     * Depth from the light: position + node index only, no fragment stage, no multisampling.
     */
    const shadowPipeline = device.createRenderPipelineAsync({
        layout: shadowPipelineLayout,
        vertex: {
            module: shaderModule,
            entryPoint: 'shadowVertexMain',
            buffers: [
                {
                    arrayStride: VERTEX_STRIDE,
                    attributes: [
                        { shaderLocation: 0, offset: 0, format: 'float32x3' },
                        { shaderLocation: 3, offset: 36, format: 'float32' },
                    ],
                },
            ],
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: {
            format: DEPTH_FORMAT,
            depthWriteEnabled: true,
            depthCompare: 'less',
            ...SHADOW_DEPTH_BIAS,
        },
    });

    /**
    @type {Move3DGpuPipelines}
    */
    let pipelines;

    try {
        const [
            opaque,
            depthOnly,
            transparentBack,
            transparentFront,
            testedLine,
            xrayLine,
            shadow,
            opaqueWithId,
            depthOnlyWithId,
            intersection,
        ] = await Promise.all([
            opaquePipeline,
            depthOnlyPipeline,
            createTransparentPipeline('fragmentTransparentBack'),
            createTransparentPipeline('fragmentTransparentFront'),
            createLinePipeline(true),
            createLinePipeline(false),
            shadowPipeline,
            opaqueWithIdPipeline,
            depthOnlyWithIdPipeline,
            intersectionPipeline,
        ]);

        pipelines = {
            opaque,
            depthOnly,
            transparentBack,
            transparentFront,
            testedLine,
            xrayLine,
            shadow,
            opaqueWithId,
            depthOnlyWithId,
            intersection,
        };
    } catch (error) {
        // Shader / pipeline not accepted by this implementation, or device lost meanwhile.
        console.warn('Move3DGPU: pipeline creation failed', error);
        device.destroy();
        return null;
    }

    /**
     * Canvas size limit of the device (a texture can not be larger).
     */
    const maxTextureSize = device.limits.maxTextureDimension2D;

    const uniformBuffer = device.createBuffer({
        size: UNIFORM_SIZE,
        usage: BUFFER_USAGE_UNIFORM | BUFFER_USAGE_COPY_DST,
    });

    const uniformData = new Float32Array(UNIFORM_SIZE / 4);

    /**
    @type {GPUBuffer | null}
    */
    let vertexBuffer = null;

    /**
    @type {GPUBuffer | null}
    */
    let modelBuffer = null;

    /**
    @type {GPUBuffer | null}
    */
    let materialBuffer = null;

    /**
    @type {GPUBuffer | null}
    */
    let deformBuffer = null;

    /**
    @type {GPUBindGroup | null}
    */
    let bindGroup = null;

    /**
    @type {GPUTexture | null}
    */
    let colorTexture = null;

    /**
    @type {GPUTexture | null}
    */
    let depthTexture = null;

    /**
     * Views of the two textures above, created once per resize.
     *
     * @type {GPUTextureView | null}
     */
    let colorView = null;

    /**
    @type {GPUTextureView | null}
    */
    let depthView = null;

    /**
     * Intersection lines only: created on the first frame that needs it, released by resize and when no node draws
     * intersections any more.
     *
     * @type {GPUTexture | null}
     */
    let nodeIdTexture = null;

    /**
    @type {GPUTextureView | null}
    */
    let nodeIdView = null;

    /**
     * Depends on node id / depth textures and on the material buffer: rebuilt when one of them changes.
     *
     * @type {GPUBindGroup | null}
     */
    let intersectionBindGroup = null;

    /**
     * Css px, 0 = no intersection lines (see setMesh).
     */
    let intersectionLineWidth = 0;

    /**
     * Silhouette lines in the intersection pass (see setMesh).
     */
    let hasSilhouettes = false;

    /**
    @type {GPUBuffer | null}
    */
    let lineBuffer = null;

    /**
     * `reference <= stored` ⇒ lit: where the map is cleared (depth 1) nothing casts.
     */
    const shadowSampler = device.createSampler({
        compare: 'less-equal',
        magFilter: 'linear',
        minFilter: 'linear',
        addressModeU: 'clamp-to-edge',
        addressModeV: 'clamp-to-edge',
    });

    /**
     * 1x1 until shadows are enabled: group 1 must always be bound (zero initialized, never sampled with strength 0).
     *
     * @type {GPUTexture}
     */
    let shadowTexture;

    /**
    @type {GPUTextureView}
    */
    let shadowView;

    /**
    @type {GPUBindGroup}
    */
    let shadowBindGroup;

    /**
     * @param {number} size
     */
    const createShadowTexture = (size) => {
        shadowTexture?.destroy();

        shadowTexture = device.createTexture({
            size: [size, size],
            format: DEPTH_FORMAT,
            usage:
                TEXTURE_USAGE_RENDER_ATTACHMENT | TEXTURE_USAGE_TEXTURE_BINDING,
        });

        shadowView = shadowTexture.createView();

        shadowBindGroup = device.createBindGroup({
            layout: shadowBindGroupLayout,
            entries: [
                { binding: 0, resource: shadowView },
                { binding: 1, resource: shadowSampler },
            ],
        });
    };

    createShadowTexture(1);

    let vertexCount = 0;
    let opaqueVertexCount = 0;
    let hiddenRange = { first: 0, count: 0 };
    let testedLineCount = 0;
    let xrayLineCount = 0;

    /**
     * Device pixels of the canvas + pixel ratio (line width).
     */
    let viewport = [1, 1, 1];
    let isDestroyed = false;

    /**
     * Per node storage buffers (models and deformations are written every frame, materials only here).
     *
     * @param {number} nodeCount
     * @param {Float32Array} materials
     */
    const createNodeBuffers = (nodeCount, materials) => {
        modelBuffer?.destroy();
        materialBuffer?.destroy();
        deformBuffer?.destroy();

        modelBuffer = device.createBuffer({
            size: Math.max(1, nodeCount) * 64,
            usage: BUFFER_USAGE_STORAGE | BUFFER_USAGE_COPY_DST,
        });

        // Zero initialized: no deformation until the first frame writes it.
        deformBuffer = device.createBuffer({
            size: Math.max(1, nodeCount) * DEFORM_FLOATS * 4,
            usage: BUFFER_USAGE_STORAGE | BUFFER_USAGE_COPY_DST,
        });

        materialBuffer = device.createBuffer({
            size: Math.max(MATERIAL_STRIDE, materials.byteLength),
            usage: BUFFER_USAGE_STORAGE | BUFFER_USAGE_COPY_DST,
        });

        if (materials.byteLength > 0)
            device.queue.writeBuffer(materialBuffer, 0, materials);

        intersectionBindGroup = null;

        bindGroup = device.createBindGroup({
            layout: bindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: uniformBuffer } },
                { binding: 1, resource: { buffer: modelBuffer } },
                { binding: 2, resource: { buffer: materialBuffer } },
                { binding: 5, resource: { buffer: deformBuffer } },
            ],
        });
    };

    createNodeBuffers(1, new Float32Array(MATERIAL_STRIDE / 4));

    const destroy = () => {
        if (isDestroyed) return;
        isDestroyed = true;

        vertexBuffer?.destroy();
        lineBuffer?.destroy();
        modelBuffer?.destroy();
        materialBuffer?.destroy();
        deformBuffer?.destroy();
        uniformBuffer.destroy();
        colorTexture?.destroy();
        depthTexture?.destroy();
        nodeIdTexture?.destroy();
        shadowTexture.destroy();
        context.unconfigure();
        device.destroy();
    };

    const releaseNodeIds = () => {
        nodeIdTexture?.destroy();
        nodeIdTexture = null;
        nodeIdView = null;
        intersectionBindGroup = null;
    };

    /**
     * Node id texture (same size and samples of the color target) and the bind group of the intersection pass.
     *
     * @returns {GPUBindGroup | null}
     */
    const getIntersectionBindGroup = () => {
        if (!colorTexture || !depthView || !materialBuffer) return null;

        if (!nodeIdTexture) {
            nodeIdTexture = device.createTexture({
                size: [colorTexture.width, colorTexture.height],
                sampleCount: SAMPLE_COUNT,
                format: NODE_ID_FORMAT,
                usage:
                    TEXTURE_USAGE_RENDER_ATTACHMENT |
                    TEXTURE_USAGE_TEXTURE_BINDING,
            });
            nodeIdView = nodeIdTexture.createView();
            intersectionBindGroup = null;
        }

        if (!intersectionBindGroup && nodeIdView) {
            intersectionBindGroup = device.createBindGroup({
                layout: intersectionBindGroupLayout,
                entries: [
                    { binding: 0, resource: { buffer: uniformBuffer } },
                    { binding: 2, resource: { buffer: materialBuffer } },
                    { binding: 3, resource: nodeIdView },
                    { binding: 4, resource: depthView },
                ],
            });
        }

        return intersectionBindGroup;
    };

    /**
     * `destroy()` resolves it too (reason `destroyed`, `isDestroyed` already true): only a real loss is notified.
     */
    void device.lost.then(() => {
        if (isDestroyed) return;

        destroy();
        onDeviceLost?.();
    });

    return {
        setMesh: ({
            vertices,
            vertexCount: count,
            nodeCount,
            materials,
            opaqueVertexCount: opaqueCount,
            hiddenRange: hidden,
            lines,
            testedLineCount: testedLines,
            xrayLineCount: xrayLines,
            intersectionLineWidth: intersectionWidth,
            hasSilhouettes: silhouettes = false,
        }) => {
            if (isDestroyed) return;

            intersectionLineWidth = intersectionWidth;
            hasSilhouettes = silhouettes;
            if (intersectionLineWidth <= 0) releaseNodeIds();

            opaqueVertexCount = opaqueCount;
            hiddenRange = hidden;
            testedLineCount = testedLines;
            xrayLineCount = xrayLines;

            lineBuffer?.destroy();
            lineBuffer = null;

            if (lines.byteLength > 0) {
                lineBuffer = device.createBuffer({
                    size: lines.byteLength,
                    usage: BUFFER_USAGE_VERTEX | BUFFER_USAGE_COPY_DST,
                });
                device.queue.writeBuffer(lineBuffer, 0, lines);
            }

            vertexBuffer?.destroy();
            vertexBuffer = null;
            vertexCount = count;

            if (count > 0) {
                vertexBuffer = device.createBuffer({
                    size: vertices.byteLength,
                    usage: BUFFER_USAGE_VERTEX | BUFFER_USAGE_COPY_DST,
                });
                device.queue.writeBuffer(vertexBuffer, 0, vertices);
            }

            createNodeBuffers(nodeCount, materials);
        },

        resize: (width, height, pixelRatio) => {
            if (isDestroyed) return;

            const pixelWidth = Math.min(
                maxTextureSize,
                Math.max(1, Math.round(width * pixelRatio))
            );
            const pixelHeight = Math.min(
                maxTextureSize,
                Math.max(1, Math.round(height * pixelRatio))
            );
            viewport = [pixelWidth, pixelHeight, pixelRatio];

            if (
                colorTexture &&
                canvas.width === pixelWidth &&
                canvas.height === pixelHeight
            )
                return;

            canvas.width = pixelWidth;
            canvas.height = pixelHeight;

            colorTexture?.destroy();
            depthTexture?.destroy();
            releaseNodeIds();

            colorTexture = device.createTexture({
                size: [pixelWidth, pixelHeight],
                sampleCount: SAMPLE_COUNT,
                format,
                usage: TEXTURE_USAGE_RENDER_ATTACHMENT,
            });

            depthTexture = device.createTexture({
                size: [pixelWidth, pixelHeight],
                sampleCount: SAMPLE_COUNT,
                format: DEPTH_FORMAT,
                // Read back by the intersection pass.
                usage:
                    TEXTURE_USAGE_RENDER_ATTACHMENT |
                    TEXTURE_USAGE_TEXTURE_BINDING,
            });

            colorView = colorTexture.createView();
            depthView = depthTexture.createView();
        },

        render: ({
            viewProjection,
            models,
            deforms,
            scale,
            ambient,
            lightDirection,
            environmentIntensity,
            perspective,
            transparentDraws,
            skyColor,
            groundColor,
            shadow,
        }) => {
            if (
                isDestroyed ||
                !colorView ||
                !depthView ||
                !modelBuffer ||
                !bindGroup
            )
                return;

            // Unused 4th floats of the vec4 below are left to 0. lightDirection.w: silhouettes, 0 = off, otherwise the
            // reach (device px) toward the background, where the whole width of the line is on the solid.
            uniformData.set(viewProjection, 0);
            uniformData[16] = lightDirection[0];
            uniformData[17] = lightDirection[1];
            uniformData[18] = lightDirection[2];
            uniformData[19] = hasSilhouettes
                ? Math.min(
                      MAX_INTERSECTION_REACH,
                      Math.max(
                          1,
                          Math.round(intersectionLineWidth * viewport[2])
                      )
                  )
                : 0;
            uniformData[20] = scale;
            uniformData[21] = ambient;
            uniformData[22] = environmentIntensity;
            uniformData[23] = perspective;
            uniformData[24] = skyColor[0];
            uniformData[25] = skyColor[1];
            uniformData[26] = skyColor[2];
            uniformData[28] = groundColor[0];
            uniformData[29] = groundColor[1];
            uniformData[30] = groundColor[2];
            uniformData[32] = viewport[0];
            uniformData[33] = viewport[1];
            uniformData[34] = viewport[2];

            const hasShadowPass =
                shadow !== null &&
                shadow.strength > 0 &&
                vertexBuffer !== null &&
                vertexCount > 0;

            if (hasShadowPass) {
                const mapSize = Math.min(maxTextureSize, shadow.mapSize);
                if (shadowTexture.width !== mapSize)
                    createShadowTexture(mapSize);

                uniformData.set(shadow.lightViewProjection, 36);
                uniformData[52] = shadow.strength;
                uniformData[53] = shadow.radius;
                uniformData[54] = shadow.bias;
                uniformData[55] = shadow.normalOffset;
                uniformData[35] = shadow.taps;
            } else {
                uniformData[52] = 0;

                // Shadows turned off: release the map.
                if (shadowTexture.width !== 1) createShadowTexture(1);
            }

            const { near, k } = getCssPerspectiveDepth(perspective);
            uniformData[56] = near;
            uniformData[57] = k;
            uniformData[58] = INTERSECTION_TOLERANCE;
            uniformData[59] = Math.min(
                MAX_INTERSECTION_REACH,
                Math.max(
                    1,
                    Math.round((intersectionLineWidth * viewport[2]) / 2)
                )
            );

            device.queue.writeBuffer(uniformBuffer, 0, uniformData);

            if (models.byteLength <= modelBuffer.size) {
                device.queue.writeBuffer(modelBuffer, 0, models);
            }

            if (deformBuffer && deforms.byteLength <= deformBuffer.size) {
                device.queue.writeBuffer(deformBuffer, 0, deforms);
            }

            const encoder = device.createCommandEncoder();

            /**
             * Shadow map first: every solid in one draw, nodes that do not cast are discarded in the vertex shader.
             */
            if (hasShadowPass && vertexBuffer) {
                const shadowPass = encoder.beginRenderPass({
                    colorAttachments: [],
                    depthStencilAttachment: {
                        view: shadowView,
                        depthClearValue: 1,
                        depthLoadOp: 'clear',
                        depthStoreOp: 'store',
                    },
                });

                shadowPass.setPipeline(pipelines.shadow);
                shadowPass.setBindGroup(0, bindGroup);
                shadowPass.setVertexBuffer(0, vertexBuffer);
                shadowPass.draw(vertexCount);
                shadowPass.end();
            }

            const canvasView = context.getCurrentTexture().createView();
            const hasSolids = vertexBuffer !== null && vertexCount > 0;

            /**
             * Intersection lines need the node ids and the depth of the solids before transparent nodes and lines:
             * the frame is split in three passes (solids, intersection lines, glass + wireframe; color and depth stored in
             * between). Without them, one pass as before.
             */
            const intersectionGroup =
                hasSolids && intersectionLineWidth > 0
                    ? getIntersectionBindGroup()
                    : null;
            const isSplit = intersectionGroup !== null && nodeIdView !== null;

            /**
             * @param {GPURenderPassEncoder} pass
             */
            const drawSolids = (pass) => {
                if (!vertexBuffer || !hasSolids) return;

                pass.setBindGroup(0, bindGroup);
                pass.setBindGroup(1, shadowBindGroup);
                pass.setVertexBuffer(0, vertexBuffer);

                /**
                 * `hidden` wireframe solids first: depth only, they hide everything behind them (solids, glass, lines).
                 */
                if (hiddenRange.count > 0) {
                    pass.setPipeline(
                        isSplit
                            ? pipelines.depthOnlyWithId
                            : pipelines.depthOnly
                    );
                    pass.draw(hiddenRange.count, 1, hiddenRange.first);
                }

                if (opaqueVertexCount === 0) return;

                pass.setPipeline(
                    isSplit ? pipelines.opaqueWithId : pipelines.opaque
                );
                pass.draw(opaqueVertexCount);
            };

            /**
             * Transparent nodes, then wireframe.
             *
             * @param {GPURenderPassEncoder} pass
             */
            const drawOverlays = (pass) => {
                pass.setBindGroup(0, bindGroup);
                pass.setBindGroup(1, shadowBindGroup);

                /**
                 * Transparent nodes back to front, each one inner surfaces first, then outer surfaces.
                 */
                if (vertexBuffer && hasSolids) {
                    pass.setVertexBuffer(0, vertexBuffer);

                    for (const { first, count } of transparentDraws) {
                        pass.setPipeline(pipelines.transparentBack);
                        pass.draw(count, 1, first);
                        pass.setPipeline(pipelines.transparentFront);
                        pass.draw(count, 1, first);
                    }
                }

                /**
                 * Wireframe last: always crisp, also over glass.
                 */
                if (!lineBuffer || testedLineCount + xrayLineCount === 0)
                    return;

                pass.setVertexBuffer(0, lineBuffer);

                if (testedLineCount > 0) {
                    pass.setPipeline(pipelines.testedLine);
                    pass.draw(6, testedLineCount, 0, 0);
                }

                if (xrayLineCount === 0) return;

                pass.setPipeline(pipelines.xrayLine);
                pass.draw(6, xrayLineCount, 0, testedLineCount);
            };

            if (!isSplit || !intersectionGroup || !nodeIdView) {
                const pass = encoder.beginRenderPass({
                    colorAttachments: [
                        {
                            view: colorView,
                            resolveTarget: canvasView,
                            clearValue: { r: 0, g: 0, b: 0, a: 0 },
                            loadOp: 'clear',
                            storeOp: 'discard',
                        },
                    ],
                    depthStencilAttachment: {
                        view: depthView,
                        depthClearValue: 1,
                        depthLoadOp: 'clear',
                        depthStoreOp: 'discard',
                    },
                });

                drawSolids(pass);
                drawOverlays(pass);
                pass.end();
                device.queue.submit([encoder.finish()]);
                return;
            }

            const solidPass = encoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: colorView,
                        clearValue: { r: 0, g: 0, b: 0, a: 0 },
                        loadOp: 'clear',
                        storeOp: 'store',
                    },
                    {
                        view: nodeIdView,
                        clearValue: { r: 0, g: 0, b: 0, a: 0 },
                        loadOp: 'clear',
                        storeOp: 'store',
                    },
                ],
                depthStencilAttachment: {
                    view: depthView,
                    depthClearValue: 1,
                    depthLoadOp: 'clear',
                    depthStoreOp: 'store',
                },
            });

            drawSolids(solidPass);
            solidPass.end();

            /**
             * Intersection lines in a pass of their own, without depth attachment: the depth is only sampled. (A
             * single pass with a read only depth attachment, sampled and tested at once, is valid WebGPU but Safari
             * does not test the depth there: `hidden` solids stopped hiding the lines.)
             */
            const intersectionPass = encoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: colorView,
                        loadOp: 'load',
                        storeOp: 'store',
                    },
                ],
            });

            intersectionPass.setPipeline(pipelines.intersection);
            intersectionPass.setBindGroup(0, intersectionGroup);
            intersectionPass.draw(3);
            intersectionPass.end();

            /**
             * Glass and wireframe, tested against the depth of the solids as in the single pass path.
             */
            const overlayPass = encoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: colorView,
                        resolveTarget: canvasView,
                        loadOp: 'load',
                        storeOp: 'discard',
                    },
                ],
                depthStencilAttachment: {
                    view: depthView,
                    depthLoadOp: 'load',
                    depthStoreOp: 'discard',
                },
            });

            drawOverlays(overlayPass);
            overlayPass.end();
            device.queue.submit([encoder.finish()]);
        },

        destroy,
    };
};
