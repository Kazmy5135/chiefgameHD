// 焦木板：沿 UV 的 u 方向走的木纹、裂缝，每块板颜色不同。
#include "engine/shaders/surface.wgsl"
#include "engine/shaders/noise.wgsl"

struct MaterialParams {
  lightColor: vec3f,
  roughness: f32,
  darkColor: vec3f,
}

@group(2) @binding(0) var<uniform> material: MaterialParams;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let along = vec3f(input.uv * vec2f(0.9, 14.0), input.seed * 91.0);
  let warp = fbm(along * vec3f(1.0, 0.15, 1.0), 3u);
  let visibility = detailVisibility(input, 20.0);
  let grain = fbm(along * vec3f(2.0, 2.2, 1.0) + warp * 1.6, 4u) * mix(0.3, 1.0, visibility);
  let cracks = smoothstep(0.08, 0.0, abs(fbm(along * vec3f(0.7, 0.9, 1.0) + 13.0, 3u))) * visibility;

  var surface = defaultSurface(input);
  let tone = saturate(0.5 + grain * 0.9 + (input.seed - 0.5) * 0.45);
  surface.albedo = mix(material.darkColor, material.lightColor, tone) * (1.0 - cracks * 0.6);
  surface.roughness = clamp(material.roughness + grain * 0.2, 0.3, 1.0);
  surface.occlusion = 1.0 - cracks * 0.5;
  surface.normal = applyHeight(input, grain * 0.0025 - cracks * 0.003);
  return surface;
}
