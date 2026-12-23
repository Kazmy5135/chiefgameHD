// check: RAYS_PER_PROBE=64
// 探针发出的光线方向。追踪和混合两个 pass 各算一遍，必须得到同样的结果。
// 需要 define RAYS_PER_PROBE。
#include "engine/shaders/math.wgsl"
#include "plugins/lighting-gi/shaders/common/random.wgsl"

// 球面上均匀的螺旋点，每个探针每次更新换一个朝向
struct ProbeRays {
  rotation: mat3x3f,
}

fn probeRays(probe: u32, frameIndex: u32) -> ProbeRays {
  let random = random3(vec3u(probe, frameIndex, 11u));
  let z = random.x * 2.0 - 1.0;
  let radius = sqrt(max(0.0, 1.0 - z * z));
  let angle = random.y * 2.0 * PI;
  let basis = orthonormalBasis(vec3f(radius * cos(angle), radius * sin(angle), z));
  let spin = random.z * 2.0 * PI;
  let turned = mat3x3f(
    basis[0] * cos(spin) + basis[1] * sin(spin),
    basis[1] * cos(spin) - basis[0] * sin(spin),
    basis[2],
  );
  return ProbeRays(turned);
}

fn probeRayDirection(rays: ProbeRays, index: u32) -> vec3f {
  let z = 1.0 - (2.0 * f32(index) + 1.0) / f32(RAYS_PER_PROBE);
  let radius = sqrt(max(0.0, 1.0 - z * z));
  let angle = f32(index) * 2.39996323;
  return rays.rotation * vec3f(radius * cos(angle), radius * sin(angle), z);
}
