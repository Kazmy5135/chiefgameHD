// 旧金属：铸铁、铜板、黄铜、铁皮、搪瓷都是它，差别全在参数。
// 从里到外：板材 → 漆 → 锈 → 水渍 → 磨亮 → 黑垢或机油 → 落灰 → 烧红。
// check: BAKED=false
// check: BAKED=true
#include "plugins/materials/shaders/layers/wear.wgsl"
#include "plugins/materials/shaders/layers/oxide.wgsl"
#include "plugins/materials/shaders/layers/paint.wgsl"
#include "plugins/materials/shaders/layers/grime.wgsl"
#include "plugins/materials/shaders/layers/heat.wgsl"
#include "plugins/materials/shaders/lib/seepage.wgsl"
#include "plugins/materials/shaders/lib/detail.wgsl"
#include "plugins/materials/shaders/lib/state.wgsl"

struct MaterialParams {
  baseColor: vec3f,
  roughness: f32,
  metallic: f32,
  toneRange: f32,
  roughnessRange: f32,
  reliefTile: f32,
  reliefStrength: f32,
  cavityDepth: f32,
  grungeTile: f32,
  flowTile: f32,
  paintColor: vec3f,
  paintRoughness: f32,
  // 漆和搪瓷 0，金属自己的氧化皮接近 1。
  paintMetallic: f32,
  paintEdge: f32,
  paintAmount: f32,
  oxideCrust: vec3f,
  oxideBloom: vec3f,
  oxideAmount: f32,
  oxideRunsAmount: f32,
  oxideCling: f32,
  oxideEdge: f32,
  oxideThin: f32,
  oxideSeep: f32,
  runsTint: vec3f,
  runsRoughness: f32,
  runsAmount: f32,
  wearColor: vec3f,
  wearRoughness: f32,
  wearAmount: f32,
  grimeColor: vec3f,
  grimeRoughness: f32,
  grimeAmount: f32,
  dustColor: vec3f,
  dustAmount: f32,
  heatColor: vec3f,
  heatLuminance: f32,
  heatAmount: f32,
  // 拼起来的板子一块一个样的程度。大于 0 时 B 通道是每块板的随机数（0 干净，1 锈重），不再是「常摸」。
  pieceAmount: f32,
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

// 这块板比平均旧多少，-1 到 1。顺带把花纹错开，锈斑才不会连着跨过板缝。
fn pieceAge(site: ptr<function, Site>, amount: f32) -> f32 {
  if (amount <= 0.0) {
    return 0.0;
  }
  let piece = (*site).piece;
  (*site).part = 0.0;
  (*site).shift += fract(piece * vec2f(17.3, 41.9));
  return amount * (2.0 * piece - 1.0);
}

// 旧的板略往锈色偏。差别主要靠锈斑多少，整块染色一重，俯瞰就成了棋盘。
fn pieceTone(color: vec3f, rust: vec3f, aged: f32) -> vec3f {
  return mix(color, rust, 0.15 * max(aged, 0.0)) * exp2(-0.15 * aged);
}

fn evaluateSurface(input: SurfaceInput) -> Surface {
  let m = material;
  var site = siteOf(input);
  let aged = pieceAge(&site, m.pieceAmount);
  let traces = readTraces(site, grungeMap, flowMap, m.grungeTile, m.flowTile);
  let relief = sampleRelief(reliefMap, site, m.reliefTile);
  let height = relief.height;
  let seep = seepageAbove(input, site, m.oxideSeep);

  var finish = bareFinish(
    m.baseColor * mottleTone(traces, m.toneRange),
    m.roughness + mottleRoughness(traces, m.roughnessRange),
    m.metallic,
  );
  finish = applyRelief(finish, relief, m.reliefStrength, m.cavityDepth);
  finish = applyPaint(
    finish, site, traces,
    Paint(pieceTone(m.paintColor, m.oxideBloom, aged), m.paintRoughness, m.paintMetallic, m.paintEdge, m.paintAmount, m.grungeTile),
  );
  finish = applyDetail(finish, site, traces, detailMap, Detail(m.detailTile, m.detailStrength, m.detailRoughness));
  finish = applyOxide(
    finish, site, traces, height,
    Oxide(m.oxideCrust, m.oxideBloom, m.oxideAmount * (1.0 + 0.85 * aged), m.oxideRunsAmount, seep, m.oxideCling, m.oxideEdge, m.oxideThin, m.grungeTile),
  );
  finish = applyRuns(finish, site, traces, Runs(m.runsTint, m.runsRoughness, m.runsAmount, m.flowTile));
  finish = applyWear(finish, site, traces, height, Wear(m.wearColor, m.wearRoughness, 1.0, m.wearAmount));
  finish = applyGrime(finish, site, traces, height, Grime(m.grimeColor, m.grimeRoughness, m.grimeAmount));
  finish = applyDust(finish, site, traces, m.dustColor, m.dustAmount);
  finish = applyHeat(finish, site, traces, height, Heat(m.heatColor, m.heatLuminance, heatState(input, m.heatAmount)));
  return finishSurface(input, site, finish);
}
