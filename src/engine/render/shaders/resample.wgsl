// 内部分辨率变了，把跨帧贴图搬到新尺寸。取最近的一个，不混合：里面可能存着深度和法线。
#include "engine/shaders/fullscreen.wgsl"

@group(1) @binding(0) var source: texture_2d<f32>;

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  let texel = vec2u(in.uv * vec2f(textureDimensions(source)));
  return textureLoad(source, texel, 0);
}
