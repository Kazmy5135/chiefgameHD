// 水面上取间接光该站在哪里。
#include "engine/shaders/frame.wgsl"

/**
 * 辐照度体一格一米多，贴着墙的水面取样会混进墙外的天光，封闭的筒里水就发亮。
 * 往镜头这边和往上各挪半格，那里看得见水面，一定在墙里头。
 */
fn openAirAbove(position: vec3f) -> vec3f {
  let toEye = frame.cameraPosition.xz - position.xz;
  let shift = toEye * min(0.8 / max(length(toEye), 1e-4), 1.0);
  return position + vec3f(shift.x, 0.8, shift.y);
}
