// 云的平铺噪声体，只在启动时跑一次。r 大块的云团，g、b 越来越碎的絮，都是 0–1，越大越实。
#include "engine/shaders/tiling_noise.wgsl"

const CELLS = 4.0;

@group(1) @binding(0) var output: texture_storage_3d<rgba8unorm, write>;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) voxel: vec3u) {
  let position = (vec3f(voxel) + 0.5) / vec3f(textureDimensions(output)) * CELLS;
  let puffs = billow(position, 1.0, 7.0);
  let swell = 0.5 + 0.9 * (tilingGradientNoise(position, CELLS, 3.0) + 0.5 * tilingGradientNoise(position * 2.0, CELLS * 2.0, 5.0));
  // 细胞噪声给出一团团的鼓包，梯度噪声让大小不均匀
  let shape = saturate(mix(swell, puffs, 0.55));
  textureStore(output, voxel, vec4f(shape, billow(position, 2.0, 13.0), billow(position, 4.0, 29.0), 1.0));
}

// 三层鼓包，frequency 是基频的几倍
fn billow(position: vec3f, frequency: f32, salt: f32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.571;
  var scale = frequency;
  for (var i = 0u; i < 3u; i++) {
    sum += amplitude * (1.0 - tilingCellular(position * scale, CELLS * scale, salt));
    amplitude *= 0.5;
    scale *= 2.0;
  }
  return sum;
}
