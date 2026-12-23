// 炉膛里的火：一层炭块，缝里最亮，块面结着暗壳；火舌往上舔，深浅一直在慢慢变。
#include "engine/shaders/frame.wgsl"
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/state.wgsl"
#include "plugins/materials/shaders/lib/traces.wgsl"

struct MaterialParams {
  // 从冷到热三档：快灭的、烧着的、最旺的。
  emberColor: vec3f,
  fireColor: vec3f,
  hotColor: vec3f,
  // 最旺处的亮度，尼特。
  luminance: f32,
  // 最冷处比最旺处暗几档。
  contrast: f32,
  // 炭块盖住多少面积。
  crustAmount: f32,
  // 米每秒，火舌往上走的速度。
  riseSpeed: f32,
  grungeTile: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var grungeMap: texture_2d<f32>;

// 火舌比炭块的斑驳小几倍。
const LICK_SCALE = 0.45;
const COAL_SCALE = 0.3;
const COAL_LEFT = 0.12;

fn risen(site: Site, distance: f32) -> Site {
  var result = site;
  result.position -= site.up * distance;
  return result;
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  let site = siteOf(input);
  let rise = frame.time * m.riseSpeed;
  let bed = sampleSolid(grungeMap, risen(site, rise * 0.15), m.grungeTile);
  let lick = sampleSolid(grungeMap, risen(site, rise), m.grungeTile * LICK_SCALE);
  let coal = sampleSolid(grungeMap, site, m.grungeTile * COAL_SCALE);

  // 靠着炉壁和栅条的地方缺气，烧得冷。
  let heat = saturate(0.5 + (bed.r - 0.5) * 0.8 + (lick.g - 0.5) * 0.6 - 0.4 * (1.0 - site.openness));
  var color = mix(m.emberColor, m.fireColor, smoothstep(0.1, 0.5, heat));
  color = mix(color, m.hotColor, smoothstep(0.6, 0.95, heat));
  let crust = coverage(coal.g, m.crustAmount * (1.4 - 0.8 * heat), 0.3, m.grungeTile * COAL_SCALE * CLOUD_FEATURE, site);

  var finish = bareFinish(vec3f(0.02), 0.95, 0.0);
  finish.emissive = color * m.luminance * exp2((heat - 1.0) * m.contrast) * mix(1.0, COAL_LEFT, crust) * glowState(input);
  return finishSurface(input, site, finish);
}
