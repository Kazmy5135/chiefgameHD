// 热气：把身后的画面推来推去。在其他粒子之前画，所以不会扭曲汽团本身。
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

@group(1) @binding(3) var background: texture_2d<f32>;

@fragment
fn hazeFragment(sprite: Sprite) -> @location(0) vec4f {
  let particle = particles[sprite.slot];
  let viewDepth = viewDepthOf(sprite.worldPosition);
  let falloff = saturate(1.0 - dot(sprite.local, sprite.local));
  let mask = falloff * falloff * sprite.curves.y * exposedFraction(sceneDepthAt(sprite.position.xy), viewDepth, sprite.extent.x * 0.5);

  let flow = sprite.worldPosition * 9.0 - vec3f(0.0, frame.time * 5.0, 0.0);
  let wobble = vec2f(sampleShapeNoise(flow).b, sampleShapeNoise(flow + vec3f(2.7, 5.1, 1.3)).b) - 0.5;
  let aspect = vec2f(frame.resolution.y * frame.inverseResolution.x, 1.0);
  let offset = wobble * aspect * layers[particle.layer].strength * mask / max(viewDepth, 0.5);

  let pixel = sprite.position.xy + offset * frame.resolution;
  // 不能把站在热气前面的东西也扯进来
  let isBehind = sceneDepthAt(clamp(pixel, vec2f(0.0), frame.resolution - 1.0)) > viewDepth;
  let source = select(sprite.position.xy, pixel, isBehind) * frame.inverseResolution;
  return vec4f(textureSampleLevel(background, linearClamp, source, 0.0).rgb, 1.0) * f32(mask > 0.002);
}
