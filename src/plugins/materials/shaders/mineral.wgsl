// 石头、淤泥、焦油、橡胶：一整块料，没有金属，靠起伏、斑驳和局部的油亮区分。
// check: BAKED=false
// check: BAKED=true
#include "plugins/materials/shaders/layers/wear.wgsl"
#include "plugins/materials/shaders/layers/grime.wgsl"
#include "plugins/materials/shaders/lib/detail.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  // 第二种颜色，成片地混在里面。
  patchColor: vec3f,
  patchAmount: f32,
  pieceRange: f32,
  // 局部油亮、返潮。
  glossRoughness: f32,
  glossAmount: f32,
  toneRange: f32,
  roughnessRange: f32,
  reliefTile: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  // 模型烘的遮蔽吃进多少。砌起来的石头缝多，全吃就成了一圈圈描边。
  seamDepth: f32,
  grungeTile: f32,
  flowTile: f32,
  runsTint: vec3f,
  runsRoughness: f32,
  runsAmount: f32,
  // 崩口露出来的新茬。
  wearColor: vec3f,
  wearRoughness: f32,
  wearAmount: f32,
  // 贴着水线的黏垢。
  slimeColor: vec3f,
  slimeRoughness: f32,
  slimeAmount: f32,
  grimeColor: vec3f,
  grimeRoughness: f32,
  grimeAmount: f32,
  dustColor: vec3f,
  dustAmount: f32,
  // 近看的细颗粒，见 lib/detail.wgsl。
  detailTile: f32,
  detailStrength: f32,
  detailRoughness: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var reliefMap: texture_2d<f32>;
@group(2) @binding(2) var grungeMap: texture_2d<f32>;
@group(2) @binding(3) var flowMap: texture_2d<f32>;
@group(2) @binding(4) var detailMap: texture_2d<f32>;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  var site = siteOf(input);
  // B 是每块石头的随机数，A 是离水线多近，共用层里的含义不同，取出来以后清零。
  let piece = site.piece;
  let waterline = site.waterline;
  site.part = 0.0;
  site.near = 0.0;
  site.openness = mix(1.0, site.openness, m.seamDepth);
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let relief = sampleRelief(reliefMap, site, m.reliefTile);
  let height = relief.height;

  let patches = coverage(traces.blotch, m.patchAmount, 0.2, m.grungeTile * 0.1, site);
  var albedo = mix(m.baseColor, m.patchColor, patches) * mottleTone(traces, m.toneRange);
  albedo *= exp2((piece - 0.45) * m.pieceRange) * (0.82 + 0.36 * height);
  var finish = bareFinish(albedo, m.roughness + mottleRoughness(traces, m.roughnessRange), 0.0);
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);
  finish = applyDetail(finish, site, traces, detailMap, Detail(m.detailTile, m.detailStrength, m.detailRoughness));

  // 潮气聚在低处，油亮的地方颗粒感也弱。
  let pooled = saturate(traces.cloud * 0.6 + (1.0 - height) * 0.4);
  let gloss = coverage(pooled, m.glossAmount, 0.18, m.grungeTile * CLOUD_FEATURE, site);
  finish.roughness = mix(finish.roughness, m.glossRoughness, gloss);
  finish.slopeVariance *= 1.0 - 0.7 * gloss;

  finish = applyRuns(finish, site, traces, Runs(m.runsTint, m.runsRoughness, m.runsAmount, m.flowTile));
  finish = applyWear(finish, site, traces, height, Wear(m.wearColor, m.wearRoughness, 0.0, m.wearAmount));
  finish = applyGrime(finish, site, traces, height, Grime(m.grimeColor, m.grimeRoughness, m.grimeAmount));
  finish = applyDust(finish, site, traces, m.dustColor, m.dustAmount);
  let slime = m.slimeAmount * smoothstep(0.15, 0.8, waterline + (traces.cloud - 0.5) * 0.5) * step(0.01, waterline);
  finish = applyCoat(finish, Coat(m.slimeColor * (0.6 + 0.8 * traces.fineRuns), m.slimeRoughness, 0.0), slime, 0.3);
  return finishSurface(input, site, finish);
}
