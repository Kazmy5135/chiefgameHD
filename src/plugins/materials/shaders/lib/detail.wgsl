// 近看才有的细颗粒：按米铺一张小周期的起伏图，只动法线和粗糙度，不动颜色。
// 模型的烘焙贴图一厘米只有一两个像素，毫米级的东西烘不进去，都在这里补。
#include "plugins/materials/shaders/lib/finish.wgsl"
#include "plugins/materials/shaders/lib/traces.wgsl"

struct Detail {
  // 一张多少米，颗粒大小跟着它变。
  tile: f32,
  strength: f32,
  // 凹处比凸处糙多少：湿面上的高光靠它碎开。
  roughness: f32,
}

// 颗粒占一张贴图的几分之几。
const GRAIN_FEATURE = 0.03;

fn applyDetail(finish: Finish, site: Site, traces: Traces, map: texture_2d<f32>, detail: Detail) -> Finish {
  // 一颗缩到一个像素左右就淡掉，再远连采样都省了。
  let seen = 1.0 - smoothstep(0.4, 1.3, site.footprint / (detail.tile * GRAIN_FEATURE));
  if (detail.strength * seen <= 0.0) {
    return finish;
  }
  // 强弱跟着大块斑驳走：有的地方磨平了，有的地方粗，看不出是同一张图在重复。
  let weight = seen * (0.35 + 1.3 * traces.cloud);
  let grain = sampleRelief(map, site, detail.tile);
  var result = applyRelief(finish, grain, detail.strength * weight, 0.0);
  result.roughness += detail.roughness * (0.5 - grain.height) * weight;
  return result;
}
