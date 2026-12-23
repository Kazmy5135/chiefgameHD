// 生成下一级 mip。不用 frame 组，因为它在加载时运行。
#include "engine/shaders/fullscreen.wgsl"

@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var bilinear: sampler;

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  return textureSampleLevel(source, bilinear, in.uv, 0.0);
}
