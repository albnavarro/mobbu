import { VERTEX_STRIDE } from './extrude';
import { MOVE_3D_GPU_SHADER } from './shader';

const SAMPLE_COUNT = 4;
const DEPTH_FORMAT = 'depth32float';

/**
 * Uniform block: mat4 (64) + light vec4 (16) + params vec4 (16) + sky vec4 (16) + ground vec4 (16).
 */
const UNIFORM_SIZE = 128;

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
 *     transparentDraws: { first: number; count: number }[];
 *     skyColor: [number, number, number];
 *     groundColor: [number, number, number];
 * }) => void} render - `transparentDraws` must be sorted back to front.
 * @property {() => void} destroy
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
 * @returns {Promise<Move3DGpuRenderer | null>}
 */
export const createRenderer = async ({ canvas }) => {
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
                binding: 2,
                visibility: SHADER_STAGE_FRAGMENT,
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
     * @returns {GPURenderPipeline}
     */
    const createTransparentPipeline = (entryPoint) => {
        return device.createRenderPipeline({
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

    const transparentBackPipeline = createTransparentPipeline(
        'fragmentTransparentBack'
    );
    const transparentFrontPipeline = createTransparentPipeline(
        'fragmentTransparentFront'
    );

    const pipeline = device.createRenderPipeline({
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
        },
        multisample: { count: SAMPLE_COUNT },
    });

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

    let vertexCount = 0;
    let opaqueVertexCount = 0;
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
            size: Math.max(32, materials.byteLength),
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

    createNodeBuffers(1, new Float32Array(8));

    return {
        setMesh: ({
            vertices,
            vertexCount: count,
            nodeCount,
            materials,
            opaqueVertexCount: opaqueCount,
        }) => {
            if (isDestroyed) return;

            opaqueVertexCount = opaqueCount;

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

            const pixelWidth = Math.max(1, Math.round(width * pixelRatio));
            const pixelHeight = Math.max(1, Math.round(height * pixelRatio));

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
                !colorTexture ||
                !depthTexture ||
                !modelBuffer ||
                !bindGroup
            )
                return;

            uniformData.set(viewProjection, 0);
            uniformData.set([...lightDirection, 0], 16);
            uniformData.set(
                [scale, ambient, environmentIntensity, perspective],
                20
            );
            uniformData.set([...skyColor, 0], 24);
            uniformData.set([...groundColor, 0], 28);
            device.queue.writeBuffer(uniformBuffer, 0, uniformData);

            if (models.byteLength <= modelBuffer.size) {
                device.queue.writeBuffer(modelBuffer, 0, models);
            }

            const encoder = device.createCommandEncoder();
            const pass = encoder.beginRenderPass({
                colorAttachments: [
                    {
                        view: colorTexture.createView(),
                        resolveTarget: context.getCurrentTexture().createView(),
                        clearValue: { r: 0, g: 0, b: 0, a: 0 },
                        loadOp: 'clear',
                        storeOp: 'discard',
                    },
                ],
                depthStencilAttachment: {
                    view: depthTexture.createView(),
                    depthClearValue: 1,
                    depthLoadOp: 'clear',
                    depthStoreOp: 'discard',
                },
            });

            if (vertexBuffer && vertexCount > 0) {
                pass.setBindGroup(0, bindGroup);
                pass.setVertexBuffer(0, vertexBuffer);

                if (opaqueVertexCount > 0) {
                    pass.setPipeline(pipeline);
                    pass.draw(opaqueVertexCount);
                }

                /**
                 * Transparent nodes back to front, each one inner surfaces first, then outer surfaces.
                 */
                for (const { first, count } of transparentDraws) {
                    pass.setPipeline(transparentBackPipeline);
                    pass.draw(count, 1, first);
                    pass.setPipeline(transparentFrontPipeline);
                    pass.draw(count, 1, first);
                }
            }

            pass.end();
            device.queue.submit([encoder.finish()]);
        },

        destroy: () => {
            if (isDestroyed) return;
            isDestroyed = true;

            vertexBuffer?.destroy();
            modelBuffer?.destroy();
            materialBuffer?.destroy();
            uniformBuffer.destroy();
            colorTexture?.destroy();
            depthTexture?.destroy();
            context.unconfigure();
            device.destroy();
        },
    };
};
