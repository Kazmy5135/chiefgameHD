// 汽和雾共用的散射近似。
#include "engine/shaders/math.wgsl"

// 单次散射的相函数，除以各向同性的值：1 表示和均匀散射一样亮。
// cosine 是光行进的方向和射向眼睛的方向之间的夹角余弦，1 为正对着光看
fn relativePhase(cosine: f32, anisotropy: f32) -> f32 {
  let g = anisotropy;
  let base = 1.0 + g * g - 2.0 * g * cosine;
  return (1.0 - g * g) / (base * sqrt(base));
}

// 水汽几乎不吸收光，多次散射后既更均匀也更能透过来。
// 用三层近似（Wrenninge）：每多散射一轮，剩下的能量、消光、方向性各打折
fn multipleScattering(opticalDepth: f32, cosine: f32, anisotropy: f32) -> f32 {
  var sum = 0.0;
  var energy = 0.55;
  var extinction = 1.0;
  var direction = anisotropy;
  for (var i = 0u; i < 3u; i++) {
    sum += energy * exp(-opticalDepth * extinction) * relativePhase(cosine, direction);
    energy *= 0.55;
    extinction *= 0.3;
    direction *= 0.4;
  }
  return sum;
}
