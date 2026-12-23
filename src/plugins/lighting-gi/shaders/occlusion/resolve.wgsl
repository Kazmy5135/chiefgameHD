// check: DIVISOR=2
// 环境遮蔽放大到全分辨率，同时抹掉采样噪点。只用同一块表面上的邻居，余下的噪点交给时域抗锯齿。
// 需要 define DIVISOR。
#include "engine/shaders/gbuffer.wgsl"

@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var output: texture_storage_2d<r8unorm, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  let depth = textureLoad(gDepth, pixel, 0);
  if (depth == 0.0) {
    textureStore(output, pixel, vec4f(1.0));
    return;
  }
  let own = viewDepthFromDepth(depth);
  let normal = octahedralDecode(textureLoad(gNormal, pixel, 0).xy);
  let limit = vec2i(textureDimensions(source)) - 1;
  let center = vec2f(pixel) / f32(DIVISOR);
  let corner = vec2i(floor(center)) - 1;
  var sum = 0.0;
  var total = 0.0;
  for (var y = 0; y < 4; y++) {
    for (var x = 0; x < 4; x++) {
      let at = clamp(corner + vec2i(x, y), vec2i(0), limit);
      let sourcePixel = min(vec2u(at) * u32(DIVISOR), vec2u(frame.resolution) - 1u);
      let depthError = abs(viewDepthFromDepth(textureLoad(gDepth, sourcePixel, 0)) - own) / (0.02 * own + 0.01);
      let facing = pow(saturate(dot(octahedralDecode(textureLoad(gNormal, sourcePixel, 0).xy), normal)), 8.0);
      let offset = vec2f(at) - center;
      let weight = exp(-depthError - dot(offset, offset) * 0.3) * facing + 1e-5;
      sum += textureLoad(source, at, 0).r * weight;
      total += weight;
    }
  }
  textureStore(output, pixel, vec4f(sum / total));
}
