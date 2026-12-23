// check: DIVISOR=2
// check: DIVISOR=1
// 反射第三步，全分辨率：借用周围几格的光线，按自己的波瓣重新加权。
// 每个像素用自己的法线和粗糙度，所以光线虽然只有四分之一，湿木板的纹理仍然清楚。
// 需要 define DIVISOR。
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/color.wgsl"
#include "plugins/lighting-gi/shaders/common/guard.wgsl"
#include "plugins/lighting-gi/shaders/common/tile.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"
#include "plugins/lighting-gi/shaders/reflections/lobe.wgsl"

@group(1) @binding(0) var rayColor: texture_2d<f32>;
@group(1) @binding(1) var rayDirection: texture_2d<f32>;
// a 是平均命中距离；-1 表示周围能借的光线这一帧都歇着，rgb 是探针垫底
@group(1) @binding(2) var output: texture_storage_2d<rgba16float, write>;

// 借用邻居时波瓣至少这么宽，不然镜面借不到任何人的光线
const NARROWEST_SHARED_ALPHA = 0.005;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(output, pixel, vec4f(0.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  let roughness = reflectionRoughness(point);
  let gathered = gatherRays(point, max(roughness * roughness, NARROWEST_SHARED_ALPHA));
  // 法线、位置坏了的像素这一帧不反光，坏值不能进历史
  let isSound = isFiniteColor(gathered.rgb) && isFiniteNumber(gathered.a);
  textureStore(output, pixel, select(vec4f(0.0), gathered, isSound));
}

fn gatherRays(point: ShadingPoint, alpha: f32) -> vec4f {
  let center = vec2i(point.pixel) / DIVISOR;
  let limit = vec2i(textureDimensions(rayColor)) - 1;
  var sum = vec4f(0.0);
  var total = 0.0;
  var hasResting = false;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let tile = clamp(center + vec2i(x, y), vec2i(0), limit);
      let ray = textureLoad(rayDirection, tile, 0);
      hasResting = hasResting || ray.w < 0.0;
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
    // 细杆、边缘，周围没有同一块表面上的光线
    let cached = sampleProbesToward(point.position, point.normal, reflect(-point.view, point.normal)).toward;
    return vec4f(cached * frame.exposure, select(0.0, -1.0, hasResting));
  }
  return sum / total;
}
