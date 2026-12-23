// 岁月留下的痕迹：通用脏污噪声加顺重力的流痕。每个像素读一次，各层共用。
#include "plugins/materials/shaders/lib/patterns.wgsl"

struct Traces {
  // 以下六项拉平过直方图，能直接喂给 coverage()。
  blotch: f32,
  cloud: f32,
  // 细颗粒，几毫米一粒。
  speckle: f32,
  chips: f32,
  // 云状噪声缩小几倍，厘米一块：贴着边缝长的东西用它，大小物件都合适。
  crumbs: f32,
  runs: f32,
  fineRuns: f32,
  // 强度，大部分地方是 0。
  scratches: f32,
  brushed: f32,
}

// 细节那一次采样缩小到几分之几，和它把大图案的边缘搅碎多少。
const FINE_SCALE = 0.17;
const FRAY = 0.22;

// 图案里最小的可辨特征占一张贴图的几分之几，给 coverage() 判断该不该淡出。
const CLOUD_FEATURE = 0.02;
const CHIP_FEATURE = 0.02;
const RUN_FEATURE = 0.01;

fn readTraces(
  site: Site,
  grungeMap: texture_2d<f32>,
  flowMap: texture_2d<f32>,
  grungeTile: f32,
  flowTile: f32,
) -> Traces {
  return tracesFrom(site, sampleSolid(grungeMap, site, grungeTile), grungeMap, flowMap, grungeTile, flowTile);
}

// 大块斑驳由调用方取好；其余几次采样各种料都一样。
fn tracesFrom(
  site: Site,
  grunge: vec4f,
  grungeMap: texture_2d<f32>,
  flowMap: texture_2d<f32>,
  grungeTile: f32,
  flowTile: f32,
) -> Traces {
  let downhill = sampleDownhill(flowMap, site, flowTile);
  let along = sampleAlongUv(flowMap, site, flowTile * 0.5);
  // 同一张图缩小几倍再读一次：给大块图案的边缘补上毫米级的碎边，近看才不像剪纸。
  let fine = sampleSolid(grungeMap, site, grungeTile * FINE_SCALE);
  let fray = (fine.g - 0.5) * FRAY;
  return Traces(
    grunge.r, saturate(grunge.g + fray), fine.b, saturate(grunge.a + fray), fine.g,
    // 流痕细，碎边给足了会断成一截截虚线。
    saturate(downhill.r + 0.25 * fray), downhill.g,
    along.b * (0.4 + fine.r), along.a,
  );
}

// 流痕成簇：有的地方一道挨一道，有的地方整片没有。平均覆盖率不变。
fn clustered(traces: Traces, amount: f32) -> f32 {
  return amount * 3.0 * traces.blotch * traces.blotch;
}

// 大块的深浅和粗糙度变化，防止整面一个样。平均值不变。
fn mottleTone(traces: Traces, range: f32) -> f32 {
  return exp2(((traces.blotch - 0.5) + 0.5 * (traces.cloud - 0.5)) * range);
}

fn mottleRoughness(traces: Traces, range: f32) -> f32 {
  return ((traces.blotch - 0.5) * 0.7 + (traces.cloud - 0.5) * 0.5) * range;
}
