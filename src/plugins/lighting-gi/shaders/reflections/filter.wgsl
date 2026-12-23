// 反射最后一步：粗糙的表面再沿波瓣宽度抹一下，光滑的原样放过。
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/sampling.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"

@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var guide: texture_2d<f32>;
@group(1) @binding(2) var output: texture_storage_2d<rgba16float, write>;

const TAPS = 8u;
const WIDEST_RADIUS = 12.0;
// 半径不到这么多像素就不值得抹
const NARROWEST_RADIUS = 0.75;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  let center = textureLoad(source, pixel, 0);
  let own = unpackGuide(textureLoad(guide, pixel, 0));
  if (own.viewDepth <= 0.0 || center.a < 0.0) {
    textureStore(output, pixel, center);
    return;
  }
  let point = loadShadingPoint(pixel);
  let radius = blurRadius(reflectionRoughness(point), center.a, own);
  if (radius < NARROWEST_RADIUS) {
    textureStore(output, pixel, center);
    return;
  }
  let limit = vec2i(frame.resolution) - 1;
  let rotation = interleavedGradientNoise(point.pixel, frame.frameIndex) * 2.0 * PI;
  var sum = center.rgb;
  var total = 1.0;
  for (var i = 0u; i < TAPS; i++) {
    let at = clamp(vec2i(pixel) + vec2i(round(vogelDisk(i, TAPS, rotation) * radius)), vec2i(0), limit);
    let neighbor = unpackGuide(textureLoad(guide, at, 0));
    if (neighbor.viewDepth <= 0.0) {
      continue;
    }
    let depthError = abs(neighbor.viewDepth - own.viewDepth) / (0.02 * own.viewDepth + 0.01);
    let weight = exp(-depthError) * pow(saturate(dot(neighbor.normal, own.normal)), 64.0);
    sum += textureLoad(source, at, 0).rgb * weight;
    total += weight;
  }
  textureStore(output, pixel, vec4f(sum / total, center.a));
}

// 波瓣落在命中距离上有多宽，换算成像素；历史越长越不需要抹
fn blurRadius(roughness: f32, hitDistance: f32, own: Guide) -> f32 {
  let lobe = roughness * roughness * hitDistance / (hitDistance + own.viewDepth);
  let settled = mix(1.0, 0.35, saturate(own.historyLength / 16.0));
  return min(lobe * frame.resolution.y * 0.5 * settled, WIDEST_RADIUS);
}
