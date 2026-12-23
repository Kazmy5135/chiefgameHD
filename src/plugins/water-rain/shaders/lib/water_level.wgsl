// 水面有多高只问这里。平时在 y = 0，暴雨时涨起来。
#include "engine/shaders/frame.wgsl"

/** 离平静的水面多高，米；水下是负数。 */
fn heightAboveWater(position: vec3f) -> f32 {
  return position.y - frame.waterLevel;
}

/** 一个点在水里的倒影。 */
fn mirroredPoint(position: vec3f) -> vec3f {
  return vec3f(position.x, 2.0 * frame.waterLevel - position.y, position.z);
}

fn mirroredDirection(direction: vec3f) -> vec3f {
  return vec3f(direction.x, -direction.y, direction.z);
}
