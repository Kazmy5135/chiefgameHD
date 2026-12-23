// 水滴落在静水上荡开的圈。推水模拟只管镜头近处，远处的靠它：平贴水面，只画映着天光的那道亮边。
// 那道边是反光，和水面一样斜着看才亮；从高处往下看几乎没有。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/billboard.wgsl"
#include "plugins/water-rain/shaders/lib/drips.wgsl"
#include "plugins/water-rain/shaders/lib/scatter_light.wgsl"
#include "plugins/water-rain/shaders/water/fresnel.wgsl"

const RING_TIME = 1.6;
/** 荡到多远，米。 */
const RING_RADIUS = 1.4;

struct Ring {
  @builtin(position) position: vec4f,
  @location(0) offset: vec2f,
  @location(1) @interpolate(flat) light: vec3f,
  @location(2) @interpolate(flat) life: f32,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Ring {
  let drop = dropAt(instance);
  let life = drop.sinceLanding / RING_TIME;
  if (!drop.alive || life < 0.0 || life > 1.0 || heightAboveWater(drop.position) > 0.02) {
    return Ring(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0);
  }
  let offset = quadCorner(vertex) * RING_RADIUS;
  let position = vec3f(drop.position.x + offset.x, frame.waterLevel + 0.015, drop.position.z + offset.y);
  let view = normalize(frame.cameraPosition - position);
  let light = spriteLight(vertex, position, -view, 0.5) * waterFresnel(view.y, 1.33, 0.0);
  return Ring(frame.viewProjection * vec4f(position, 1.0), offset, light * dripLook.brightness, life);
}

@fragment
fn fragmentMain(ring: Ring) -> @location(0) vec4f {
  let radius = length(ring.offset);
  let front = RING_RADIUS * sqrt(ring.life) * 0.85;
  // 斜着看，前后方向的一个像素能盖住好几十厘米；比它细的圈画宽、按比例变淡。
  let pixel = fwidth(radius);
  var coverage = 0.0;
  for (var i = 0; i < 3; i++) {
    let width = 0.05 + 0.02 * f32(i);
    let drawn = max(width, pixel);
    let offset = (radius - front * (1.0 - 0.3 * f32(i))) / drawn;
    coverage += exp(-offset * offset) * width / drawn * (1.0 - 0.3 * f32(i));
  }
  // 远处的圈比像素细得多，一滴接一滴叠起来只剩一片白，看不出是圈，压淡。
  let legible = mix(1.0, 0.12, smoothstep(0.06, 0.35, pixel));
  let amount = legible * min(coverage, 1.0) * (1.0 - ring.life) * smoothstep(RING_RADIUS, RING_RADIUS * 0.8, radius);
  return vec4f(ring.light * amount, amount * 0.4);
}
