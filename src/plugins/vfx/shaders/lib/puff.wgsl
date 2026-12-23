// 汽团、碎块的朝向。受光和绘制两处要用同一套轴，六个方向的光才对得上贴图。
#include "plugins/vfx/shaders/lib/particle.wgsl"
#include "plugins/vfx/shaders/lib/sprite.wgsl"

// 比这还慢就看不出拉长了，米
const SHORTEST_STREAK = 0.02;

// 平时随便转个角度；会拉长的，让 +Y 在画面上顺着去的方向
fn puffBasis(particle: Particle) -> SpriteBasis {
  let isMirrored = (particle.seed & 2u) != 0u;
  let streak = layers[particle.layer].streak;
  if (streak == 0.0) {
    return cameraFacingBasis(particle.position, particle.rotation, isMirrored);
  }
  let level = cameraFacingBasis(particle.position, 0.0, false);
  let across = dot(particle.velocity, level.right);
  let along = dot(particle.velocity, level.up);
  if (length(vec2f(across, along)) * streak < SHORTEST_STREAK) {
    return cameraFacingBasis(particle.position, 0.0, isMirrored);
  }
  return cameraFacingBasis(particle.position, atan2(-across, along), isMirrored);
}
