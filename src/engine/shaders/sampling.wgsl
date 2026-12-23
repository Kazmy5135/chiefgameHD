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

// Catmull-Rom 重采样，5 次双线性读取，比双线性清晰；反复重投影历史时不会越来越糊。
// resolution 是这张图的像素尺寸，source 要用双线性采样器。结果可能略小于 0。
fn sampleCatmullRom(image: texture_2d<f32>, source: sampler, uv: vec2f, resolution: vec2f) -> vec4f {
  let position = uv * resolution;
  let center = floor(position - 0.5) + 0.5;
  let f = position - center;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let uv0 = (center - 1.0) / resolution;
  let uv12 = (center + w2 / w12) / resolution;
  let uv3 = (center + 2.0) / resolution;
  let sum =
    textureSampleLevel(image, source, vec2f(uv12.x, uv0.y), 0.0) * w12.x * w0.y +
    textureSampleLevel(image, source, vec2f(uv0.x, uv12.y), 0.0) * w0.x * w12.y +
    textureSampleLevel(image, source, uv12, 0.0) * w12.x * w12.y +
    textureSampleLevel(image, source, vec2f(uv3.x, uv12.y), 0.0) * w3.x * w12.y +
    textureSampleLevel(image, source, vec2f(uv12.x, uv3.y), 0.0) * w12.x * w3.y;
  let weight = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return sum / weight;
}
