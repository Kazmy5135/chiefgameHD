// 檐口滴水落地溅起的水花。
#include "plugins/water-rain/shaders/lib/drips.wgsl"
#include "plugins/water-rain/shaders/rain/splash_sprite.wgsl"

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Splash {
  let drop = dropAt(instance);
  if (!drop.alive || drop.sinceLanding < 0.0 || drop.sinceLanding > SPLASH_TIME) {
    return hiddenSplash();
  }
  let kind = select(SPLASH_WOOD, SPLASH_WATER, drop.position.y < 0.02);
  let height = dripLook.splashHeight * (0.7 + 0.6 * drop.flow);
  return splashVertex(vertex, drop.position, height, drop.sinceLanding / SPLASH_TIME, kind, drop.seed);
}
