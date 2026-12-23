// 从上一帧的画面里取某个屏幕位置的颜色，换算成这一帧的曝光。占用组 1 的 61、62 号绑定。
#include "engine/shaders/frame.wgsl"
#include "plugins/lighting-gi/shaders/common/guard.wgsl"

@group(1) @binding(61) var previousHdr: texture_2d<f32>;
@group(1) @binding(62) var gMotion: texture_2d<f32>;

// a 为 0 表示上一帧这个位置在画面外
fn previousColor(uv: vec2f) -> vec4f {
  let pixel = vec2u(uv * frame.resolution);
  let previousUv = uv - textureLoad(gMotion, pixel, 0).xy;
  if (any(previousUv < vec2f(0.0)) || any(previousUv > vec2f(1.0))) {
    return vec4f(0.0);
  }
  let color = textureSampleLevel(previousHdr, linearClamp, previousUv, 0.0).rgb;
  if (!isFiniteColor(color)) {
    return vec4f(0.0);
  }
  return vec4f(color * frame.exposureChange, 1.0);
}
