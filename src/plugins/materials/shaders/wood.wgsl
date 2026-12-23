// 焦木板：沿 UV 的 u 方向走的木纹、裂缝，每块板颜色不同。
#include "engine/shaders/surface.wgsl"
#include "engine/shaders/noise.wgsl"

struct MaterialParams {
  lightColor: vec3f,
  roughness: f32,
  darkColor: vec3f,
}

@group(2) @binding(0) var<uniform> material: MaterialParams;

// uv（米）到图案空间的缩放：木纹沿 u 拉长
const PATTERN = vec2f(0.9, 14.0);
const GRAIN = vec2f(2.0, 2.2);
const CRACK = vec2f(0.7, 0.9);
const CRACK_WIDTH = 0.08;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let along = vec3f(input.uv * PATTERN, input.seed * 91.0);
  let visibility = detailVisibility(input, 20.0);
  let warp = fbm(along * vec3f(1.0, 0.15, 1.0), 3u);
  let grain = fbmWithSlope(along * vec3f(GRAIN, 1.0) + warp * 1.6, 4u) * mix(0.3, 1.0, visibility);
  let line = fbmWithSlope(along * vec3f(CRACK, 1.0) + 13.0, 3u);
  let depth = saturate(1.0 - abs(line.w) / CRACK_WIDTH);
  let cracks = depth * depth * (3.0 - 2.0 * depth) * visibility;
  let crackSlope = -sign(line.w) / CRACK_WIDTH * 6.0 * depth * (1.0 - depth) * visibility;

  var surface = defaultSurface(input);
  let tone = saturate(0.5 + grain.w * 0.9 + (input.seed - 0.5) * 0.45);
  surface.albedo = mix(material.darkColor, material.lightColor, tone) * (1.0 - cracks * 0.6);
  surface.roughness = clamp(material.roughness + grain.w * 0.2, 0.3, 1.0);
  surface.occlusion = 1.0 - cracks * 0.5;
  // 高度是 grain × 0.0025 - cracks × 0.003；warp 变化慢，它的导数略去
  let gradient = grain.xy * GRAIN * 0.0025 - line.xy * CRACK * crackSlope * 0.003;
  surface.normal = applyHeightGradientUv(input, gradient * PATTERN);
  return surface;
}
