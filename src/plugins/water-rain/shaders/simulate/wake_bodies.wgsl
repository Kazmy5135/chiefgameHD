// 蟹腿、人腿、触腕推开的水。
#include "plugins/water-rain/shaders/simulate/wake.wgsl"
#include "plugins/water-rain/shaders/simulate/wake_quad.wgsl"

struct Bodies {
  size: f32,
  /** 每个占两项：[x, z, 半径, 0]、[推力 x, 推力 z, 往下的冲击, 0]。 */
  items: array<vec4f, 64>,
}
@group(1) @binding(1) var<uniform> bodies: Bodies;

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> WakeQuad {
  let place = bodies.items[instance * 2u];
  let push = bodies.items[instance * 2u + 1u];
  return wakeQuad(vertex, place.xy, place.z, push.xyz, bodies.size);
}

@fragment
fn fragmentMain(quad: WakeQuad) -> @location(0) vec4f {
  return vec4f(wakeImpulse(quad), 0.0, 0.0, 0.0);
}
