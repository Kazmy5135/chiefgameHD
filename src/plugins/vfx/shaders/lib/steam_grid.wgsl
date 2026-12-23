// 相机周围一块世界对齐的粗网格，存着粒子汽有多浓。
// 有了它，汽柱背光的一侧才会暗，雾和光柱才知道那里有汽。
#include "engine/shaders/frame.wgsl"
#include "plugins/vfx/shaders/lib/steam_cells.wgsl"

@group(1) @binding(64) var steamDensity: texture_3d<f32>;

// x 消光系数，y 散射系数，1/米；网格外是 0
fn sampleSteam(position: vec3f) -> vec2f {
  let uvw = (position - steamGrid.origin) / (steamGrid.cellSize * steamGrid.size);
  if (any(uvw < vec3f(0.0)) || any(uvw > vec3f(1.0))) {
    return vec2f(0.0);
  }
  return textureSampleLevel(steamDensity, linearClamp, uvw, 0.0).rg;
}

// 从 start 米外起，朝光源方向穿过多厚的汽；步子越走越大
fn steamOpticalDepth(position: vec3f, direction: vec3f, start: f32) -> f32 {
  var sum = 0.0;
  var distance = start;
  var stride = steamGrid.cellSize;
  for (var i = 0u; i < 6u; i++) {
    sum += sampleSteam(position + direction * (distance + stride * 0.5)).x * stride;
    distance += stride;
    stride *= 1.5;
  }
  return sum;
}
