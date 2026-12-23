// 某点有没有被头顶的东西挡住雨。占用组 1 的 131、132 号绑定。
#include "engine/shaders/frame.wgsl"

struct RainShelterView {
  matrix: mat4x4f,
}

@group(1) @binding(131) var rainShelter: texture_depth_2d;
@group(1) @binding(132) var<uniform> rainShelterView: RainShelterView;

// 1 露天，0 有遮挡；边缘有一点过渡
fn rainExposure(position: vec3f) -> f32 {
  let clip = rainShelterView.matrix * vec4f(position, 1.0);
  return textureSampleCompareLevel(rainShelter, shadowSampler, uvFromClip(clip.xy), clip.z + 0.0005);
}
