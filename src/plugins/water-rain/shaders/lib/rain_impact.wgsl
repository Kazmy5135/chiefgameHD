// 顺着雨的方向看，雨最先打在哪里。
#include "engine/shaders/rain_shelter.wgsl"
#include "plugins/water-rain/shaders/lib/water_level.wgsl"

struct ShelterFrame {
  inverseMatrix: mat4x4f,
  /** 一个纹素多大，米。 */
  texelSize: f32,
}
@group(1) @binding(186) var<uniform> shelterFrame: ShelterFrame;

/** 挡雨深度图上某处的世界坐标。 */
fn shelterPoint(uv: vec2f, depth: f32) -> vec3f {
  return (shelterFrame.inverseMatrix * vec4f(clipFromUv(uv), depth, 1.0)).xyz;
}

/** 本来要落在水面 aim 处的雨，实际打在哪里。什么都没碰到就是水面本身。 */
fn rainImpact(aim: vec2f) -> vec3f {
  let water = vec3f(aim.x, frame.waterLevel, aim.y);
  let uv = uvFromClip((rainShelterView.matrix * vec4f(water, 1.0)).xy);
  if (any(uv <= vec2f(0.0)) || any(uv >= vec2f(1.0))) {
    return water;
  }
  let depth = textureLoad(rainShelter, vec2i(uv * vec2f(textureDimensions(rainShelter))), 0);
  let hit = shelterPoint(uv, depth);
  return select(water, hit, heightAboveWater(hit) > 0.0);
}
