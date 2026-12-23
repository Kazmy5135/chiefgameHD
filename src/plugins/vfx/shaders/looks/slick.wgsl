// 浮在水面的一片墨或血：先聚着，边缘伸出细须，再从薄处化开。
#include "engine/shaders/brdf.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/math.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

const WATER_F0 = 0.02;
// 薄处透着水色，厚处也盖不满
const DENSITY = 2.2;
const THIN_BRIGHTNESS = 3.0;

// life：从落水到化没走了几成；tendrils：细须伸多长
fn shadeSlick(sprite: Sprite, particle: Particle, life: f32, tendrils: f32) -> vec4f {
  let layer = particle.layer;
  let seed = vec3f(f32(particle.seed & 255u) * 0.61, 0.0, 0.0);
  let reach = length(sprite.local);

  // 花纹被水里的小涡越扯越开，拉成一缕一缕的细须
  let position = sprite.worldPosition * 1.3 + seed;
  let drift = sampleCurl(position * 0.9 + vec3f(0.0, frame.time * 0.02, 0.0)) * (0.12 + 0.5 * life);
  let strands = sampleShapeNoise((position + drift) * vec3f(2.6, 1.0, 2.6)).g - 0.5;
  let wisps = sampleShapeNoise((position + drift * 1.6) * vec3f(7.0, 1.0, 7.0)).g - 0.5;
  let fringe = tendrils * sqrt(life);
  let body = 1.0 - reach / max(1.0 - 0.6 * fringe, 0.3);
  let ragged = strands * (0.6 + 2.2 * fringe) + wisps * (0.25 + 1.3 * fringe);
  let dissolve = 1.0 - sprite.curves.y;
  let amount = max(body + ragged - dissolve * 0.9, 0.0) * sprite.curves.y * smoothstep(1.0, 0.7, reach);
  let cover = 1.0 - exp(-DENSITY * amount);

  let up = vec3f(0.0, 1.0, 0.0);
  let light = sampleIrradiance(sprite.worldPosition, up);
  let viewDepth = viewDepthOf(sprite.worldPosition);
  // 墨在水皮底下：越斜着看，越被水面的反光盖住
  let toCamera = normalize(frame.cameraPosition - sprite.worldPosition);
  let seenThrough = 1.0 - fresnelSchlick(vec3f(WATER_F0), saturate(toCamera.y)).x;
  let shown = 0.85 * cover * seenThrough * exposedThin(sprite.position.xy, viewDepth);
  return vec4f(light * layers[layer].color * mix(THIN_BRIGHTNESS, 1.0, cover) * shown, shown);
}
