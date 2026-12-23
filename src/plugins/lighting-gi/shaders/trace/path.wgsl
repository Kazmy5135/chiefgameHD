// 沿一条光线取光。漫反射和反射共用，区别只在第一条光线怎么发、自发光算几成。
#include "engine/shaders/sampling.wgsl"
#include "plugins/lighting-gi/shaders/common/random.wgsl"
#include "plugins/lighting-gi/shaders/trace/radiance.wgsl"

const PATH_DISTANCE = 200.0;

struct PathResult {
  // 尼特，未预曝光
  radiance: vec3f,
  // 第一个命中点的距离；没打到是 PATH_DISTANCE
  distance: f32,
}

// bounces 是用光线真实追几次，之后的反弹全由探针给出；1 就是打到第一个点便查探针
fn tracePath(first: TraceRay, seesEmission: bool, bounces: u32, seed: vec3u) -> PathResult {
  return shadePath(first, traceClosest(first), seesEmission, bounces, seed);
}

// 第一个交点已经知道时用它
fn shadePath(first: TraceRay, firstHit: TraceHit, seesEmission: bool, bounces: u32, seed: vec3u) -> PathResult {
  var result = PathResult(vec3f(0.0), PATH_DISTANCE);
  var ray = first;
  var hit = firstHit;
  var throughput = vec3f(1.0);
  for (var bounce = 0u; bounce < bounces; bounce++) {
    if (hit.triangle == TRACE_MISS) {
      result.radiance += throughput * skyBehind(ray.direction, seesEmission && bounce == 0u);
      return result;
    }
    let surface = resolveHit(ray, hit);
    if (bounce == 0u) {
      result.distance = hit.distance;
    }
    if (surface.isInsideSolid) {
      return result;
    }
    let random = random3(seed + vec3u(0u, 0u, bounce * 7919u));
    let emission = select(surface.indirectEmission, 1.0, seesEmission && bounce == 0u);
    result.radiance += throughput * (surface.emissive * emission + surface.albedo * sampleOneLight(surface, random.x) / PI);
    throughput *= surface.albedo;
    if (bounce + 1u == bounces) {
      result.radiance += throughput * sampleProbes(surface.position, surface.normal);
      return result;
    }
    let direction = cosineHemisphere(random.yz, surface.normal);
    ray = TraceRay(leaveSurface(surface.position, surface.faceNormal), direction, 0.0, PATH_DISTANCE);
    hit = traceClosest(ray);
  }
  return result;
}

// 反射里要看得见云，漫反射只要平滑的天空
fn skyBehind(direction: vec3f, isDetailed: bool) -> vec3f {
  if (isDetailed) {
    return skyRadiance(direction);
  }
  return skyGradient(direction);
}
