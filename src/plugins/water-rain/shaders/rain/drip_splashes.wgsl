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
  let kind = select(SPLASH_WOOD, SPLASH_WATER, heightAboveWater(drop.position) < 0.02);
  let chance = random2(drop.seed, 9u);
  let size = dripLook.splashSize * exp2(mix(-1.2, 0.8, chance.x * chance.x)) * (0.7 + 0.9 * drop.flow);
  if (size < pixelWidth(drop.position) * 2.0) {
    return hiddenSplash();
  }
  let life = drop.sinceLanding / SPLASH_TIME;
  let brightness = dripLook.brightness * mix(0.5, 1.0, chance.x);
  return splashVertex(vertex, SplashEvent(drop.position, size, life, splashForm(kind, chance.y), drop.seed, brightness));
}
