#include "engine/shaders/math.wgsl"

const GOLDEN_ANGLE = 2.39996323;

// 每像素 0–1 的噪声，每帧换一套；配合 TAA 用，单帧看是细密的网点
fn interleavedGradientNoise(pixel: vec2f, frameIndex: u32) -> f32 {
  let shifted = pixel + 5.588238 * f32(frameIndex % 64u);
  return fract(52.9829189 * fract(dot(shifted, vec2f(0.06711056, 0.00583715))));
}

// 单位圆盘上均匀分布的第 index 个点，rotation 为弧度
fn vogelDisk(index: u32, count: u32, rotation: f32) -> vec2f {
  let radius = sqrt((f32(index) + 0.5) / f32(count));
  let angle = f32(index) * GOLDEN_ANGLE + rotation;
  return radius * vec2f(cos(angle), sin(angle));
}

// 余弦加权的半球方向，normal 为轴
fn cosineHemisphere(random: vec2f, normal: vec3f) -> vec3f {
  let radius = sqrt(random.x);
  let angle = 2.0 * PI * random.y;
  let local = vec3f(radius * cos(angle), radius * sin(angle), sqrt(max(0.0, 1.0 - random.x)));
  return orthonormalBasis(normal) * local;
}
