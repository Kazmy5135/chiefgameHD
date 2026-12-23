// 旧金属：磨亮的本色、氧化发暗的部分、边界处粗糙度的大块变化。
#include "engine/shaders/surface.wgsl"
#include "engine/shaders/noise.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  // 氧化、积锈后的颜色
  agedColor: vec3f,
  // 0 几乎全是氧化层，1 几乎全是本色
  wear: f32,
  // 每米多少块花纹
  scale: f32,
}

@group(2) @binding(0) var<uniform> material: MaterialParams;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let position = input.localPosition * material.scale + input.seed * 37.0;
  let patches = fbmWithSlope(position, 4u);
  // 竖着的水渍
  let streaks = fbm(position * vec3f(5.0, 0.35, 5.0), 3u);
  let fine = fbmWithSlope(position * 9.0, 3u) * detailVisibility(input, 9.0 * material.scale);
  let exposed = smoothstep(-0.25, 0.25, patches.w + streaks * 0.6 + fine.w * 0.4 + material.wear - 0.5);

  var surface = defaultSurface(input);
  surface.albedo = mix(material.agedColor, material.baseColor * (1.0 + fine.w * 0.5), exposed);
  surface.metallic = mix(0.35, 1.0, exposed);
  surface.roughness = clamp(mix(0.85, material.roughness, exposed) + patches.w * 0.25 + fine.w * 0.2, 0.12, 1.0);
  // 高度是 (patches × 0.006 + fine × 0.002) / scale
  surface.normal = applyHeightGradient(input, patches.xyz * 0.006 + fine.xyz * 9.0 * 0.002);
  return surface;
}
