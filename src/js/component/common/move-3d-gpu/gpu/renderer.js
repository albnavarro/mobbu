import { LINE_STRIDE, VERTEX_STRIDE } from './extrude';
import { MATERIAL_STRIDE } from './materials';
import { MOVE_3D_GPU_SHADER } from './shader';

const SAMPLE_COUNT = 4;
const DEPTH_FORMAT = 'depth32float';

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
 * Uniform block: mat4 (64) + light vec4 (16) + params vec4 (16) + sky vec4 (16) + ground vec4 (16) + viewport vec4
 * (16).
 */
const UNIFORM_SIZE = 144;

/**
 * WebGPU flag constants (spec values), local copies: the globals are not typed in the TS dom lib.
 */
const SHADER_STAGE_VERTEX = 0x1;
const SHADER_STAGE_FRAGMENT = 0x2;
const BUFFER_USAGE_COPY_DST = 0x8;
const BUFFER_USAGE_VERTEX = 0x20;
const BUFFER_USAGE_UNIFORM = 0x40;
const BUFFER_USAGE_STORAGE = 0x80;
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
 * }) => void} setMesh
 * @property {(width: number, height: number, pixelRatio: number) => void} resize
 * @property {(arg0: {
 *     viewProjection: Float32Array;
 *     models: Float32Array;
 *     scale: number;
 *     ambient: number;
 *     lightDirection: [number, number, number];
 *     environmentIntensity: number;
 *     perspective: number;
 *     transparentDraws: readonly { first: number; count: number }[];
 *     skyColor: [number, number, number];
 *     groundColor: [number, number, number];
 * }) => void} render - `transparentDraws` must be sorted back to front.
 * @property {() => void} destroy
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
        ],
    });

    const pipelineLayout = device.createPipelineLayout({
        bindGroupLayouts: [bindGroupLayout],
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
        ] = await Promise.all([
            opaquePipeline,
            depthOnlyPipeline,
            createTransparentPipeline('fragmentTransparentBack'),
            createTransparentPipeline('fragmentTransparentFront'),
            createLinePipeline(true),
            createLinePipeline(false),
        ]);

        pipelines = {
            opaque,
            depthOnly,
            transparentBack,
            transparentFront,
            testedLine,
            xrayLine,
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
    @type {GPUBuffer | null}
    */
    let lineBuffer = null;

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
     * Per node storage buffers (models are written every frame, materials only here).
     *
     * @param {number} nodeCount
     * @param {Float32Array} materials
     */
    const createNodeBuffers = (nodeCount, materials) => {
        modelBuffer?.destroy();
        materialBuffer?.destroy();

        modelBuffer = device.createBuffer({
            size: Math.max(1, nodeCount) * 64,
            usage: BUFFER_USAGE_STORAGE | BUFFER_USAGE_COPY_DST,
        });

        materialBuffer = device.createBuffer({
            size: Math.max(MATERIAL_STRIDE, materials.byteLength),
            usage: BUFFER_USAGE_STORAGE | BUFFER_USAGE_COPY_DST,
        });

        if (materials.byteLength > 0)
            device.queue.writeBuffer(materialBuffer, 0, materials);

        bindGroup = device.createBindGroup({
            layout: bindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: uniformBuffer } },
                { binding: 1, resource: { buffer: modelBuffer } },
                { binding: 2, resource: { buffer: materialBuffer } },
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
        uniformBuffer.destroy();
        colorTexture?.destroy();
        depthTexture?.destroy();
        context.unconfigure();
        device.destroy();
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
        }) => {
            if (isDestroyed) return;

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
                usage: TEXTURE_USAGE_RENDER_ATTACHMENT,
            });

            colorView = colorTexture.createView();
            depthView = depthTexture.createView();
        },

        render: ({
            viewProjection,
            models,
            scale,
            ambient,
            lightDirection,
            environmentIntensity,
            perspective,
            transparentDraws,
            skyColor,
            groundColor,
        }) => {
            if (
                isDestroyed ||
                !colorView ||
                !depthView ||
                !modelBuffer ||
                !bindGroup
            )
                return;

            // Every vec4 below has an unused 4th float, left to 0.
            uniformData.set(viewProjection, 0);
            uniformData[16] = lightDirection[0];
            uniformData[17] = lightDirection[1];
            uniformData[18] = lightDirection[2];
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
            device.queue.writeBuffer(uniformBuffer, 0, uniformData);

            if (models.byteLength <= modelBuffer.size) {
                device.queue.writeBuffer(modelBuffer, 0, models);
            }

            const encoder = device.createCommandEncoder();
            const pass = encoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: colorView,
                        resolveTarget: context.getCurrentTexture().createView(),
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

            if (vertexBuffer && vertexCount > 0) {
                pass.setBindGroup(0, bindGroup);
                pass.setVertexBuffer(0, vertexBuffer);

                /**
                 * `hidden` wireframe solids first: depth only, they hide everything behind them (solids, glass, lines).
                 */
                if (hiddenRange.count > 0) {
                    pass.setPipeline(pipelines.depthOnly);
                    pass.draw(hiddenRange.count, 1, hiddenRange.first);
                }

                if (opaqueVertexCount > 0) {
                    pass.setPipeline(pipelines.opaque);
                    pass.draw(opaqueVertexCount);
                }

                /**
                 * Transparent nodes back to front, each one inner surfaces first, then outer surfaces.
                 */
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
            if (lineBuffer && testedLineCount + xrayLineCount > 0) {
                pass.setBindGroup(0, bindGroup);
                pass.setVertexBuffer(0, lineBuffer);

                if (testedLineCount > 0) {
                    pass.setPipeline(pipelines.testedLine);
                    pass.draw(6, testedLineCount, 0, 0);
                }

                if (xrayLineCount > 0) {
                    pass.setPipeline(pipelines.xrayLine);
                    pass.draw(6, xrayLineCount, 0, testedLineCount);
                }
            }

            pass.end();
            device.queue.submit([encoder.finish()]);
        },

        destroy,
    };
};
