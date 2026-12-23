// 草叶、芦苇：根部暗、叶身黄绿、尖上干枯发黄，薄叶透光。
// 顶点色的 B 是从根 0 到尖 1，A 是每片叶子一个随机数，共用层里的含义不同，取出来以后不再传下去。
#include "engine/shaders/wind.wgsl"
#include "plugins/materials/shaders/lib/finish.wgsl"

struct MaterialParams {
  rootColor: vec3f,
  leafColor: vec3f,
  // 干枯的尖。
  dryColor: vec3f,
  // 干到离尖多远，0 全绿，1 干到根。
  dryAmount: f32,
  // 每片叶子之间深浅差多少。
  pieceRange: f32,
  // 顺着叶脉的细条深浅。
  veinRange: f32,
  roughness: f32,
  translucency: f32,
  grungeTile: f32,
  // 平时的风里叶尖摆多远，米；摆一个来回几秒。
  swayReach: f32,
  swayPeriod: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var grungeMap: texture_2d<f32>;

// 叶脉顺着叶子拉长几倍。
const VEIN_STRETCH = 14.0;

// 根部不动，每片叶子错开着摆。
fn displace(input: DisplaceInput) -> vec3f {
  return windSway(input, input.color.b, input.color.a, material.swayReach, material.swayPeriod);
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  let site = siteOf(input);
  let height = site.part;
  let blade = site.near;
  let grain = sampleAlongGrain(grungeMap, site, m.grungeTile, VEIN_STRETCH);

  var albedo = mix(m.rootColor, m.leafColor, smoothstep(0.0, 0.45, height));
  // 有的叶子干得多，有的只黄一点尖。
  let reach = m.dryAmount * (0.3 + 1.4 * blade);
  let dry = smoothstep(1.0 - reach, 1.15 - 0.4 * reach, height + (grain.g - 0.5) * 0.25);
  albedo = mix(albedo, m.dryColor, dry);
  albedo *= exp2((blade - 0.5) * m.pieceRange + (grain.r - 0.5) * m.veinRange);

  let finish = bareFinish(albedo, m.roughness + 0.25 * dry, 0.0);
  let through = m.translucency * smoothstep(0.05, 0.5, height) * (1.0 - 0.4 * dry);
  return withShading(finishSurface(input, site, finish), SHADING_SUBSURFACE, through);
}
