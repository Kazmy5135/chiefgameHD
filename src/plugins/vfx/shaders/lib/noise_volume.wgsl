// 预先算好、可以无缝平铺的噪声体。由 bake_noise.wgsl 在第一帧生成。
#include "engine/shaders/frame.wgsl"

// 每边有几个基频格子；世界坐标乘 频率 / 这个数 得到贴图坐标
const NOISE_CELLS = 8.0;

// r 低频起伏，g 低频絮团（中间实、边上散），b 高频起伏，a 高频絮团；都在 0–1，均值约 0.5
@group(1) @binding(61) var shapeNoise: texture_3d<f32>;
// 无散度的速度场，均方根为 1
@group(1) @binding(62) var curlNoise: texture_3d<f32>;

fn sampleShapeNoise(position: vec3f) -> vec4f {
  return textureSampleLevel(shapeNoise, linearRepeat, position / NOISE_CELLS, 0.0);
}

// 两层涡叠加，小涡转得快、力气小
fn sampleCurl(position: vec3f) -> vec3f {
  let large = textureSampleLevel(curlNoise, linearRepeat, position / NOISE_CELLS, 0.0).xyz;
  let small = textureSampleLevel(curlNoise, linearRepeat, position.zxy * 2.37 / NOISE_CELLS + 0.31, 0.0).xyz;
  return large + small * 0.45;
}
