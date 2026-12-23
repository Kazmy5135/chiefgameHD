// check: DIVISOR=4 RAYS=1 BOUNCES=1
// check: DIVISOR=1 RAYS=2 BOUNCES=3
// 漫反射间接光：从像素出发按余弦分布射光线，在真实几何上取光。
// 遮挡逐像素精确，几厘米厚的铁皮也不漏；探针只在光线落点处提供后续反弹。
// 需要 define DIVISOR、RAYS、BOUNCES。
#include "engine/shaders/gbuffer.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"
#include "plugins/lighting-gi/shaders/common/tile.wgsl"
#include "plugins/lighting-gi/shaders/trace/path.wgsl"

struct Params {
  // 单条光线亮度的上限（已预曝光），压住噪点
  brightestSample: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
// rgb 已预曝光；a 是平均命中距离，米
@group(1) @binding(1) var output: texture_storage_2d<rgba16float, write>;
@group(1) @binding(2) var guideOutput: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = tileCenter(id.xy);
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(output, id.xy, vec4f(0.0));
    textureStore(guideOutput, id.xy, vec4f(0.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  let origin = leavePixel(point.position, point.normal);
  var radiance = vec3f(0.0);
  var openness = 0.0;
  for (var ray = 0u; ray < u32(RAYS); ray++) {
    let random = pixelSequence(id.xy, frame.frameIndex * u32(RAYS) + ray, 1u);
    let direction = cosineHemisphere(random, point.normal);
    let seed = vec3u(pixel, frame.frameIndex * u32(RAYS) + ray);
    let path = tracePath(TraceRay(origin, direction, 0.0, PATH_DISTANCE), DIFFUSE_VIEWER, u32(BOUNCES), seed);
    let color = path.radiance * frame.exposure;
    radiance += color * min(1.0, params.brightestSample / max(luminance(color), 1e-4));
    openness += path.distance;
  }
  textureStore(output, id.xy, vec4f(radiance, openness) / f32(RAYS));
  textureStore(guideOutput, id.xy, packGuide(Guide(point.normal, point.viewDepth, 0.0)));
}
