// check: DIVISOR=2
// check: DIVISOR=1
// 反射第三步，全分辨率：借用周围几格的光线，按自己的波瓣重新加权。
// 每个像素用自己的法线和粗糙度，所以光线虽然只有四分之一，湿木板的纹理仍然清楚。
// 需要 define DIVISOR。
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/color.wgsl"
#include "plugins/lighting-gi/shaders/common/tile.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"
#include "plugins/lighting-gi/shaders/reflections/lobe.wgsl"

struct Params {
  maxRoughness: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var rayColor: texture_2d<f32>;
@group(1) @binding(2) var rayDirection: texture_2d<f32>;
// a 是平均命中距离；负数表示这里没有射光线，只有探针
@group(1) @binding(3) var output: texture_storage_2d<rgba16float, write>;

// 从光线过渡到探针的粗糙度范围
const ROUGHNESS_FADE = 0.15;
// 借用邻居时波瓣至少这么宽，不然镜面借不到任何人的光线
const NARROWEST_SHARED_ALPHA = 0.005;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(output, pixel, vec4f(0.0, 0.0, 0.0, -1.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  let roughness = reflectionRoughness(point);
  let share = remap(roughness, params.maxRoughness, params.maxRoughness - ROUGHNESS_FADE);
  var cached = vec3f(0.0);
  if (share < 1.0) {
    cached = sampleProbes(point.position, reflect(-point.view, point.normal)) * frame.exposure;
  }
  if (share <= 0.0) {
    textureStore(output, pixel, vec4f(cached, -1.0));
    return;
  }
  let traced = gatherRays(point, max(roughness * roughness, NARROWEST_SHARED_ALPHA));
  textureStore(output, pixel, vec4f(mix(cached, traced.rgb, share), traced.a));
}

fn gatherRays(point: ShadingPoint, alpha: f32) -> vec4f {
  let center = vec2i(point.pixel) / DIVISOR;
  let limit = vec2i(textureDimensions(rayColor)) - 1;
  var sum = vec4f(0.0);
  var total = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let tile = clamp(center + vec2i(x, y), vec2i(0), limit);
      let ray = textureLoad(rayDirection, tile, 0);
      if (ray.w <= 0.0) {
        continue;
      }
      let source = tileSample(vec2u(tile));
      let planeDistance = abs(viewDepthFromDepth(textureLoad(gDepth, source, 0)) - point.viewDepth) * max(dot(point.normal, point.view), 0.05);
      if (planeDistance > 0.02 * point.viewDepth + 0.02) {
        continue;
      }
      let color = textureLoad(rayColor, tile, 0);
      // 屏幕上越近越可信；亮点压低权重，少闪
      let offset = vec2f(source) + 0.5 - point.pixel;
      let closeness = exp(-dot(offset, offset) / f32(2 * DIVISOR * DIVISOR));
      let response = reflectionResponse(point.view, point.normal, ray.xyz, alpha) / ray.w;
      let weight = max(response, 1e-5) * closeness / (1.0 + luminance(color.rgb));
      sum += color * weight;
      total += weight;
    }
  }
  if (total <= 0.0) {
    return vec4f(sampleProbes(point.position, reflect(-point.view, point.normal)) * frame.exposure, 0.0);
  }
  return sum / total;
}
