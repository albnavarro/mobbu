/**
 * WGSL: one draw call, model matrix fetched from a storage buffer using the per vertex node index.
 *
 * Params.x = xy scale (svg user units -> css px) params.y = ambient (0..1)
 *
 * Shading is normalized on the front face: a face looking at the viewer keeps the original svg fill color, faces
 * turning away from the light get darker.
 */
export const MOVE_3D_GPU_SHADER = /* wgsl */ `
struct Uniforms {
    viewProjection: mat4x4f,
    lightDirection: vec4f,
    params: vec4f,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read> models: array<mat4x4f>;

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) normal: vec3f,
    @location(1) color: vec3f,
};

@vertex
fn vertexMain(
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) nodeIndex: f32,
) -> VertexOutput {
    let model = models[u32(nodeIndex + 0.5)];
    let local = vec4f(position.xy * uniforms.params.x, position.z, 1.0);

    var output: VertexOutput;
    output.position = uniforms.viewProjection * model * local;
    output.normal = (model * vec4f(normal, 0.0)).xyz;
    output.color = color;
    return output;
}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let normal = normalize(input.normal);
    let light = normalize(uniforms.lightDirection.xyz);
    let ambient = uniforms.params.y;

    let diffuse = max(dot(normal, light), 0.0);
    let frontDiffuse = max(light.z, 0.001);
    let shade = (ambient + (1.0 - ambient) * diffuse) / (ambient + (1.0 - ambient) * frontDiffuse);

    return vec4f(clamp(input.color * shade, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
