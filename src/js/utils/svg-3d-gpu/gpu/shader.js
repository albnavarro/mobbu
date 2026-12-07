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
 * Shadows (`uniforms.shadow.x` > 0): a depth map rendered from the light (`shadowVertexMain`, orthographic
 * `lightViewProjection`) is sampled with a comparison sampler on a small disk (`getShadowVisibility`). The visibility
 * scales only the direct light (diffuse + highlight): ambient and environment reflections stay, a shadow never turns
 * a surface black.
 *
 * Wireframe: every segment is one instance expanded to a screen space quad (`lineVertexMain`), width in css px, color
 * and opacity from `material.line` / `material.extra.y`.
 *
 * Intersection lines (`material.flags.x` = 1): the solids are drawn once more, writing only their node id and depth
 * without depth bias (`nodeIdFragmentMain`), then a full screen pass (`intersectionFragmentMain`) draws a line where
 * two nodes meet on screen at the same depth.
 *
 * Silhouette lines (`material.flags.y` = 1, same pass, `../docs/SILHOUETTE.md`): a line where a steep surface ends on
 * something farther (background, another node, a part of the same node): the outline of curved walls (taper, bend,
 * curved outlines), that no edge of the mesh follows.
 *
 * Deformation (`deforms`, `../docs/DEFORM.md` §4): bend of the local position and normal before the model matrix
 * (`deformVertex`), in the solids, the shadow pass and the wireframe. A node without deformation (zeros) takes the
 * path without them. JS twin: `deform/point.js`.
 */
export const SVG_3D_SHADER = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.2831853;

struct Uniforms {
    viewProjection: mat4x4f,
    // xyz: direction, w: silhouette lines in the intersection pass (any node): 0 off, otherwise how far (device px) a
    // pixel looks for a silhouette on the background (the whole width of the widest line).
    lightDirection: vec4f,
    params: vec4f,
    // Environment reflected by specular materials (rgb, can exceed 1).
    skyColor: vec4f,
    groundColor: vec4f,
    // Canvas size in device pixels, device pixel ratio, shadow samples per pixel (4 or 16).
    viewport: vec4f,
    // World (css px) -> light clip space, depth 0 = closest to the light.
    lightViewProjection: mat4x4f,
    // strength (0 = no shadows), disk radius (uv), depth bias (light depth units), normal offset (css px)
    shadow: vec4f,
    // Intersection lines: camera near plane (css px), depth scale k (see cssPerspective in mat4.js), depth tolerance
    // (css px), max search distance (device px).
    intersection: vec4f,
};

struct Material {
    // roughness, metalness, specular, opacity
    surface: vec4f,
    // iridescence, wireframe line opacity, cast shadow 0 / 1, receive shadow 0 / 1
    extra: vec4f,
    // wireframe line color rgb, line width (css px)
    line: vec4f,
    // intersection lines 0 / 1, silhouette lines 0 / 1, unused, unused
    flags: vec4f,
};

// Layout of DEFORM_FLOATS in deform/point.js.
struct Deform {
    // origin xy (px, space of the bend owner), unit direction xy; (0, 0) = spherical, radial direction
    bendLine: vec4f,
    // position of the node in the space of the bend owner xyz (px), curvature (rad / px, 0 = no bend)
    bendOffset: vec4f,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read> models: array<mat4x4f>;
@group(0) @binding(2) var<storage, read> materials: array<Material>;
@group(0) @binding(5) var<storage, read> deforms: array<Deform>;

// Main pass only: the shadow pass renders into this texture.
@group(1) @binding(0) var shadowMap: texture_depth_2d;
@group(1) @binding(1) var shadowSampler: sampler_comparison;

struct VertexOutput {
    @builtin(position) position: vec4f,
    // Not normalized: interpolated across smooth walls, the fragment shader normalizes it.
    @location(0) worldNormal: vec3f,
    @location(1) color: vec3f,
    @location(2) worldPosition: vec3f,
    @location(3) @interpolate(flat) nodeIndex: u32,
    @location(4) localPosition: vec3f,
};

// ---------- deformations ----------

// Below this |x| the series of sin(x) / x (MIN_* constants: deform/point.js).
const SINC_EPSILON = 1e-4;
const MIN_BEND_STRETCH = 1e-3;
const MIN_RADIAL_LENGTH = 1e-6;

fn sinc(x: f32) -> f32 {
    if (abs(x) < SINC_EPSILON) {
        return 1.0 - x * x / 6.0;
    }
    return sin(x) / x;
}

struct Deformed {
    position: vec3f,
    // Not normalized (inverse transpose of the jacobian): the fragment shader normalizes it.
    normal: vec3f,
};

/**
 * Bend of a point of the local space of the node (px): in the space of the bend owner (+ offset), the line through the
 * origin across the direction stays still, the rest wraps around a cylinder of radius 1 / curvature; back to the space
 * of the node (- offset). Spherical: only the origin point stays still, the plane wraps around a sphere. The sinc form
 * needs no division by the curvature.
 */
fn deformVertex(position: vec3f, normal: vec3f, node: u32) -> Deformed {
    var result = Deformed(position, normal);
    let deform = deforms[node];

    let curvature = deform.bendOffset.w;
    if (curvature != 0.0) {
        let offset = deform.bendOffset.xyz;
        let origin = deform.bendLine.xy;
        let p = position + offset;
        let relative = p.xy - origin;
        // Spherical (direction (0, 0)): the cylinder along the radial direction, from the origin point.
        let isSpherical = all(deform.bendLine.zw == vec2f(0.0));
        let radial = length(relative);
        let radialDirection = select(vec2f(1.0, 0.0), relative / radial, radial > MIN_RADIAL_LENGTH);
        let direction = select(deform.bendLine.zw, radialDirection, isSpherical);
        let across = vec2f(-direction.y, direction.x);
        let along = dot(relative, direction);
        let side = dot(relative, across);
        let phi = curvature * along;
        let c = cos(phi);
        let s = sin(phi);

        let bentAlong = along * sinc(phi) + p.z * s;
        let bentZ = p.z * c - along * sin(phi * 0.5) * sinc(phi * 0.5);
        result.position = vec3f(origin + direction * bentAlong + across * side, bentZ) - offset;

        // n' = rot(φ) (n.s / (1 + κ z), n.t / tangential stretch, n.z): 1 on a cylinder, (1 + κ z) sinc(φ) on a sphere.
        let n = normal;
        let stretch = max(MIN_BEND_STRETCH, 1.0 + curvature * p.z);
        let tangentialStretch = select(1.0, max(MIN_BEND_STRETCH, stretch * sinc(phi)), isSpherical);
        let normalAlong = dot(n.xy, direction) / stretch;
        let bentNormalAlong = normalAlong * c + n.z * s;
        result.normal = vec3f(
            direction * bentNormalAlong + across * (dot(n.xy, across) / tangentialStretch),
            -normalAlong * s + n.z * c
        );
    }

    return result;
}

@vertex
fn vertexMain(
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) nodeIndex: f32,
) -> VertexOutput {
    let node = u32(nodeIndex + 0.5);
    let model = models[node];
    let local = vec3f(position.xy * uniforms.params.x, position.z);
    let deformed = deformVertex(local, normal, node);
    let world = model * vec4f(deformed.position, 1.0);

    var output: VertexOutput;
    output.position = uniforms.viewProjection * world;
    // Models are rotations + translations: the model matrix itself transforms normals.
    output.worldNormal = (model * vec4f(deformed.normal, 0.0)).xyz;
    output.color = color;
    output.worldPosition = world.xyz;
    output.nodeIndex = node;
    // Not deformed: the iridescent film follows the surface.
    output.localPosition = local;
    return output;
}

// ---------- shadows ----------

// Depth only pass from the light. Nodes that do not cast shadows are moved outside the clip volume.
@vertex
fn shadowVertexMain(
    @location(0) position: vec3f,
    @location(3) nodeIndex: f32,
) -> @builtin(position) vec4f {
    let node = u32(nodeIndex + 0.5);
    if (materials[node].extra.z < 0.5) {
        return vec4f(0.0, 0.0, -2.0, 1.0);
    }

    let local = vec3f(position.xy * uniforms.params.x, position.z);
    let deformed = deformVertex(local, vec3f(0.0, 0.0, 1.0), node);
    let world = models[node] * vec4f(deformed.position, 1.0);
    return uniforms.lightViewProjection * world;
}

const SHADOW_TAPS = 16u;
const SHARP_SHADOW_TAPS = 4.5;
const GOLDEN_ANGLE = 2.39996323;

/**
 * 1 = fully lit, 1 - strength = fully shadowed.
 *
 * - Normal offset: the lookup moves off the surface by about a texel, so a surface does not shadow itself where the
 *   map is coarser than the geometry (walls almost parallel to the light).
 * - Soft edges: Vogel disk of SHADOW_TAPS samples, rotated per pixel (interleaved gradient noise), no banding.
 * - Sharp edges (viewport.w = 4, radius about a texel): 4 samples on a fixed 2x2 pattern, each one bilinear (the
 *   comparison sampler is linear). Same look of the disk at that radius, a quarter of the lookups and no noise.
 * - Surfaces facing away from the light get no direct light anyway: no lookup (also no noise from the disk there).
 * - A receiver beyond the far end of the map (not a caster, e.g. glass) is clamped inside it: shadowed where a caster
 *   is above it, lit elsewhere.
 */
fn getShadowVisibility(
    worldPosition: vec3f,
    normal: vec3f,
    light: vec3f,
    nodeIndex: u32,
    fragCoord: vec2f,
) -> f32 {
    let strength = uniforms.shadow.x;
    if (strength <= 0.0 || materials[nodeIndex].extra.w < 0.5 || dot(normal, light) <= 0.0) {
        return 1.0;
    }

    let clip = uniforms.lightViewProjection * vec4f(worldPosition + normal * uniforms.shadow.w, 1.0);
    let uv = clip.xy * vec2f(0.5, -0.5) + 0.5;
    if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) {
        return 1.0;
    }

    let reference = min(clip.z - uniforms.shadow.z, 0.99999);
    let radius = uniforms.shadow.y;

    if (uniforms.viewport.w < SHARP_SHADOW_TAPS) {
        let halfStep = radius * 0.5;
        let sharp = textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(-halfStep, -halfStep), reference)
            + textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(halfStep, -halfStep), reference)
            + textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(-halfStep, halfStep), reference)
            + textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(halfStep, halfStep), reference);
        return mix(1.0, sharp * 0.25, strength);
    }

    let rotation = TAU * fract(52.9829189 * fract(dot(fragCoord, vec2f(0.06711056, 0.00583715))));

    var lit = 0.0;
    for (var tap = 0u; tap < SHADOW_TAPS; tap++) {
        let tapRadius = sqrt((f32(tap) + 0.5) / f32(SHADOW_TAPS)) * radius;
        let angle = f32(tap) * GOLDEN_ANGLE + rotation;
        let sampleUv = uv + vec2f(cos(angle), sin(angle)) * tapRadius;
        lit += textureSampleCompareLevel(shadowMap, shadowSampler, sampleUv, reference);
    }

    return mix(1.0, lit / f32(SHADOW_TAPS), strength);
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

fn getDiffuseShade(normal: vec3f, light: vec3f, visibility: f32) -> f32 {
    // Normalized on the front face: a matte face looking at the viewer keeps the svg fill color.
    let ambient = uniforms.params.y;
    let diffuse = max(dot(normal, light), 0.0) * visibility;
    let frontDiffuse = max(light.z, 0.001);
    return (ambient + (1.0 - ambient) * diffuse) / (ambient + (1.0 - ambient) * frontDiffuse);
}

// GGX highlight (scaled by the shadow visibility) + environment reflection (Schlick fresnel with roughness).
fn getSpecular(normal: vec3f, view: vec3f, light: vec3f, f0: vec3f, roughness: f32, visibility: f32) -> vec3f {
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

    return highlight * visibility + reflection;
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

fn shadeOpaque(input: VertexOutput) -> vec4f {
    let material = materials[input.nodeIndex];
    let roughness = clamp(material.surface.x, 0.04, 1.0);
    let metalness = material.surface.y;
    let specularWeight = material.surface.z;

    let normal = getWorldNormal(input);
    let light = normalize(uniforms.lightDirection.xyz);
    let base = input.color;
    let visibility = getShadowVisibility(input.worldPosition, normal, light, input.nodeIndex, input.position.xy);

    var color = base * getDiffuseShade(normal, light, visibility) * (1.0 - metalness);

    if (specularWeight > 0.0) {
        let view = getView(input);
        let f0 = mix(vec3f(0.04), base, metalness);
        let tint = getIridescence(input.localPosition, max(dot(normal, view), 0.0), material.extra.x);
        color += specularWeight * tint * getSpecular(normal, view, light, f0, roughness, visibility);
    }

    return vec4f(clamp(color, vec3f(0.0), vec3f(1.0)), 1.0);
}

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
    return shadeOpaque(input);
}

// Solids of 'hidden' wireframe nodes: only depth is written (color write mask 0), no shading needed.
@fragment
fn fragmentDepthOnly() -> @location(0) vec4f {
    return vec4f(0.0);
}

/**
 * Node id pass, only when intersection lines are on: every solid (opaque and 'hidden') writes its node index + 1
 * (0 = background) into a target of its own, with a depth buffer of its own and no depth bias (see sceneDepth).
 */
@fragment
fn nodeIdFragmentMain(input: VertexOutput) -> @location(0) u32 {
    return input.nodeIndex + 1u;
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
    let visibility = getShadowVisibility(input.worldPosition, normal, light, input.nodeIndex, input.position.xy);

    let f0 = mix(vec3f(0.04), base, metalness);
    let edge = pow(1.0 - nDotV, 5.0);
    let bodyAlpha = clamp(mix(opacity, 1.0, edge * 0.85), 0.0, 1.0);
    let iridescence = material.extra.x;
    let tint = getIridescence(input.localPosition, nDotV, iridescence);

    // Iridescence also colors the body at grazing angles, so the film reads even away from reflections.
    let bodyColor = mix(base, base * tint, iridescence * edge);
    let body = bodyColor * getDiffuseShade(normal, light, visibility) * (1.0 - metalness) * bodyAlpha;

    var specular = vec3f(0.0);
    if (specularWeight > 0.0) {
        // Inner surfaces reflect less (light already crossed the front face).
        let innerFactor = select(0.35, 1.0, isFrontPass);
        specular = specularWeight * innerFactor * tint * getSpecular(normal, view, light, f0, roughness, visibility);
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
fn getLineClip(point: vec3f, node: u32, model: mat4x4f) -> vec4f {
    let local = vec3f(point.xy * uniforms.params.x, point.z);
    let deformed = deformVertex(local, vec3f(0.0, 0.0, 1.0), node);
    return uniforms.viewProjection * (model * vec4f(deformed.position, 1.0));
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

    var clipStart = getLineClip(start, node, model);
    var clipEnd = getLineClip(end, node, model);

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

// ---------- intersection lines ----------

// Written by the node id pass (nodeIdFragmentMain), read here (multisampled: one value per sample, as the color target).
@group(0) @binding(3) var nodeIds: texture_multisampled_2d<u32>;

// Depth of the node id pass, not the one of the color pass: there the solids are pushed back by the depth bias
// (renderer.js, SOLID_DEPTH_BIAS) so that the wireframe stays on top, much more on steep surfaces (bevel faces, walls)
// than on the faces looking at the camera. The bias moves the boundary between two nodes that cross at a small angle
// a few px away from the real crossing: out of step with the wireframe (exact), or with no line at all (gaps on the
// bevel faces). Without bias, ids and depths follow the real surfaces (../docs/INTERSECTIONS.md).
@group(0) @binding(4) var sceneDepth: texture_depth_multisampled_2d;

// SAMPLE_COUNT in renderer.js.
const INTERSECTION_SAMPLES = 4;

// Min difference of depth slope (css px of depth per css px on screen, ~1 degree) between the two surfaces: parallel
// surfaces that touch (a layer lying on another one, same plane) only meet along an outline, already drawn by the
// wireframe.
const MIN_CROSSING_SLOPE = 0.02;

// Silhouette: min depth slope of the surface that ends (css px of depth per css px on screen, ~56 degrees from the
// screen): walls seen sideways. Faces looking at the camera end on an outline already drawn by the wireframe.
const MIN_SILHOUETTE_SLOPE = 1.5;

// Silhouette: min depth gap (css px) between the surface that ends and what is visible behind it.
const MIN_SILHOUETTE_GAP = 2.0;

// One triangle covering the screen.
@vertex
fn fullscreenVertexMain(@builtin(vertex_index) vertexIndex: u32) -> @builtin(position) vec4f {
    let corner = vec2f(f32((vertexIndex << 1u) & 2u), f32(vertexIndex & 2u));
    return vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
}

fn clampPixel(pixel: vec2i) -> vec2i {
    return clamp(pixel, vec2i(0), vec2i(textureDimensions(nodeIds)) - 1);
}

fn getNodeId(pixel: vec2i, sampleIndex: i32) -> u32 {
    return textureLoad(nodeIds, clampPixel(pixel), sampleIndex).r;
}

// Distance from the camera plane (css px): inverse of cssPerspective, depth = k * (1 - near / distance).
fn getDistance(pixel: vec2i, sampleIndex: i32) -> f32 {
    let depth = textureLoad(sceneDepth, clampPixel(pixel), sampleIndex);
    return uniforms.intersection.x / max(1.0 - depth / uniforms.intersection.y, 1e-6);
}

/**
 * Line between two neighbour pixels of different nodes? Returns (node that draws the line, node of other), x = 0: no
 * line.
 *
 * Each visible surface is continued one step across the boundary, along its own depth slope (from the pixel on the
 * other side, flat when that pixel belongs to another node). The two solids cut through each other when each one,
 * continued, ends up behind the surface visible there. Where one solid simply covers the other (gap in depth) the
 * one in front, continued, would still be in front: no line. Parallel surfaces (no crossing angle) are skipped too,
 * see MIN_CROSSING_SLOPE.
 */
fn getCrossing(pixel: vec2i, other: vec2i, sampleIndex: i32, idHere: u32, idThere: u32) -> vec2u {
    if (idThere == 0u || idThere == idHere) {
        return vec2u(0u);
    }

    let drawsHere = materials[idHere - 1u].flags.x > 0.5;
    let drawsThere = materials[idThere - 1u].flags.x > 0.5;
    if (!drawsHere && !drawsThere) {
        return vec2u(0u);
    }

    let offset = other - pixel;
    let here = getDistance(pixel, sampleIndex);
    let there = getDistance(other, sampleIndex);
    let behind = pixel - offset;
    let beyond = other + offset;
    let hereSlope = select(0.0, here - getDistance(behind, sampleIndex), getNodeId(behind, sampleIndex) == idHere);
    let thereSlope = select(0.0, there - getDistance(beyond, sampleIndex), getNodeId(beyond, sampleIndex) == idThere);

    // Slopes along the same direction: hereSlope = +slope of the first surface, thereSlope = -slope of the second.
    // Measured over one step (1..reach device px): scaled to css px, so the angle does not depend on the pixel ratio
    // or on the search distance.
    let stepLength = f32(max(abs(offset.x), abs(offset.y))) / uniforms.viewport.z;
    if (abs(hereSlope + thereSlope) < MIN_CROSSING_SLOPE * stepLength) {
        return vec2u(0u);
    }

    let tolerance = uniforms.intersection.z;
    let isHereBehindThere = here + hereSlope >= there - tolerance;
    let isThereBehindHere = there + thereSlope >= here - tolerance;
    if (!isHereBehindThere || !isThereBehindHere) {
        return vec2u(0u);
    }

    // Both draw: the lower id, so the color does not change along the line.
    let lineNode = select(select(idThere, idHere, drawsHere), min(idHere, idThere), drawsHere && drawsThere);
    return vec2u(lineNode, idThere);
}

/**
 * Does the surface at front end between front and back (one step), with back behind it?
 *
 * The surface must be steep (MIN_SILHOUETTE_SLOPE, measured from the pixel before front, same node) and back
 * must be background or clearly farther than the surface continued one step: farther by MIN_SILHOUETTE_GAP and by
 * more than one more step of its own slope, so a smooth surface that just recedes (the depth grows a bit faster at
 * each step) draws no line.
 *
 * near / far: distances of front and back, already read by the caller (far is not used when back is background).
 * The gap is tested first: on a surface that goes on (almost every pair of pixels) nothing else is read.
 */
fn isSilhouette(front: vec2i, back: vec2i, sampleIndex: i32, idFront: u32, idBack: u32, near: f32, far: f32) -> bool {
    if (idBack != 0u && !(far - near > MIN_SILHOUETTE_GAP)) {
        return false;
    }

    let offset = back - front;
    let before = front - offset;
    if (getNodeId(before, sampleIndex) != idFront) {
        return false;
    }

    let slope = near - getDistance(before, sampleIndex);
    let stepLength = f32(max(abs(offset.x), abs(offset.y))) / uniforms.viewport.z;
    if (abs(slope) < MIN_SILHOUETTE_SLOPE * stepLength) {
        return false;
    }

    return idBack == 0u || far - (near + slope) > max(MIN_SILHOUETTE_GAP, abs(slope));
}

/**
 * Silhouette between two neighbour pixels? x = node that draws the line (the surface that ends, 0 = no line), y = 1
 * when that surface is on the side of pixel.
 *
 * here: distance of pixel.
 */
fn getSilhouette(pixel: vec2i, other: vec2i, sampleIndex: i32, idHere: u32, idThere: u32, here: f32) -> vec2u {
    let endsHere = idHere != 0u && materials[idHere - 1u].flags.y >= 0.5;
    let endsThere = idThere != 0u && materials[idThere - 1u].flags.y >= 0.5;
    if (!endsHere && !endsThere) {
        return vec2u(0u);
    }

    var there = 0.0;
    if (idThere != 0u) {
        there = getDistance(other, sampleIndex);
    }

    if (endsHere && isSilhouette(pixel, other, sampleIndex, idHere, idThere, here, there)) {
        return vec2u(idHere, 1u);
    }

    if (endsThere && isSilhouette(other, pixel, sampleIndex, idThere, idHere, there, here)) {
        return vec2u(idThere, 0u);
    }

    return vec2u(0u);
}

/**
 * Every pixel within half the line width from a crossing is covered, sample by sample (antialiasing from the 4
 * samples). Lines thinner than ~1.5 device px are drawn on one side of the boundary only (the node with the higher
 * id), otherwise both sides would make them 2px.
 *
 * Silhouettes (uniforms.lightDirection.w above 0) where no crossing is found: drawn by the surface that ends, the thin
 * ones on its side.
 *
 * Background pixels draw nothing and are skipped at once: they are most of the screen, searching them for the outer
 * half of a line costs more than everything else (SILHOUETTE.md). A silhouette on the background is drawn whole on
 * the side of the solid instead: same width, half a line toward the inside.
 */
@fragment
fn intersectionFragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let pixel = vec2i(position.xy);
    let reach = i32(uniforms.intersection.w);

    let hasSilhouettes = uniforms.lightDirection.w > 0.5;

    // Toward the background the whole width of a silhouette is on this side: a longer search.
    let outerReach = max(reach, i32(uniforms.lightDirection.w));

    var directions = array<vec2i, 4>(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
    var covered = 0.0;
    var lineNode = 0u;

    for (var sampleIndex = 0; sampleIndex < INTERSECTION_SAMPLES; sampleIndex++) {
        let idHere = getNodeId(pixel, sampleIndex);
        if (idHere == 0u) {
            continue;
        }

        var here = 0.0;
        if (hasSilhouettes) {
            here = getDistance(pixel, sampleIndex);
        }

        var isCovered = false;
        for (var distance = 1; distance <= outerReach && !isCovered; distance++) {
            for (var direction = 0; direction < 4 && !isCovered; direction++) {
                let other = pixel + directions[direction] * distance;
                let idThere = getNodeId(other, sampleIndex);

                // Beyond reach only a silhouette on the background is left to find.
                if (distance > reach && idThere != 0u) {
                    continue;
                }

                var crossing = getCrossing(pixel, other, sampleIndex, idHere, idThere);
                var isOnThisSide = idHere > crossing.y;
                var isOnBackground = false;
                if (crossing.x == 0u && hasSilhouettes) {
                    let silhouette = getSilhouette(pixel, other, sampleIndex, idHere, idThere, here);
                    crossing.x = silhouette.x;
                    isOnThisSide = silhouette.y == 1u;
                    isOnBackground = idThere == 0u;
                }

                if (crossing.x == 0u) {
                    continue;
                }

                let halfWidth = materials[crossing.x - 1u].line.w * uniforms.viewport.z * 0.5;
                let isThin = halfWidth < 0.75;
                let isInside = f32(distance) <= max(1.0, round(select(halfWidth, halfWidth * 2.0, isOnBackground)));
                if (isInside && (!isThin || isOnThisSide)) {
                    isCovered = true;
                    if (lineNode == 0u) {
                        lineNode = crossing.x;
                    }
                }
            }
        }

        if (isCovered) {
            covered += 1.0;
        }
    }

    if (lineNode == 0u) {
        discard;
    }

    let material = materials[lineNode - 1u];
    let alpha = material.extra.y * covered / f32(INTERSECTION_SAMPLES);
    return vec4f(material.line.rgb * alpha, alpha);
}
`;
