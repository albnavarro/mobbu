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
 *
 * Wireframe: every segment is one instance expanded to a screen space quad (`lineVertexMain`), width in css px, color
 * and opacity from `material.line` / `material.extra.y`.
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
    // Canvas size in device pixels, device pixel ratio, unused.
    viewport: vec4f,
};

struct Material {
    // roughness, metalness, specular, opacity
    surface: vec4f,
    // iridescence, wireframe line opacity, unused, unused
    extra: vec4f,
    // wireframe line color rgb, line width (css px)
    line: vec4f,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read> models: array<mat4x4f>;
@group(0) @binding(2) var<storage, read> materials: array<Material>;

struct VertexOutput {
    @builtin(position) position: vec4f,
    // Not normalized: interpolated across smooth walls, the fragment shader normalizes it.
    @location(0) worldNormal: vec3f,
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
    // Models are rotations + translations: the model matrix itself transforms normals.
    output.worldNormal = (model * vec4f(normal, 0.0)).xyz;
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
    return normalize(input.worldNormal);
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

// Solids of 'hidden' wireframe nodes: only depth is written (color write mask 0), no shading needed.
@fragment
fn fragmentDepthOnly() -> @location(0) vec4f {
    return vec4f(0.0);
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

// ---------- wireframe ----------

struct LineOutput {
    @builtin(position) position: vec4f,
    @location(0) @interpolate(flat) nodeIndex: u32,
};

// Same transform of vertexMain: lines lie exactly on the solid surfaces, the solids are pushed back by the depth bias
// of their pipelines (SOLID_DEPTH_BIAS in renderer.js).
fn getLineClip(point: vec3f, model: mat4x4f) -> vec4f {
    return uniforms.viewProjection * (model * vec4f(point.xy * uniforms.params.x, point.z, 1.0));
}

@vertex
fn lineVertexMain(
    @builtin(vertex_index) vertexIndex: u32,
    @location(0) start: vec3f,
    @location(1) end: vec3f,
    @location(2) nodeIndex: f32,
) -> LineOutput {
    let node = u32(nodeIndex + 0.5);
    let model = models[node];
    let material = materials[node];

    var clipStart = getLineClip(start, model);
    var clipEnd = getLineClip(end, model);

    // An endpoint at the camera plane or behind it (w <= 0) has no screen position: cut the segment 1px in front of
    // the camera (still closer than the near plane, the rasterizer clips the rest). Both behind: fully clipped anyway.
    let minW = 1.0;
    if (clipStart.w < minW && clipEnd.w > minW) {
        clipStart = mix(clipStart, clipEnd, (minW - clipStart.w) / (clipEnd.w - clipStart.w));
    } else if (clipEnd.w < minW && clipStart.w > minW) {
        clipEnd = mix(clipEnd, clipStart, (minW - clipEnd.w) / (clipStart.w - clipEnd.w));
    }

    // Screen space in device pixels (origin at the center).
    let halfViewport = uniforms.viewport.xy * 0.5;
    let screenStart = clipStart.xy / clipStart.w * halfViewport;
    let screenEnd = clipEnd.xy / clipEnd.w * halfViewport;

    // Segments seen end-on (e.g. vertical edges viewed from the front) collapse to a point: draw a small square.
    let delta = screenEnd - screenStart;
    let deltaLength = length(delta);
    let direction = select(vec2f(1.0, 0.0), delta / deltaLength, deltaLength > 0.0001);
    let normal = vec2f(-direction.y, direction.x);
    let halfWidth = material.line.w * uniforms.viewport.z * 0.5;

    // Two triangles: x = 0 start / 1 end, y = side. Square caps close the joints between segments.
    var corners = array<vec2f, 6>(
        vec2f(0.0, -1.0),
        vec2f(1.0, -1.0),
        vec2f(1.0, 1.0),
        vec2f(0.0, -1.0),
        vec2f(1.0, 1.0),
        vec2f(0.0, 1.0)
    );
    let corner = corners[vertexIndex];
    let isEnd = corner.x > 0.5;
    let clip = select(clipStart, clipEnd, isEnd);
    let along = select(-1.0, 1.0, isEnd);
    let offset = (normal * corner.y + direction * along) * halfWidth;

    var output: LineOutput;
    output.position = vec4f(clip.xy + offset / halfViewport * clip.w, clip.z, clip.w);
    output.nodeIndex = node;
    return output;
}

@fragment
fn lineFragmentMain(input: LineOutput) -> @location(0) vec4f {
    let material = materials[input.nodeIndex];
    let alpha = material.extra.y;
    return vec4f(material.line.rgb * alpha, alpha);
}
`;
