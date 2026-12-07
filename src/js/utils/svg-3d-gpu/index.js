/**
 * Svg -> WebGPU 3D (`docs/README.md`): public api.
 *
 * - `createSvg3DScene`: renderer, geometry, size, light, shadows, draw. The caller moves the scene (`sceneMatrix`, node
 *   `values`) and asks for frames.
 * - Schema helpers (`withBevel`, `withWireframe`, ...): variants of a schema without copies.
 * - Matrices for `sceneMatrix` (css conventions, column major).
 */

export { createSvg3DScene } from './create-scene';
export { isWebGpuAvailable } from './gpu/renderer';
export { multiply, rotationX, rotationY, translation } from './gpu/mat4';
export {
    DEFAULT_AMBIENT,
    DEFAULT_ENVIRONMENT_INTENSITY,
    DEFAULT_GROUND_COLOR,
    DEFAULT_LIGHT_DIRECTION,
    DEFAULT_SKY_COLOR,
} from './gpu/materials';
export { getStaticMaxBendAngle } from './gpu/deform/index';
export {
    byTheme,
    withBevel,
    withDetail,
    withLayerProps,
    withPrepare,
    withRootProps,
    withTaper,
    withWireframe,
} from './scene/schema';
