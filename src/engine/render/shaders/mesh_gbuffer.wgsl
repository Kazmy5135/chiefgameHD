// 不透明物写 GBuffer。布局见 docs/ARCHITECTURE.md 第 6 节。
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=true
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false
// check: SURFACE_MODEL=plugins/materials/shaders/foliage.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false DISPLACED=true
// check: SURFACE_MODEL=engine/render/materials/shaders/standard.wgsl SHADOW_SAMPLES=4 ALPHA_MASK=false SEE_THROUGH=true
#include "engine/render/shaders/mesh_vertex.wgsl"
#include "engine/shaders/octahedral.wgsl"
#include SURFACE_MODEL
#include SURFACE_WEATHER
#if SEE_THROUGH
#include "engine/render/shaders/see_through.wgsl"
#endif

struct GBufferOutput {
  @location(0) albedo: vec4f,
  @location(1) normal: vec2f,
  @location(2) material: vec4f,
  @location(3) motion: vec2f,
  @location(4) emissive: vec4f,
}

@vertex
fn vertexMain(vertex: MeshAttributes) -> MeshVarying {
  return transformMesh(vertex);
}

@fragment
fn fragmentMain(in: MeshVarying, @builtin(front_facing) isFront: bool) -> GBufferOutput {
#if SEE_THROUGH
  if (isSeenThrough(in.worldPosition, in.position.xy, (in.flags & INSTANCE_YIELDING) != 0u)) {
    discard;
  }
#endif
  let input = surfaceInput(in, isFront);
  let dry = evaluateSurface(input);
  let surface = applyWeather(dry, input);
#if ALPHA_MASK
  if (surface.opacity < 0.5) {
    discard;
  }
#endif
  let current = uvFromClip(in.currentClip.xy / in.currentClip.z);
  let previous = uvFromClip(in.previousClip.xy / in.previousClip.z);

  var out: GBufferOutput;
  out.albedo = vec4f(surface.albedo, surface.occlusion);
  out.normal = octahedralEncode(surface.normal);
  out.material = vec4f(
    filteredRoughness(surface.normal, surface.roughness),
    surface.metallic,
    surface.param,
    f32(surface.shadingModel) / 255.0,
  );
  out.motion = current - previous;
  out.emissive = vec4f(surface.emissive * frame.exposure, 1.0);
  return out;
}

// 一个像素里法线变化越大越粗糙，避免远处高光闪烁
fn filteredRoughness(normal: vec3f, roughness: f32) -> f32 {
  let dx = dpdx(normal);
  let dy = dpdy(normal);
  let variance = 0.25 * (dot(dx, dx) + dot(dy, dy));
  let alpha = roughness * roughness;
  return sqrt(sqrt(saturate(alpha * alpha + min(2.0 * variance, 0.18))));
}
