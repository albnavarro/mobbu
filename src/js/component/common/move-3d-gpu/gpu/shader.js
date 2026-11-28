/**
 * WGSL: model matrix and material are fetched from storage buffers using the per vertex node index, so opaque nodes
 * need a single draw call (transparent nodes are drawn one by one, back to front).
 *
 * Uniforms.params: x = xy scale (svg user units -> css px), y = ambient (0..1), z = environment intensity, w = camera
 * distance (css perspective, the camera sits at z = perspective in css space).
 *
 * Shading:
 *
 * - Diffuse is normalized on the front face: a matte face looking at the viewer keeps the original svg fill color.
 * - Specular: GGX + Schlick fresnel, plus a procedural sky/ground environment for reflections (no textures).
 * - `material.surface.z` (specular weight) = 0 gives exactly the pure diffuse look.
 * - `material.surface.w` (opacity) < 1: the node is drawn by the transparent pipelines (see `shadeTransparent`).
 * - `material.extra.x` (iridescence) > 0: thin film tint on reflections (see `getIridescence`).
 */
export const MOVE_3D_GPU_SHADER = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.2831853;

struct Uniforms {
    viewProjection: mat4x4f,
    lightDirection: vec4f,
    params: vec4f,
    // Environment reflected by specular materials (rgb, can exceed 1).
    skyColor: vec4f,
    groundColor: vec4f,
};

struct Material {
    // roughness, metalness, specular, opacity
    surface: vec4f,
    // iridescence, unused, unused, unused
    extra: vec4f,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read> models: array<mat4x4f>;
@group(0) @binding(2) var<storage, read> materials: array<Material>;

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) localNormal: vec3f,
    @location(1) color: vec3f,
    @location(2) worldPosition: vec3f,
    @location(3) @interpolate(flat) nodeIndex: u32,
    @location(4) localPosition: vec3f,
};

@vertex
fn vertexMain(
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) nodeIndex: f32,
) -> VertexOutput {
    let node = u32(nodeIndex + 0.5);
    let model = models[node];
    let local = vec4f(position.xy * uniforms.params.x, position.z, 1.0);
    let world = model * local;

    var output: VertexOutput;
    output.position = uniforms.viewProjection * world;
    output.localNormal = normal;
    output.color = color;
    output.worldPosition = world.xyz;
    output.nodeIndex = node;
    output.localPosition = local.xyz;
    return output;
}

// ---------- lighting ----------

fn environment(direction: vec3f, roughness: f32) -> vec3f {
    // Css space: y grows downward, sky is -y.
    let sky = uniforms.skyColor.rgb;
    let ground = uniforms.groundColor.rgb;
    let sharp = mix(ground, sky, smoothstep(-0.6, 0.6, -direction.y));
    let blurred = (ground + sky) * 0.5;
    return mix(sharp, blurred, roughness * roughness);
}

fn getDiffuseShade(normal: vec3f, light: vec3f) -> f32 {
    // Normalized on the front face: a matte face looking at the viewer keeps the svg fill color.
    let ambient = uniforms.params.y;
    let diffuse = max(dot(normal, light), 0.0);
    let frontDiffuse = max(light.z, 0.001);
    return (ambient + (1.0 - ambient) * diffuse) / (ambient + (1.0 - ambient) * frontDiffuse);
}

// GGX highlight + environment reflection (Schlick fresnel with roughness).
fn getSpecular(normal: vec3f, view: vec3f, light: vec3f, f0: vec3f, roughness: f32) -> vec3f {
    let halfVector = normalize(light + view);
    let nDotL = max(dot(normal, light), 0.0);
    let nDotV = max(dot(normal, view), 0.001);
    let nDotH = max(dot(normal, halfVector), 0.0);
    let vDotH = max(dot(view, halfVector), 0.0);

    let alpha = roughness * roughness;
    let alpha2 = alpha * alpha;
    let denominator = nDotH * nDotH * (alpha2 - 1.0) + 1.0;
    let distribution = alpha2 / (PI * denominator * denominator);
    let k = (roughness + 1.0) * (roughness + 1.0) / 8.0;
    let geometry = (nDotV / (nDotV * (1.0 - k) + k)) * (nDotL / (nDotL * (1.0 - k) + k));
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - vDotH, 5.0);
    let highlight = distribution * geometry * fresnel / (4.0 * nDotV * max(nDotL, 0.001)) * nDotL;

    let reflected = reflect(-view, normal);
    let environmentFresnel = f0 + (max(vec3f(1.0 - roughness), f0) - f0) * pow(1.0 - nDotV, 5.0);
    let reflection = environmentFresnel * environment(reflected, roughness) * uniforms.params.z;

    return highlight + reflection;
}

/**
 * Thin film (soap bubble / dichroic glass): film thickness varies slowly across the solid, in local space so the
 * pattern sticks to it while it rotates; the color shifts with the view angle. Returns a tint averaging 1.
 */
fn getIridescence(localPosition: vec3f, nDotV: f32, amount: f32) -> vec3f {
    if (amount <= 0.0) {
        return vec3f(1.0);
    }

    let thickness = 1.0
        + 0.35 * sin(localPosition.x * 0.012 + localPosition.y * 0.007)
        + 0.25 * sin(localPosition.y * 0.010 - localPosition.x * 0.005 + localPosition.z * 0.03);
    let phase = thickness * (2.2 - 1.2 * nDotV);
    let film = 0.5 + 0.5 * cos(TAU * (phase + vec3f(0.0, 0.33, 0.67)));

    return mix(vec3f(1.0), film * 2.0, amount);
}

fn getWorldNormal(input: VertexOutput) -> vec3f {
    let model = models[input.nodeIndex];
    return normalize((model * vec4f(normalize(input.localNormal), 0.0)).xyz);
}

fn getView(input: VertexOutput) -> vec3f {
    return normalize(vec3f(0.0, 0.0, uniforms.params.w) - input.worldPosition);
}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    let material = materials[input.nodeIndex];
    let roughness = clamp(material.surface.x, 0.04, 1.0);
    let metalness = material.surface.y;
    let specularWeight = material.surface.z;

    let normal = getWorldNormal(input);
    let light = normalize(uniforms.lightDirection.xyz);
    let base = input.color;

    var color = base * getDiffuseShade(normal, light) * (1.0 - metalness);

    if (specularWeight > 0.0) {
        let view = getView(input);
        let f0 = mix(vec3f(0.04), base, metalness);
        let tint = getIridescence(input.localPosition, max(dot(normal, view), 0.0), material.extra.x);
        color += specularWeight * tint * getSpecular(normal, view, light, f0, roughness);
    }

    return vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), 1.0);
}

/**
 * Transparent pass (material opacity < 1), premultiplied alpha.
 *
 * Every transparent node is drawn twice: inner surfaces first (normal facing away from the camera), then outer ones.
 * Faces are classified by normal vs view (mesh winding is mixed), the other half is discarded.
 *
 * - Body: fill tint * opacity, more opaque at grazing angles (fresnel), so edges read like glass.
 * - Highlight + environment reflection are added on top and are not attenuated by opacity.
 */
fn shadeTransparent(input: VertexOutput, isFrontPass: bool) -> vec4f {
    let material = materials[input.nodeIndex];
    let roughness = clamp(material.surface.x, 0.04, 1.0);
    let metalness = material.surface.y;
    let specularWeight = material.surface.z;
    let opacity = material.surface.w;

    let view = getView(input);
    let outward = getWorldNormal(input);
    let isFacingCamera = dot(outward, view) >= 0.0;
    if (isFacingCamera != isFrontPass) {
        discard;
    }

    // Inner surface: light it from inside the solid.
    let normal = select(-outward, outward, isFacingCamera);
    let light = normalize(uniforms.lightDirection.xyz);
    let base = input.color;
    let nDotV = max(dot(normal, view), 0.001);

    let f0 = mix(vec3f(0.04), base, metalness);
    let edge = pow(1.0 - nDotV, 5.0);
    let bodyAlpha = clamp(mix(opacity, 1.0, edge * 0.85), 0.0, 1.0);
    let iridescence = material.extra.x;
    let tint = getIridescence(input.localPosition, nDotV, iridescence);

    // Iridescence also colors the body at grazing angles, so the film reads even away from reflections.
    let bodyColor = mix(base, base * tint, iridescence * edge);
    let body = bodyColor * getDiffuseShade(normal, light) * (1.0 - metalness) * bodyAlpha;

    var specular = vec3f(0.0);
    if (specularWeight > 0.0) {
        // Inner surfaces reflect less (light already crossed the front face).
        let innerFactor = select(0.35, 1.0, isFrontPass);
        specular = specularWeight * innerFactor * tint * getSpecular(normal, view, light, f0, roughness);
    }

    let color = clamp(body + specular, vec3f(0.0), vec3f(1.0));

    // Premultiplied output must keep rgb <= alpha: highlights become (locally) opaque.
    let alpha = max(bodyAlpha, max(color.r, max(color.g, color.b)));
    return vec4f(color, alpha);
}

@fragment
fn fragmentTransparentBack(input: VertexOutput) -> @location(0) vec4f {
    return shadeTransparent(input, false);
}

@fragment
fn fragmentTransparentFront(input: VertexOutput) -> @location(0) vec4f {
    return shadeTransparent(input, true);
}
`;
