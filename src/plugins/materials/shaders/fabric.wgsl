// 衣服：皮、粗布、针织。织纹或皮纹是一张起伏图，磨旧处褪色发亮，褶子和缝线边积灰。
// 有绒毛的按布料着色；绒毛为 0 就是皮革，照常反光，也留得住水膜。
// check: BAKED=false
// check: BAKED=true
#include "plugins/materials/shaders/lib/detail.wgsl"
#include "plugins/materials/shaders/layers/grime.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  // 常磨的地方褪成的颜色。
  fadedColor: vec3f,
  fadedRoughness: f32,
  fadedAmount: f32,
  // 洗不掉的旧渍。
  stainColor: vec3f,
  stainAmount: f32,
  toneRange: f32,
  roughnessRange: f32,
  reliefTile: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  detailTile: f32,
  detailStrength: f32,
  detailRoughness: f32,
  fuzz: f32,
  grungeTile: f32,
  flowTile: f32,
  grimeColor: vec3f,
  grimeRoughness: f32,
  grimeAmount: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var reliefMap: texture_2d<f32>;
@group(2) @binding(2) var grungeMap: texture_2d<f32>;
@group(2) @binding(3) var flowMap: texture_2d<f32>;
@group(2) @binding(4) var detailMap: texture_2d<f32>;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  let site = siteOf(input);
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let relief = sampleRelief(reliefMap, site, m.reliefTile);

  // 纱线之间、皮纹沟里见不着光，颜色也深。
  let sunk = m.cavityDepth * (1.0 - smoothstep(0.0, 0.6, relief.height));
  var albedo = m.baseColor * mottleTone(traces, m.toneRange) * (1.0 - 0.5 * sunk);
  let stain = m.stainAmount * smoothstep(0.55, 0.85, traces.blotch) * (0.5 + 0.5 * traces.cloud);
  albedo = mix(albedo, m.stainColor, stain);
  var finish = bareFinish(albedo, m.roughness + mottleRoughness(traces, m.roughnessRange), 0.0);
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);
  finish = applyDetail(finish, site, traces, detailMap, Detail(m.detailTile, m.detailStrength, m.detailRoughness));

  // 磨旧从高处开始：凸边、肘膝，和纹路的顶。
  let ragged = (traces.cloud - 0.5) * 0.6 + (relief.height - 0.5) * 0.5;
  let rubbed = max(smoothstep(0.35, 0.9, site.convex + ragged), smoothstep(0.2, 1.0, site.part + ragged * 0.6))
    * smoothstep(0.0, 0.1, max(site.convex, site.part));
  finish = applyCoat(finish, Coat(m.fadedColor, m.fadedRoughness, 0.0), rubbed * m.fadedAmount, 0.2);
  finish = applyGrime(finish, site, traces, relief.height, Grime(m.grimeColor, m.grimeRoughness, m.grimeAmount));

  let surface = finishSurface(input, site, finish);
  if (m.fuzz <= 0.0) {
    return surface;
  }
  return withShading(surface, SHADING_CLOTH, m.fuzz);
}
