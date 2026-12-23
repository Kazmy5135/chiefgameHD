// 浮尘：一个柔边小圆点，亮度等于它收到的直射光，光柱外面就看不见。
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

// 贴着镜头的尘会糊成一个大斑，近到多少米以内淡掉
const NEAR_FADE = vec2f(0.4, 1.2);

// 已预曝光
fn shadeMote(sprite: Sprite, particle: Particle) -> vec3f {
  let light = &particleLights[sprite.slot].axes;
  var received = vec3f(0.0);
  for (var i = 0u; i < 6u; i++) {
    received += unpackSharedExponent((*light)[i]);
  }
  let viewDepth = viewDepthOf(sprite.worldPosition);
  let dot = smoothstep(1.0, 0.2, length(sprite.local));
  let fade = sprite.curves.y * smoothstep(NEAR_FADE.x, NEAR_FADE.y, viewDepth) * sprite.coverage * sprite.coverage;
  // 有的面朝光有的侧着，边转边闪
  let twinkle = 0.35 + 1.3 * pow(0.5 + 0.5 * sin(particle.age * 2.3 + f32(particle.seed & 63u)), 4.0);
  return received * layers[particle.layer].color * layers[particle.layer].strength * dot * fade * twinkle
    * exposedThin(sprite.position.xy, viewDepth);
}
