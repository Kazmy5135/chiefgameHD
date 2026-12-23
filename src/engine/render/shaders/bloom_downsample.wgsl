// 泛光逐级缩小，13 点滤波，不闪。
#include "engine/shaders/frame.wgsl"

@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var output: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(output));
  let texel = 1.0 / vec2f(textureDimensions(source));
  let inner = tap(uv, texel, -1, -1) + tap(uv, texel, 1, -1) + tap(uv, texel, -1, 1) + tap(uv, texel, 1, 1);
  let corners = tap(uv, texel, -2, -2) + tap(uv, texel, 2, -2) + tap(uv, texel, -2, 2) + tap(uv, texel, 2, 2);
  let edges = tap(uv, texel, 0, -2) + tap(uv, texel, -2, 0) + tap(uv, texel, 2, 0) + tap(uv, texel, 0, 2);
  let color = inner * 0.125 + corners * 0.03125 + edges * 0.0625 + tap(uv, texel, 0, 0) * 0.125;
  textureStore(output, id.xy, vec4f(color, 1.0));
}

fn tap(uv: vec2f, texel: vec2f, x: f32, y: f32) -> vec3f {
  return textureSampleLevel(source, linearClamp, uv + vec2f(x, y) * texel, 0.0).rgb;
}
