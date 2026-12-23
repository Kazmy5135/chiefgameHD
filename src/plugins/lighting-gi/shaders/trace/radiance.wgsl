// 光线命中之后，这一点朝我们发出多少光：自发光、灯和主光、探针给出的后续反弹。
// 占用组 1 的 44 号绑定。结果是尼特，未预曝光。
#include "plugins/lighting-gi/shaders/common/gi_frame.wgsl"
#include "plugins/lighting-gi/shaders/trace/hit.wgsl"
#include "plugins/lighting-gi/shaders/probes/sample.wgsl"
#include "engine/shaders/color.wgsl"
#include "engine/shaders/light_types.wgsl"
#include "engine/shaders/math.wgsl"

// 全场的灯。引擎的 lights 只有画面里的
@group(1) @binding(44) var<storage, read> traceLights: array<Light>;

// 阴影线在灯前这么远就停下，不被灯罩、灯丝笼子自己挡住
const LIGHT_CLEARANCE = 0.2;
const SUN_SHADOW_DISTANCE = 150.0;
// 离灯太近时不再变亮，间接光里不需要这种尖峰
const NEAREST_LIGHT_DISTANCE = 0.5;
// 照度比这还低的灯不参与抽取。后面要拿它做除数，太小了显卡会当成零
const FAINTEST_LIGHT = 1e-20;
// 引擎换回更细的一级时放宽这么多，见 engine/render/lod.ts
const LOD_HYSTERESIS = 1.25;

struct Incident {
  // 从表面指向光
  direction: vec3f,
  distance: f32,
  // 没有遮挡时的辐照度，勒克斯
  irradiance: vec3f,
}

// emission 是自发光算几成：反射里照实算，漫反射全局光照里传 surface.indirectEmission
fn hitRadiance(surface: HitSurface, emission: f32, random: f32) -> vec3f {
  if (surface.isInsideSolid) {
    return vec3f(0.0);
  }
  let direct = sampleOneLight(surface, random) / PI;
  let bounced = sampleProbes(surface.position, surface.normal);
  return surface.emissive * emission + surface.albedo * (direct + bounced);
}

// 把全部灯按贡献大小抽一盏，只射一条阴影线，期望值不变。
// 命中点常在屏幕外，分簇查不到，所以遍历全部灯；场景里只有几十盏
fn sampleOneLight(surface: HitSurface, random: f32) -> vec3f {
  var chosen = sunIncident(surface.normal);
  var chosenWeight = luminance(chosen.irradiance);
  var total = chosenWeight;
  var remaining = random;
  for (var i = 0u; i < giFrame.lightCount; i++) {
    let candidate = lightIncident(traceLights[i], surface.position, surface.normal);
    let weight = luminance(candidate.irradiance);
    if (weight < FAINTEST_LIGHT) {
      continue;
    }
    total += weight;
    // 同一个随机数用完再拉伸回 0–1，不用每盏灯取一个
    let probability = weight / total;
    if (remaining < probability) {
      chosen = candidate;
      chosenWeight = weight;
      remaining = remaining / probability;
    } else {
      remaining = (remaining - probability) / (1.0 - probability);
    }
  }
  if (chosenWeight < FAINTEST_LIGHT) {
    return vec3f(0.0);
  }
  let start = leaveSurface(surface.position, surface.faceNormal);
  if (traceAny(TraceRay(start, chosen.direction, 0.0, chosen.distance))) {
    return vec3f(0.0);
  }
  return chosen.irradiance * (total / chosenWeight);
}

fn sunIncident(normal: vec3f) -> Incident {
  let cosine = saturate(dot(normal, frame.sunDirection));
  return Incident(frame.sunDirection, SUN_SHADOW_DISTANCE, frame.sunIlluminance * cosine);
}

fn lightIncident(light: Light, position: vec3f, normal: vec3f) -> Incident {
  let toLight = light.position - position;
  let distanceSquared = dot(toLight, toLight);
  let distance = sqrt(distanceSquared);
  let direction = toLight / max(distance, 1e-4);
  var strength = saturate(dot(normal, direction)) * spotFalloff(light, direction);
  strength *= distanceFalloff(max(distanceSquared, NEAREST_LIGHT_DISTANCE * NEAREST_LIGHT_DISTANCE), light.range);
  if (light.kind == LIGHT_RECT) {
    strength *= saturate(dot(-direction, light.direction));
  }
  return Incident(direction, max(distance - LIGHT_CLEARANCE, distance * 0.5), light.intensity * strength);
}

// 从画面像素出发的光线的起点。光线打的是低模，画面里的模型又会随距离换粗，两边都可能偏出去一点；
// 不推开这么多，光线一出发就撞上自己，弧面上会留下一块块黑斑
fn leavePixel(position: vec3f, normal: vec3f) -> vec3f {
  let drawnError = giFrame.lodPixelError * LOD_HYSTERESIS * pixelSize(distance(position, frame.cameraPosition));
  return leaveSurface(position + normal * (giFrame.proxyError + drawnError), normal);
}

// 离相机这么远的地方，一个像素有多高，米
fn pixelSize(distance: f32) -> f32 {
  let toClip = frame.stableViewProjection;
  // 投影矩阵的纵向缩放，1 / tan(半视角)
  let scale = length(vec3f(toClip[0].y, toClip[1].y, toClip[2].y));
  return 2.0 * distance / (scale * frame.resolution.y);
}

// 下一条光线的起点：离开表面一点，离原点越远推得越多，抵消单精度误差
fn leaveSurface(position: vec3f, faceNormal: vec3f) -> vec3f {
  let size = max(abs(position.x), max(abs(position.y), abs(position.z)));
  return position + faceNormal * (1e-3 + size * 2e-5);
}
