// 烧红的铁屑：颜色和亮度都由温度决定，只往画面上加光。
#include "plugins/vfx/shaders/lib/blackbody.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

fn shadeSpark(sprite: Sprite, particle: Particle) -> vec3f {
  let layer = particle.layer;
  let hottest = layers[layer].temperature;
  let temperature = hottest * sprite.curves.z;
  // 头亮尾暗：尾巴是刚才经过的地方，曝光时间内只被照到一小段
  let along = sprite.local.y * 0.5 + 0.5;
  let core = exp(-3.5 * sprite.local.x * sprite.local.x);
  let taper = smoothstep(0.0, 0.9, along) * smoothstep(1.0, 0.92, along);
  let cooled = mix(0.82, 1.0, along) * temperature;
  // 燃烧的碎屑明暗不定
  let sputter = 0.6 + 0.8 * randomFor(particle.seed, 64u + u32(particle.age * 60.0)).x;
  let radiance = layers[layer].strength * blackbodyBrightness(cooled, hottest) * sputter;
  let strength = core * taper * sprite.coverage * sprite.curves.y;
  return blackbodyColor(cooled) * radiance * strength * exposedThin(sprite.position.xy, viewDepthOf(sprite.worldPosition));
}
