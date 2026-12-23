// check: RAYS_PER_PROBE=64
// check: RAYS_PER_PROBE=256
// 每个工作组负责一个探针：向四周射一圈光线，记下亮度和距离。
#include "plugins/lighting-gi/shaders/probes/faults.wgsl"
#include "plugins/lighting-gi/shaders/probes/rays.wgsl"
#include "plugins/lighting-gi/shaders/trace/radiance.wgsl"

const PROBE_RAY_DISTANCE = 120.0;

// 这一帧要更新的探针编号
@group(1) @binding(0) var<storage, read> probeUpdates: array<u32>;
// rgb 尼特，算坏了的见 faults.wgsl；a 是距离，负数表示光线从实心体内部打到了背面
@group(1) @binding(1) var<storage, read_write> probeHits: array<vec4f>;

@compute @workgroup_size(RAYS_PER_PROBE)
fn main(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) index: u32) {
  let probe = probeUpdates[group.x];
  let address = probeAddress(probe);
  let origin = vec3f(address.cell) * probeSpacing(address.cascade) + probeStates[probe].xyz;
  let direction = probeRayDirection(probeRays(probe, frame.frameIndex), index);
  probeHits[group.x * u32(RAYS_PER_PROBE) + index] = traceFromProbe(origin, direction, vec3u(probe, index, frame.frameIndex));
}

fn traceFromProbe(origin: vec3f, direction: vec3f, seed: vec3u) -> vec4f {
  let ray = TraceRay(origin, direction, 0.0, PROBE_RAY_DISTANCE);
  let hit = traceClosest(ray);
  if (hit.triangle == TRACE_MISS) {
    return vec4f(skyGradient(direction), PROBE_RAY_DISTANCE);
  }
  let surface = resolveHit(ray, hit);
  if (surface.isInsideSolid) {
    return vec4f(0.0, 0.0, 0.0, -hit.distance);
  }
  let radiance = hitRadiance(surface, surface.indirectEmission, random3(seed).x);
  if (isFiniteColor(radiance) && luminance(radiance) <= BRIGHTEST_RADIANCE) {
    return vec4f(max(radiance, vec3f(0.0)), hit.distance);
  }
  let fault = RayFault(traceInstances[hit.instance].root, hit.triangle, faultCause(surface, radiance));
  return vec4f(packFault(fault), hit.distance);
}

fn faultCause(surface: HitSurface, radiance: vec3f) -> f32 {
  if (isFiniteColor(radiance)) {
    return luminance(radiance);
  }
  if (!isFiniteColor(surface.normal) || !isFiniteColor(surface.faceNormal)) {
    return FAULT_NORMAL;
  }
  return select(FAULT_LIGHTS, FAULT_PROBES, !isFiniteColor(sampleProbes(surface.position, surface.normal)));
}
