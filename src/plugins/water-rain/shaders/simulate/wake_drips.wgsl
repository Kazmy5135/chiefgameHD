// 滴水落在水面上的那一下。
#include "plugins/water-rain/shaders/simulate/wake.wgsl"
#include "plugins/water-rain/shaders/simulate/wake_quad.wgsl"
#include "plugins/water-rain/shaders/lib/drips.wgsl"

struct DripForce {
  size: f32,
  impact: f32,
}
@group(1) @binding(1) var<uniform> dripForce: DripForce;

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> WakeQuad {
  let drop = dropAt(instance);
  let landing = drop.alive && drop.sinceLanding >= 0.0 && drop.sinceLanding < frame.deltaTime && heightAboveWater(drop.position) < 0.02;
  if (!landing) {
    return WakeQuad(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0));
  }
  return wakeQuad(vertex, drop.position.xz, wake.cell * 1.6, vec3f(0.0, 0.0, dripForce.impact), dripForce.size);
}

@fragment
fn fragmentMain(quad: WakeQuad) -> @location(0) vec4f {
  return vec4f(wakeImpulse(quad), 0.0, 0.0, 0.0);
}
