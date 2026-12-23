// 调试面板：把任意一张中间纹理铺满画面。define 由 passes/debugView.ts 按纹理类型给出。
// check: IS_DEPTH=true IS_ARRAY=true
// check: IS_DEPTH=true
// check: IS_VOLUME=true
// check: IS_ARRAY=true
// check: IS_ARRAY=false
#include "engine/shaders/fullscreen.wgsl"

struct Params {
  scale: f32,
  layer: u32,
  mip: u32,
}

@group(1) @binding(0) var<uniform> params: Params;
#if IS_DEPTH
#if IS_ARRAY
@group(1) @binding(1) var image: texture_depth_2d_array;
#else
@group(1) @binding(1) var image: texture_depth_2d;
#endif
#else
#if IS_VOLUME
@group(1) @binding(1) var image: texture_3d<f32>;
#else
#if IS_ARRAY
@group(1) @binding(1) var image: texture_2d_array<f32>;
#else
@group(1) @binding(1) var image: texture_2d<f32>;
#endif
#endif
#endif

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  let mip = min(params.mip, textureNumLevels(image) - 1u);
  let size = vec2f(textureDimensions(image, mip).xy);
  let pixel = vec2u(in.uv * size);
#if IS_DEPTH
#if IS_ARRAY
  let value = textureLoad(image, pixel, params.layer, mip);
#else
  let value = textureLoad(image, pixel, mip);
#endif
  return vec4f(vec3f(pow(value * params.scale, 0.4)), 1.0);
#else
#if IS_VOLUME
  let value = textureLoad(image, vec3u(pixel, params.layer), mip).rgb;
#else
#if IS_ARRAY
  let value = textureLoad(image, pixel, params.layer, mip).rgb;
#else
  let value = textureLoad(image, pixel, mip).rgb;
#endif
#endif
  return vec4f(pow(max(value * params.scale, vec3f(0.0)), vec3f(1.0 / 2.2)), 1.0);
#endif
}
