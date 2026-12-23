// 往受力图上盖一个方块，给会推水的东西和滴水共用。
#include "plugins/water-rain/shaders/simulate/wake.wgsl"

struct WakeQuad {
  @builtin(position) position: vec4f,
  /** 离中心多远，以半径为 1。 */
  @location(0) offset: vec2f,
  /** 单位半径上的水平推力，和竖直方向的冲击。 */
  @location(1) @interpolate(flat) push: vec3f,
}

const WAKE_QUAD_REACH = 2.5;

fn wakeQuad(vertex: u32, center: vec2f, radius: f32, push: vec3f, size: f32) -> WakeQuad {
  let corner = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
  let offset = corner * WAKE_QUAD_REACH;
  let texel = center / wake.cell - vec2f(wake.origin) + offset * radius / wake.cell;
  let clip = texel / size * 2.0 - 1.0;
  return WakeQuad(vec4f(clip.x, -clip.y, 0.0, 1.0), offset, push);
}

/** 前面推高、后面拉低；竖直冲击是中间压下、周围鼓起。两项的总和都是零，水不会越推越多。 */
fn wakeImpulse(quad: WakeQuad) -> f32 {
  let square = dot(quad.offset, quad.offset);
  let bell = exp(-square);
  return dot(quad.push.xy, quad.offset) * bell + quad.push.z * (square - 1.0) * bell;
}
