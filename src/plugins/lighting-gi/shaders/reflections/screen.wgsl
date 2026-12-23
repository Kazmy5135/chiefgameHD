// check: DIVISOR=2 SCREEN_STEPS=64 USE_PREVIOUS_FRAME=true
// check: DIVISOR=1 SCREEN_STEPS=128 USE_PREVIOUS_FRAME=false
// 反射第一步：每格抽一条光线，先在屏幕空间里追；没追到的排队交给 BVH。太粗糙的不追，直接由探针回答。
// 需要 define DIVISOR、SCREEN_STEPS、USE_PREVIOUS_FRAME。
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/color.wgsl"
#include "plugins/lighting-gi/shaders/common/fill_ray_queue.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"
#include "plugins/lighting-gi/shaders/common/random.wgsl"
#include "plugins/lighting-gi/shaders/common/rest.wgsl"
#include "plugins/lighting-gi/shaders/common/tile.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"
#include "plugins/lighting-gi/shaders/reflections/lobe.wgsl"
#include "plugins/lighting-gi/shaders/reflections/previous_frame.wgsl"
#include "plugins/lighting-gi/shaders/reflections/screen_trace.wgsl"

struct Params {
  maxRoughness: f32,
  // 0–1，抽样时波瓣外沿裁掉多少
  lobeTrim: f32,
  // 见 rest.wgsl
  rest: vec2f,
  // 比这更光滑的每帧都追：倒影清楚，邻居的光线借不来
  smoothestResting: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
// rgb 已预曝光；a 是命中距离，米；探针回答的没有距离，记 0
@group(1) @binding(1) var rayColor: texture_storage_2d<rgba16float, write>;
// 方向和抽到它的概率密度；密度 0 表示这格没有光线，负数表示这一帧歇着
@group(1) @binding(2) var rayDirection: texture_storage_2d<rgba16float, write>;
// 逐像素追出来的漫反射间接光，已预曝光
@group(1) @binding(3) var diffuseIndirect: texture_2d<f32>;
@group(1) @binding(4) var guideHistory: texture_2d<f32>;

// 从追光线过渡到用探针的粗糙度范围
const ROUGHNESS_FADE = 0.15;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(rayColor))) {
    return;
  }
  let pixel = tileSample(id.xy);
  textureStore(rayColor, id.xy, vec4f(0.0));
  textureStore(rayDirection, id.xy, vec4f(0.0));
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    return;
  }
  let point = loadShadingPoint(pixel);
  let roughness = reflectionRoughness(point);
  if (roughness > params.smoothestResting && isResting(id.xy, knownFrames(point), params.rest)) {
    textureStore(rayDirection, id.xy, vec4f(0.0, 0.0, 0.0, -1.0));
    return;
  }
  let alpha = max(roughness * roughness, NARROWEST_ALPHA);
  var random = pixelSequence(id.xy, frame.frameIndex, 2u);
  random.x *= 1.0 - params.lobeTrim;
  let ray = sampleReflection(point.view, point.normal, alpha, random);
  // 16 位浮点最大 65504，镜面的密度会超出
  textureStore(rayDirection, id.xy, vec4f(ray.direction, clamp(ray.density, 1e-3, 6e4)));

  // 过渡带里按比例抽签，平均下来就是两者的混合，每格仍只付一份钱
  let tracedShare = remap(roughness, params.maxRoughness, params.maxRoughness - ROUGHNESS_FADE);
  if (random3(vec3u(id.xy, frame.frameIndex)).z >= tracedShare) {
    textureStore(rayColor, id.xy, vec4f(probeReflection(point, pixel, ray.direction), 0.0));
    return;
  }

#if USE_PREVIOUS_FRAME
  let origin = point.position + point.normal * 0.002 * point.viewDepth;
  let hit = traceScreen(origin, ray.direction, point.pixel);
  if (hit.isHit) {
    let color = previousColor(hit.uv);
    if (color.a > 0.0) {
      let landed = worldFromDepth(hit.uv, textureLoad(gDepth, vec2u(hit.uv * frame.resolution), 0));
      textureStore(rayColor, id.xy, vec4f(color.rgb, distance(landed, point.position)));
      return;
    }
  }
#endif
  enqueue(id.xy);
}

// 探针隔得远，分不清檐下、缝里这种小地方。漫反射是逐像素追的，知道这里实际收到多少光：
// 比探针以为的少多少，反射也压低多少
fn probeReflection(point: ShadingPoint, pixel: vec2u, direction: vec3f) -> vec3f {
  let light = sampleProbesToward(point.position, point.normal, direction);
  let assumed = luminance(light.facing) * frame.exposure;
  let measured = luminance(textureLoad(diffuseIndirect, pixel, 0).rgb);
  return light.toward * frame.exposure * min(1.0, measured / max(assumed, 1e-6));
}

// 这块表面已经积累了多少帧，刚露出来的是 0
fn knownFrames(point: ShadingPoint) -> f32 {
  let uv = point.uv - textureLoad(gMotion, vec2u(point.pixel), 0).xy;
  if (any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0))) {
    return 0.0;
  }
  let previous = unpackGuide(textureLoad(guideHistory, vec2u(uv * frame.resolution), 0));
  let expectedDepth = (frame.previousViewProjection * vec4f(point.position, 1.0)).w;
  let isSame = isSameSurface(Guide(point.normal, expectedDepth, 0.0), previous, saturate(dot(point.normal, point.view)));
  return select(0.0, previous.historyLength, isSame);
}
