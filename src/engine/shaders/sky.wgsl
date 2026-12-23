// 天空亮度，尼特（未预曝光）。云画在一张朝上半球的贴图里，见 render/sky/。占用组 1 的 140–142 号绑定。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/sky_mapping.wgsl"

struct SkyBlend {
  // 两张贴图画好以后云又各飘了多少米
  drift: vec2f,
  previousDrift: vec2f,
  // 云底的高度，米
  height: f32,
  // 新的一张占多少
  weight: f32,
  // 糊到只剩明暗大势的那一级 mip
  blurredLevel: f32,
  // 照亮场景时乘几倍
  lighting: f32,
}

@group(1) @binding(140) var skyMap: texture_2d<f32>;
@group(1) @binding(141) var skyMapPrevious: texture_2d<f32>;
@group(1) @binding(142) var<uniform> skyBlend: SkyBlend;

// 看得清每朵云，画背景和镜面反射用
fn skyRadiance(direction: vec3f) -> vec3f {
  return skyAt(direction, 0.0);
}

// 只剩哪边亮哪边暗，照亮场景用：漫反射、粗糙反射、全局光照
fn skyGradient(direction: vec3f) -> vec3f {
  return skyAt(direction, skyBlend.blurredLevel) * skyBlend.lighting;
}

fn skyAt(direction: vec3f, level: f32) -> vec3f {
  let current = sampleSkyMap(skyMap, direction, skyBlend.drift, level);
  let previous = sampleSkyMap(skyMapPrevious, direction, skyBlend.previousDrift, level);
  // 地平线以下是暗的泥沼
  return mix(previous, current, skyBlend.weight) * mix(0.25, 1.0, smoothstep(-0.15, 0.05, direction.y));
}

// 云移动了 drift，就到它原来的方向去取
fn sampleSkyMap(map: texture_2d<f32>, direction: vec3f, drift: vec2f, level: f32) -> vec3f {
  let up = max(direction.y, 0.0);
  let offset = drift * up / skyBlend.height;
  let source = normalize(vec3f(direction.x - offset.x, up, direction.z - offset.y));
  return textureSampleLevel(map, linearClamp, skyUvFromDirection(source), level).rgb;
}
