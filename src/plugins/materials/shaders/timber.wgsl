// 焦木：烧过、泡过、踩过的木料。从里到外：木头 → 泡白 → 烧焦 → 踩亮 → 钉锈 → 焦油和脏。
// check: BAKED=false
// check: BAKED=true
#include "plugins/materials/shaders/layers/wear.wgsl"
#include "plugins/materials/shaders/layers/grime.wgsl"
#include "plugins/materials/shaders/lib/detail.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  // 软木槽里的深色。
  grainColor: vec3f,
  grainAmount: f32,
  // 雨水泡久了发灰。
  bleachColor: vec3f,
  bleachAmount: f32,
  charColor: vec3f,
  charAmount: f32,
  // 钉子周围的黑蓝色。
  nailColor: vec3f,
  // 每块料之间深浅差多少。
  pieceRange: f32,
  toneRange: f32,
  roughnessRange: f32,
  reliefTile: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  grungeTile: f32,
  flowTile: f32,
  runsTint: vec3f,
  runsAmount: f32,
  wearColor: vec3f,
  wearRoughness: f32,
  wearAmount: f32,
  tarColor: vec3f,
  tarRoughness: f32,
  tarAmount: f32,
  dustColor: vec3f,
  dustAmount: f32,
  // 近看的木纤维：同一张木纹缩小了再铺一遍，见 lib/detail.wgsl。
  detailTile: f32,
  detailStrength: f32,
  detailRoughness: f32,
}
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var reliefMap: texture_2d<f32>;
@group(2) @binding(2) var grungeMap: texture_2d<f32>;
@group(2) @binding(3) var flowMap: texture_2d<f32>;

// 斑驳顺木纹拉长几倍。
const GRAIN_STRETCH = 4.0;

// 炭面龟裂成一块块，块面反一点光，裂缝全黑。
fn applyChar(finish: Finish, site: Site, traces: Traces, height: f32) -> Finish {
  let share = min(0.95, material.charAmount * (1.0 + 1.6 * site.convex));
  let signal = saturate(traces.blotch * 0.65 + traces.cloud * 0.25 + traces.chips * 0.1);
  let burnt = coverage(signal, share, 0.16, material.grungeTile * 0.1, site);
  let block = 0.55 + 0.9 * traces.chips * smoothstep(0.15, 0.6, height);
  return applyCoat(finish, Coat(material.charColor * block, 0.62 + 0.3 * traces.speckle, 0.0), burnt * 0.92, 0.0);
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  var site = siteOf(input);
  // 木头的 B 通道是每块料的随机数，不是「手常摸」，共用层不该看到它。
  let piece = site.piece;
  site.part = 0.0;
  // 每块料各取一段花纹，斑驳顺着自己的木纹拉长，不会连成一片横穿几块板。
  site.shift += fract(piece * vec2f(17.3, 41.9));
  let grunge = sampleAlongGrain(grungeMap, site, m.grungeTile, GRAIN_STRETCH);
  let traces = tracesFrom(site, grunge, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let relief = sampleRelief(reliefMap, site, m.reliefTile);
  let height = relief.height;

  let grain = m.grainAmount * (1.0 - smoothstep(0.35, 0.8, height));
  var albedo = mix(m.baseColor, m.grainColor, grain) * mottleTone(traces, m.toneRange);
  albedo *= exp2((piece - 0.45) * m.pieceRange);
  let bleached = m.bleachAmount * smoothstep(0.2, 0.9, facingUp(site) * 0.5 + traces.cloud * 0.6) * (1.0 - 0.6 * grain);
  albedo = mix(albedo, m.bleachColor, bleached);

  var finish = bareFinish(albedo, m.roughness + mottleRoughness(traces, m.roughnessRange), 0.0);
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);
  finish = applyDetail(finish, site, traces, reliefMap, Detail(m.detailTile, m.detailStrength, m.detailRoughness));
  finish = applyChar(finish, site, traces, height);
  finish = applyRuns(finish, site, traces, Runs(m.runsTint, -0.05, m.runsAmount, m.flowTile));
  finish = applyWear(finish, site, traces, height, Wear(m.wearColor, m.wearRoughness, 0.0, m.wearAmount));
  let nail = smoothstep(0.2, 0.9, site.near + (traces.cloud - 0.5) * 0.4) * step(0.01, site.near);
  finish = applyCoat(finish, Coat(m.nailColor, finish.roughness, 0.0), nail * 0.8, 0.0);
  finish = applyGrime(finish, site, traces, height, Grime(m.tarColor, m.tarRoughness, m.tarAmount));
  finish = applyDust(finish, site, traces, m.dustColor, m.dustAmount);
  return finishSurface(input, site, finish);
}
