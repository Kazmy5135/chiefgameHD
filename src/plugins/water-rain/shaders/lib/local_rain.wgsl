// 某处此刻的雨强。平时全场一样；暴雨到来时是一堵墙扫过来，墙的前后不同。
#include "engine/shaders/frame.wgsl"

struct RainFront {
  /** 雨墙前进的水平方向。 */
  heading: vec2f,
  /** 墙此刻沿 heading 走到哪里，米；墙有多厚。 */
  reached: f32,
  thickness: f32,
  /** 墙后面和前面的雨强。 */
  behind: f32,
  ahead: f32,
  /** 庞然大物倒下来，身子底下是干的：圆心 x、z 和半径，米；没有时半径是 0。 */
  dryPatch: vec3f,
}
@group(1) @binding(187) var<uniform> rainFront: RainFront;

fn localRain(position: vec3f) -> f32 {
  let past = dot(position.xz, rainFront.heading) - rainFront.reached;
  let rain = mix(rainFront.behind, rainFront.ahead, smoothstep(-rainFront.thickness, 0.0, past));
  let dry = rainFront.dryPatch;
  return rain * smoothstep(dry.z, dry.z + 0.5, distance(position.xz, dry.xy) + 0.5 * step(dry.z, 0.0));
}

/** 雨圈图案是按最大的雨强画的，墙还没到的地方按比例压低。 */
fn localRainShare(position: vec3f) -> f32 {
  return localRain(position) / max(rainFront.behind, 1e-3);
}
