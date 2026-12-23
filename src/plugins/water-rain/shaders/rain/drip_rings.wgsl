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
/** 圈比平水面高出多少来和水浪比深度，米。浪高过它才挡得住圈，不然每道浪都切出一条硬边。 */
const WAVE_CLEARANCE = 0.08;
/** 斜着看时，为了这点高度最多往镜头挪多远，米；再远就会透过木桩。 */
const MAX_NUDGE = 0.3;
/** 圈最亮的地方，映出天光的几成。 */
const SHEEN = 0.65;

struct Ring {
  @builtin(position) position: vec4f,
  @location(0) offset: vec2f,
  @location(1) @interpolate(flat) light: vec3f,
  @location(2) @interpolate(flat) life: f32,
  /** 从镜头指向圈心的水平方向。 */
  @location(3) @interpolate(flat) away: vec2f,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Ring {
  let drop = dropAt(instance);
  let life = drop.sinceLanding / RING_TIME;
  if (!drop.alive || life < 0.0 || life > 1.0 || heightAboveWater(drop.position) > 0.02) {
    return Ring(vec4f(0.0, 0.0, -1.0, 1.0), vec2f(0.0), vec3f(0.0), 0.0, vec2f(0.0));
  }
  // 整圈用圈心的一份光：flat 的值取自每个三角形的第一个顶点，按各自的角算，两半就不一样亮。
  let center = vec3f(drop.position.x, frame.waterLevel, drop.position.z);
  let view = normalize(frame.cameraPosition - center);
  let light = spriteLight(vertex, center, -view, 0.5) * waterFresnel(view.y, 1.33, 0.0);
  let offset = quadCorner(vertex) * RING_RADIUS;
  let position = center + vec3f(offset.x, 0.0, offset.y);
  let toEye = normalize(frame.cameraPosition - position);
  var clip = frame.viewProjection * vec4f(position, 1.0);
  let nudged = frame.viewProjection * vec4f(position + toEye * min(WAVE_CLEARANCE / max(toEye.y, 0.01), MAX_NUDGE), 1.0);
  clip.z = nudged.z / nudged.w * clip.w; // 只改深度，画的位置不动
  return Ring(clip, offset, light * dripLook.brightness, life, normalize(-view.xz + vec2f(1e-6, 0.0)));
}

@fragment
fn fragmentMain(ring: Ring) -> @location(0) vec4f {
  let radius = length(ring.offset);
  let front = RING_RADIUS * sqrt(ring.life) * 0.85;
  // 斜着看，前后方向的一个像素能盖住好几十厘米；比它细的圈画宽、按比例变淡。
  let pixel = fwidth(radius);
  var coverage = 0.0;
  for (var i = 0; i < 3; i++) {
    let width = 0.018 + 0.01 * f32(i);
    let drawn = max(width, pixel);
    let crest = front * (1.0 - 0.3 * f32(i));
    let offset = (radius - crest) / drawn;
    // 刚落下时几道圈还挤在一起，叠起来是一块实心的盘；分得开了才画。
    let apart = smoothstep(3.0, 8.0, crest / drawn);
    coverage += exp(-offset * offset) * width / drawn * (1.0 - 0.3 * f32(i)) * apart;
  }
  // 远侧的坡朝着天，斜着映出一道亮边；近侧几乎不亮。
  let facing = dot(ring.offset / max(radius, 1e-4), ring.away);
  let rim = mix(0.12, 1.0, smoothstep(-0.3, 0.9, facing));
  // 远处的圈比像素细得多，一滴接一滴叠起来只剩一片白，看不出是圈，压淡。
  let legible = mix(1.0, 0.12, smoothstep(0.06, 0.35, pixel));
  let spent = (1.0 - ring.life) * (1.0 - ring.life);
  let amount = SHEEN * rim * legible * spent * min(coverage, 1.0) * smoothstep(RING_RADIUS, RING_RADIUS * 0.8, radius);
  return vec4f(ring.light * amount, amount * 0.4);
}
