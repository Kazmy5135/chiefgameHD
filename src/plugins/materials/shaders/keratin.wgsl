// 防烫角质：指甲一样一层压一层，薄边透光，旧层掉渣，靠近关节软处发红。
// check: BAKED=false
// check: BAKED=true
#include "plugins/materials/shaders/layers/wear.wgsl"
#include "plugins/materials/shaders/layers/grime.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  // 生长纹高处、薄边透出来的颜色。
  youngColor: vec3f,
  bandAmount: f32,
  // 薄的地方往浅色走多少。
  thinTint: f32,
  // 掉渣的旧层。
  flakeColor: vec3f,
  flakeAmount: f32,
  jointColor: vec3f,
  jointAmount: f32,
  toneRange: f32,
  roughnessRange: f32,
  reliefTile: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  grungeTile: f32,
  flowTile: f32,
  translucency: f32,
  runsTint: vec3f,
  runsRoughness: f32,
  runsAmount: f32,
  wearColor: vec3f,
  wearRoughness: f32,
  wearAmount: f32,
  grimeColor: vec3f,
  grimeRoughness: f32,
  grimeAmount: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var reliefMap: texture_2d<f32>;
@group(2) @binding(2) var grungeMap: texture_2d<f32>;
@group(2) @binding(3) var flowMap: texture_2d<f32>;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  var site = siteOf(input);
  // 角质的「部位」是薄厚，不是「手常摸」，共用层不该看到它。
  let thin = site.part;
  site.part = 0.0;
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let relief = sampleRelief(reliefMap, site, m.reliefTile);

  // 一圈深一圈浅，薄的地方整个往浅色走。
  let band = m.bandAmount * smoothstep(0.35, 0.85, relief.height + (traces.cloud - 0.5) * 0.3);
  let young = saturate(band + thin * m.thinTint + site.convex * (0.3 + 0.6 * traces.cloud));
  var albedo = mix(m.baseColor, m.youngColor, young) * mottleTone(traces, m.toneRange);
  let joint = m.jointAmount * smoothstep(0.1, 0.9, site.near + (traces.cloud - 0.5) * 0.5) * step(0.01, site.near);
  albedo = mix(albedo, m.jointColor, joint);

  var finish = bareFinish(albedo, m.roughness + mottleRoughness(traces, m.roughnessRange), 0.0);
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);

  let flakeShare = m.flakeAmount * (1.0 + 1.5 * site.convex);
  let flake = coverage(traces.chips, flakeShare, 0.03, m.grungeTile * CHIP_FEATURE, site);
  finish = applyCoat(finish, Coat(m.flakeColor * (0.75 + 0.5 * traces.speckle), 0.86, 0.0), flake * 0.75, 0.2);

  finish = applyRuns(finish, site, traces, Runs(m.runsTint, m.runsRoughness, m.runsAmount, m.flowTile));
  finish = applyWear(finish, site, traces, relief.height, Wear(m.wearColor, m.wearRoughness, 0.0, m.wearAmount));
  finish = applyGrime(finish, site, traces, relief.height, Grime(m.grimeColor, m.grimeRoughness, m.grimeAmount));

  let through = m.translucency * (0.12 + 0.88 * max(thin, joint * 0.6)) * (1.0 - flake * 0.6);
  return withShading(finishSurface(input, site, finish), SHADING_SUBSURFACE, through);
}
