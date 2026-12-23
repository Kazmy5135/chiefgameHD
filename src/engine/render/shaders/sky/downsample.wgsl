// 天空贴图的下一级 mip。
#include "engine/shaders/frame.wgsl"

@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var output: texture_storage_2d<rg11b10ufloat, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(output);
  if (any(id.xy >= size)) {
    return;
  }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
  textureStore(output, id.xy, textureSampleLevel(source, linearClamp, uv, 0.0));
}
