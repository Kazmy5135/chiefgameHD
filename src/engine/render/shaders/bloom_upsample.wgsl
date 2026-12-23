// 泛光逐级放大：这一级缩小的结果，加上更小一级模糊后的结果。
#include "engine/shaders/frame.wgsl"

struct Params {
  // 更小一级占多少，越大光晕越宽
  spread: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var same: texture_2d<f32>;
@group(1) @binding(2) var smaller: texture_2d<f32>;
@group(1) @binding(3) var output: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(output));
  let texel = 1.0 / vec2f(textureDimensions(smaller));
  var blurred = vec3f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let weight = f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
      blurred += weight * textureSampleLevel(smaller, linearClamp, uv + vec2f(f32(x), f32(y)) * texel, 0.0).rgb;
    }
  }
  let color = mix(textureLoad(same, id.xy, 0).rgb, blurred, params.spread);
  textureStore(output, id.xy, vec4f(color, 1.0));
}
