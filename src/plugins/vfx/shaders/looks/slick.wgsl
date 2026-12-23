// 浮在水面的一片墨或血：先聚着，边缘伸出细须，再从薄处化开。
#include "engine/shaders/brdf.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/math.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

const WATER_F0 = 0.02;

fn shadeSlick(sprite: Sprite, particle: Particle) -> vec4f {
  let layer = particle.layer;
  let life = lifeFraction(particle);
  let seed = vec3f(f32(particle.seed & 255u) * 0.61, 0.0, 0.0);
  let reach = length(sprite.local);

  // 细须：把花纹沿半径拉长，越往外拉得越开，随时间慢慢长出来
  let position = sprite.worldPosition * 1.7 + seed;
  let warp = (sampleShapeNoise(position * 0.6 + vec3f(0.0, frame.time * 0.03, 0.0)).rgb - 0.5) * (0.5 + 1.5 * life);
  let strands = sampleShapeNoise(position + warp);
  let fringe = layers[layer].look.x * sqrt(life);
  let body = 1.0 - reach / max(1.0 - fringe, 0.2);
  let thickness = body + (strands.g * 1.5 + strands.a * 0.5 - 0.75) * (0.35 + fringe * 1.6);
  let dissolve = 1.0 - sprite.curves.y;
  let cover = smoothstep(0.0, 0.35, thickness - dissolve * 1.1) * smoothstep(1.0, 0.85, reach);

  let up = vec3f(0.0, 1.0, 0.0);
  let light = sampleIrradiance(sprite.worldPosition, up);
  let viewDepth = viewDepthOf(sprite.worldPosition);
  // 墨在水皮底下：越斜着看，越被水面的反光盖住
  let toCamera = normalize(frame.cameraPosition - sprite.worldPosition);
  let seenThrough = 1.0 - fresnelSchlick(vec3f(WATER_F0), saturate(toCamera.y)).x;
  return vec4f(light * layers[layer].color, cover * seenThrough * exposedThin(sprite.position.xy, viewDepth));
}
