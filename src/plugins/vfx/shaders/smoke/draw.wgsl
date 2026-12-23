// 画汽和烟，从后往前叠在缩小的图上。
#include "engine/shaders/fog.wgsl"
#include "plugins/vfx/shaders/lib/smoke_layer.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/looks/smoke.wgsl"

@group(1) @binding(6) var smokeDepth: texture_2d<f32>;

@fragment
fn smokeFragment(sprite: Sprite) -> SmokeLayer {
  let footprint = Footprint(dpdx(sprite.local), dpdy(sprite.local));
  let viewDepth = viewDepthOf(sprite.worldPosition);
  let sceneDepth = textureLoad(smokeDepth, vec2u(sprite.position.xy), 0).r;
  let shaded = shadeSmoke(sprite, particles[sprite.slot], footprint, sceneDepth);
  let uv = sprite.position.xy / vec2f(textureDimensions(smokeDepth));
  return smokeLayer(applyFog(shaded.rgb, uv, viewDepth), shaded.a, viewDepth);
}
