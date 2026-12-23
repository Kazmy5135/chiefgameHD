// 反射第四步：时域积累。镜子里的像不贴在镜面上，要按虚像的位置找上一帧，湿铜上的倒影才不会拖。
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/color.wgsl"
#include "engine/shaders/sampling.wgsl"
#include "plugins/lighting-gi/shaders/common/guard.wgsl"
#include "plugins/lighting-gi/shaders/common/guide.wgsl"

struct Params {
  longestHistory: f32,
  // 静止累积时为 1：不拉回邻域，直接求平均
  isAccumulating: f32,
}

@group(1) @binding(0) var<uniform> params: Params;
@group(1) @binding(1) var current: texture_2d<f32>;
@group(1) @binding(2) var history: texture_2d<f32>;
@group(1) @binding(3) var guideHistory: texture_2d<f32>;
@group(1) @binding(4) var output: texture_storage_2d<rgba16float, write>;
@group(1) @binding(5) var guideOutput: texture_storage_2d<rgba16float, write>;
@group(1) @binding(6) var gMotion: texture_2d<f32>;

struct Neighborhood {
  mean: vec3f,
  deviation: vec3f,
}

struct Reprojection {
  color: vec3f,
  length: f32,
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  let fresh = textureLoad(current, pixel, 0);
  let sampled = vec4f(fresh.rgb, max(fresh.a, 0.0));
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(output, pixel, sampled);
    textureStore(guideOutput, pixel, vec4f(0.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  let nearby = measureNeighborhood(vec2i(pixel));
  let past = bestHistory(point, sampled.a, nearby.mean);
  if (fresh.a < 0.0 && past.length > 0.0) {
    // 这一帧没有新光线，留用历史
    textureStore(output, pixel, vec4f(past.color, sampled.a));
    textureStore(guideOutput, pixel, packGuide(Guide(point.normal, point.viewDepth, past.length)));
    return;
  }
  let length = min(past.length + 1.0, max(params.longestHistory, 1.0));

  var kept = yCoCgFromRgb(past.color);
  if (params.isAccumulating == 0.0) {
    kept = clipToNeighborhood(kept, nearby);
  }
  let color = mix(rgbFromYCoCg(kept), sampled.rgb, 1.0 / length);
  textureStore(output, pixel, vec4f(max(color, vec3f(0.0)), sampled.a));
  textureStore(guideOutput, pixel, packGuide(Guide(point.normal, point.viewDepth, length)));
}

// 表面自己的运动和虚像的运动各取一次历史，留下更像当前画面的
fn bestHistory(point: ShadingPoint, hitDistance: f32, expected: vec3f) -> Reprojection {
  if (params.longestHistory <= 0.0) {
    return Reprojection(vec3f(0.0), 0.0);
  }
  let surfaceUv = point.uv - textureLoad(gMotion, vec2u(point.pixel), 0).xy;
  let surface = fetchHistory(point, surfaceUv);
  // 相机没动、或者没有反射光线时两者重合
  if (hitDistance <= 0.0) {
    return surface;
  }
  let mirrored = frame.previousViewProjection * vec4f(point.position - point.view * hitDistance, 1.0);
  let virtualUv = uvFromClip(mirrored.xy / max(mirrored.w, 1e-5));
  let virtualImage = fetchHistory(point, virtualUv);
  let surfaceError = distance(yCoCgFromRgb(surface.color), expected);
  let virtualError = distance(yCoCgFromRgb(virtualImage.color), expected);
  let prefersVirtual = virtualImage.length > 0.0 && (surface.length <= 0.0 || virtualError < surfaceError);
  if (prefersVirtual) {
    return virtualImage;
  }
  return surface;
}

fn fetchHistory(point: ShadingPoint, uv: vec2f) -> Reprojection {
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) {
    return Reprojection(vec3f(0.0), 0.0);
  }
  let pixel = min(vec2u(uv * frame.resolution), vec2u(frame.resolution) - 1u);
  let previous = unpackGuide(textureLoad(guideHistory, pixel, 0));
  let expectedDepth = (frame.previousViewProjection * vec4f(point.position, 1.0)).w;
  let slope = saturate(dot(point.normal, point.view));
  if (!isSameSurface(Guide(point.normal, expectedDepth, 0.0), previous, slope)) {
    return Reprojection(vec3f(0.0), 0.0);
  }
  // 双线性会一帧比一帧糊，镜头一动倒影就软了
  let color = max(sampleCatmullRom(history, linearClamp, uv, frame.resolution).rgb, vec3f(0.0));
  // 历史坏了就当没有，从这一帧重新积累
  if (!isFiniteColor(color) || !isFiniteNumber(previous.historyLength)) {
    return Reprojection(vec3f(0.0), 0.0);
  }
  return Reprojection(color * frame.exposureChange, previous.historyLength);
}

fn measureNeighborhood(pixel: vec2i) -> Neighborhood {
  let limit = vec2i(textureDimensions(current)) - 1;
  var sum = vec3f(0.0);
  var squares = vec3f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      // 隔一个像素取，范围大些，估得稳
      let at = clamp(pixel + vec2i(x, y) * 2, vec2i(0), limit);
      let color = yCoCgFromRgb(textureLoad(current, at, 0).rgb);
      sum += color;
      squares += color * color;
    }
  }
  let mean = sum / 9.0;
  return Neighborhood(mean, sqrt(max(squares / 9.0 - mean * mean, vec3f(0.0))));
}

fn clipToNeighborhood(previous: vec3f, nearby: Neighborhood) -> vec3f {
  let offset = previous - nearby.mean;
  let excess = abs(offset) / max(nearby.deviation * 1.5, vec3f(1e-4));
  return nearby.mean + offset / max(1.0, max(excess.x, max(excess.y, excess.z)));
}
