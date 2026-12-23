// check: SHADOW_SAMPLES=1u
// 雾里的光柱：靠窟窿处边缘清楚，离得越远化得越开。
#include "engine/shaders/shadows.wgsl"
#include "plugins/vfx/shaders/fog/atmosphere.wgsl"

// 边最多化开多宽，米；也是找遮挡物时往旁边看多远
const MAX_SHAFT_BLUR = 0.35;

// 太阳照进来几成，每次取样非 0 即 1，几帧平均下来边就软了。random 是两个 0–1 的随机数
fn shaftVisibility(position: vec3f, random: vec2f) -> f32 {
  let angle = random.x * 2.0 * PI;
  let disk = sqrt(random.y) * vec2f(cos(angle), sin(angle));
  let away = orthonormalBasis(frame.sunDirection) * vec3f(disk, 0.0);
  // 先看挡光的东西有多远，再按远近散开取样
  let distance = max(occluderDistance(position), occluderDistance(position + away * MAX_SHAFT_BLUR));
  let blur = min(distance * atmosphere.shaftSpread, MAX_SHAFT_BLUR);
  return select(1.0, 0.0, occluderDistance(position + away * blur) > 0.0);
}

// 朝太阳看过去，挡光的东西有多远，米；没被挡就是 0
fn occluderDistance(position: vec3f) -> f32 {
  let viewDepth = (frame.stableViewProjection * vec4f(position, 1.0)).w;
  let beyond = vec4f(viewDepth) > sunShadow.splits;
  let cascade = u32(beyond.x) + u32(beyond.y) + u32(beyond.z) + u32(beyond.w);
  if (cascade >= u32(SUN_CASCADES)) {
    return 0.0;
  }
  let matrix = sunShadow.matrices[cascade];
  let clip = matrix * vec4f(position, 1.0);
  let texel = vec2i(uvFromClip(clip.xy) * vec2f(textureDimensions(sunShadowMap)));
  let nearest = textureLoad(sunShadowMap, texel, cascade, 0);
  // 朝太阳走一米，深度变多少
  let depthPerMetre = (matrix * vec4f(frame.sunDirection, 0.0)).z;
  let distance = (nearest - clip.z) / depthPerMetre;
  return select(0.0, distance, distance > sunShadow.texelSizes[cascade] * 1.5);
}
