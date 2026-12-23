// 放大到全分辨率：周围四格里只取同一块表面上的；一格都没有（细杆、铆钉边缘）就用深度最接近的那格，
// 再不行才查探针。
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"

@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var guide: texture_2d<f32>;
@group(1) @binding(2) var output: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(output, pixel, vec4f(0.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  let limit = vec2i(textureDimensions(source)) - 1;
  let texel = point.uv * vec2f(textureDimensions(source)) - 0.5;
  let corner = floor(texel);
  let blend = texel - corner;
  let slope = max(dot(point.normal, point.view), 0.1);

  var color = vec3f(0.0);
  var total = 0.0;
  var closest = vec3f(0.0);
  var closestError = 0.1 * point.viewDepth;
  for (var i = 0u; i < 4u; i++) {
    let offset = vec2f(f32(i & 1u), f32(i >> 1u));
    let at = clamp(vec2i(corner + offset), vec2i(0), limit);
    let candidate = unpackGuide(textureLoad(guide, at, 0));
    if (candidate.viewDepth <= 0.0) {
      continue;
    }
    let gathered = textureLoad(source, at, 0).rgb;
    let depthGap = abs(candidate.viewDepth - point.viewDepth);
    if (depthGap < closestError) {
      closest = gathered;
      closestError = depthGap;
    }
    let share = mix(1.0 - blend, blend, offset);
    let depthError = depthGap * slope / (0.01 * point.viewDepth + 0.01);
    let facing = pow(saturate(dot(candidate.normal, point.normal)), 8.0);
    let weight = (share.x * share.y + 0.01) * exp(-depthError) * facing;
    color += gathered * weight;
    total += weight;
  }
  if (total < 0.02) {
    let isNearby = closestError < 0.1 * point.viewDepth;
    color = select(sampleProbes(point.position, point.normal) * frame.exposure, closest, isNearby);
    total = 1.0;
  }
  textureStore(output, pixel, vec4f(color / total, 1.0));
}
