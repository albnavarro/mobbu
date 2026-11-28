import { VERTEX_STRIDE } from './extrude';
import { MOVE_3D_GPU_SHADER } from './shader';

const SAMPLE_COUNT = 4;
const DEPTH_FORMAT = 'depth32float';

/**
 * Uniform block: mat4 (64) + vec4 (16) + vec4 (16).
 */
const UNIFORM_SIZE = 96;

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
 * @property {(vertices: Float32Array, vertexCount: number, nodeCount: number) => void} setMesh
 * @property {(width: number, height: number, pixelRatio: number) => void} resize
 * @property {(arg0: {
 *     viewProjection: Float32Array;
 *     models: Float32Array;
 *     scale: number;
 *     ambient: number;
 *     lightDirection: [number, number, number];
 * }) => void} render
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
                visibility: SHADER_STAGE_VERTEX,
                buffer: { type: 'read-only-storage' },
            },
        ],
    });

    const pipeline = device.createRenderPipeline({
        layout: device.createPipelineLayout({
            bindGroupLayouts: [bindGroupLayout],
        }),
        vertex: {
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
        },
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
    let isDestroyed = false;

    /**
     * @param {number} nodeCount
     */
    const createModelBuffer = (nodeCount) => {
        modelBuffer?.destroy();
        modelBuffer = device.createBuffer({
            size: Math.max(1, nodeCount) * 64,
            usage: BUFFER_USAGE_STORAGE | BUFFER_USAGE_COPY_DST,
        });

        bindGroup = device.createBindGroup({
            layout: bindGroupLayout,
            entries: [
                { binding: 0, resource: { buffer: uniformBuffer } },
                { binding: 1, resource: { buffer: modelBuffer } },
            ],
        });
    };

    createModelBuffer(1);

    return {
        setMesh: (vertices, count, nodeCount) => {
            if (isDestroyed) return;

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

            createModelBuffer(nodeCount);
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
            uniformData.set([scale, ambient, 0, 0], 20);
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
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, bindGroup);
                pass.setVertexBuffer(0, vertexBuffer);
                pass.draw(vertexCount);
            }

            pass.end();
            device.queue.submit([encoder.finish()]);
        },

        destroy: () => {
            if (isDestroyed) return;
            isDestroyed = true;

            vertexBuffer?.destroy();
            modelBuffer?.destroy();
            uniformBuffer.destroy();
            colorTexture?.destroy();
            depthTexture?.destroy();
            context.unconfigure();
            device.destroy();
        },
    };
};
