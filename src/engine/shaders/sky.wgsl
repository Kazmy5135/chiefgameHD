// 天空亮度，尼特（未预曝光）。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/noise.wgsl"

// 没有云的平滑天空；漫反射兜底、粗糙反射用
fn skyGradient(direction: vec3f) -> vec3f {
  let up = saturate(direction.y);
  let sky = mix(frame.skyHorizon, frame.skyZenith, sqrt(up));
  // 地平线以下是暗的泥沼
  return sky * mix(0.25, 1.0, smoothstep(-0.15, 0.05, direction.y));
}

fn skyRadiance(direction: vec3f) -> vec3f {
  let base = skyGradient(direction);
  // 把云投到头顶一层平面上，越近地平线越密
  let plane = direction.xz / (abs(direction.y) + 0.18);
  let drift = frame.wind.xz * frame.time * 0.004;
  let warp = fbm(vec3f(plane * 0.7 + drift, 3.7), 3u);
  let clouds = fbm(vec3f(plane * 1.3 + drift * 1.6 + warp, frame.time * 0.006), 5u);
  let toSun = saturate(dot(direction, frame.sunDirection));
  let glow = pow(toSun, 6.0) * 0.6 + pow(toSun, 40.0) * 0.5;
  let shade = 1.0 + clouds * 1.3 * smoothstep(-0.02, 0.2, direction.y);
  return base * max(shade, 0.15) * (1.0 + glow);
}
