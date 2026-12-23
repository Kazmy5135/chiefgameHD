// 首尾相接的噪声，烘平铺贴图用。period 是几格一循环，salt 换一套随机数。
#include "engine/shaders/noise.wgsl"

fn wrapCell(cell: vec3f, period: f32) -> vec3f {
  return cell - floor(cell / period) * period;
}

// 约 -1 到 1
fn tilingGradientNoise(position: vec3f, period: f32, salt: f32) -> f32 {
  let cell = floor(position);
  let f = position - cell;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var sum = 0.0;
  for (var i = 0u; i < 8u; i++) {
    let corner = vec3f(f32(i & 1u), f32((i >> 1u) & 1u), f32(i >> 2u));
    let weight = mix(1.0 - u, u, corner);
    let seedCell = wrapCell(cell + corner, period) + vec3f(salt, 0.0, 0.0);
    sum += gradientAt(seedCell, f - corner) * weight.x * weight.y * weight.z;
  }
  return sum;
}

// 到最近细胞中心的距离，0 到约 1
fn tilingCellular(position: vec3f, period: f32, salt: f32) -> f32 {
  let cell = floor(position);
  var nearest = 8.0;
  for (var i = 0; i < 27; i++) {
    let neighbor = cell + vec3f(f32(i % 3), f32((i / 3) % 3), f32(i / 9)) - 1.0;
    let delta = neighbor + cellNoise(wrapCell(neighbor, period) + vec3f(salt, 0.0, 0.0)) - position;
    nearest = min(nearest, dot(delta, delta));
  }
  return sqrt(nearest);
}
