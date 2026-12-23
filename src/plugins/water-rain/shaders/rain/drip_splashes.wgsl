// 檐口滴水落地溅起的水花。
// check: SHADOW_SAMPLES=1
#include "plugins/water-rain/shaders/lib/drips.wgsl"
#include "plugins/water-rain/shaders/rain/splash_sprite.wgsl"

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Splash {
  let drop = dropAt(instance);
  if (!drop.alive || drop.sinceLanding < 0.0 || drop.sinceLanding > SPLASH_TIME) {
    return hiddenSplash();
  }
  let kind = select(SPLASH_WOOD, SPLASH_WATER, drop.position.y < 0.02);
  let size = random2(drop.seed, 9u).x;
  let height = dripLook.splashHeight * (0.25 + 0.75 * size * size) * (0.6 + 0.6 * drop.flow);
  if (height < pixelWidth(drop.position) * 2.0) {
    return hiddenSplash();
  }
  return splashVertex(vertex, drop.position, height, drop.sinceLanding / SPLASH_TIME, kind, drop.seed, dripLook.brightness);
}
