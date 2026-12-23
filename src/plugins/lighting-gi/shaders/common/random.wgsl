// 给定整数种子的 0–1 随机数。同样的种子每次结果一样，截图才能重现。
#include "engine/shaders/noise.wgsl"

fn random3(seed: vec3u) -> vec3f {
  return vec3f(hash3u(seed) >> vec3u(8u)) * (1.0 / 16777216.0);
}

// 每像素一个二维低差异序列：帧与帧之间均匀铺开，像素之间错开。stream 区分同一帧里的不同用途
fn pixelSequence(pixel: vec2u, index: u32, stream: u32) -> vec2f {
  let offset = random3(vec3u(pixel, stream)).xy;
  return fract(offset + f32(index % 4096u) * vec2f(0.7548776662, 0.5698402910));
}
