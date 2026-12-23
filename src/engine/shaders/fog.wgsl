// 体积雾的查询。占用组 1 的 130 号绑定。
#include "engine/shaders/frame.wgsl"

const FOG_NEAR = 0.3;
const FOG_FAR = 120.0;

// rgb：到这个距离为止散射进来的光，已预曝光；a：透过率
@group(1) @binding(130) var fogVolume: texture_3d<f32>;

// 观察深度和体素第三维（0–1）互换，近处密远处疏
fn fogSliceFromDepth(viewDepth: f32) -> f32 {
  return saturate(log2(max(viewDepth, FOG_NEAR) / FOG_NEAR) / log2(FOG_FAR / FOG_NEAR));
}

fn depthFromFogSlice(slice: f32) -> f32 {
  return FOG_NEAR * pow(FOG_FAR / FOG_NEAR, slice);
}

// color 已预曝光
fn applyFog(color: vec3f, uv: vec2f, viewDepth: f32) -> vec3f {
  let fog = textureSampleLevel(fogVolume, linearClamp, vec3f(uv, fogSliceFromDepth(viewDepth)), 0.0);
  return color * fog.a + fog.rgb;
}
