// 把缩小了画的汽盖回画面。周围四个小像素里，深度和这里接近的说了算，物体边上不会漏汽。
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/vfx/shaders/lib/smoke_layer.wgsl"

@group(1) @binding(0) var smokeColor: texture_2d<f32>;
@group(1) @binding(1) var smokeDepth: texture_2d<f32>;

// 深度差到这个比例，分量就只剩一半
const DEPTH_TOLERANCE = 0.02;

@fragment
fn compositeSmoke(input: FullscreenVertex) -> @location(0) vec4f {
  let depth = min(viewDepthFromDepth(textureLoad(gDepth, vec2u(input.position.xy), 0)), FARTHEST);
  let size = vec2i(textureDimensions(smokeColor));
  let position = input.uv * vec2f(size) - 0.5;
  let corner = vec2i(floor(position));
  let f = position - floor(position);

  var sum = vec4f(0.0);
  var total = 0.0;
  for (var i = 0; i < 4; i++) {
    let offset = vec2i(i & 1, i >> 1u);
    let texel = clamp(corner + offset, vec2i(0), size - 1);
    let nearness = mix(1.0 - f, f, vec2f(offset));
    let mismatch = abs(textureLoad(smokeDepth, texel, 0).r - depth) / (depth * DEPTH_TOLERANCE);
    let weight = (nearness.x * nearness.y + 1e-4) / (1.0 + mismatch * mismatch);
    sum += textureLoad(smokeColor, texel, 0) * weight;
    total += weight;
  }
  return sum / total;
}
