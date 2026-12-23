// check: SHADOW_SAMPLES=4u
// 画热气和汽以外的粒子。一次绘制里火花、墨、碎块混着按远近排好，靠预乘混合各得其所：
// 不透明度为 0 的只加光，为 1 的完全盖住身后。汽已经先画好了，这里按身前有多少汽压暗。
// 新外观在 looks/ 加一个文件、在这里加一个分支。
#include "engine/shaders/fog.wgsl"
#include "plugins/vfx/shaders/lib/smoke_layer.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/looks/spark.wgsl"
#include "plugins/vfx/shaders/looks/liquid.wgsl"
#include "plugins/vfx/shaders/looks/flame.wgsl"
#include "plugins/vfx/shaders/looks/mote.wgsl"
#include "plugins/vfx/shaders/looks/chunk.wgsl"
#include "plugins/vfx/shaders/looks/slick.wgsl"

@group(1) @binding(3) var smokeMoments: texture_2d<f32>;

@fragment
fn particleFragment(sprite: Sprite) -> @location(0) vec4f {
  let footprint = Footprint(dpdx(sprite.local), dpdy(sprite.local));
  let particle = particles[sprite.slot];
  let uv = sprite.position.xy * frame.inverseResolution;
  let viewDepth = viewDepthOf(sprite.worldPosition);
  let moments = textureSampleLevel(smokeMoments, linearClamp, uv, 0.0).xyz;
  return shadeParticle(sprite, particle, footprint, uv, viewDepth) * transmittanceBefore(viewDepth, moments);
}

fn shadeParticle(sprite: Sprite, particle: Particle, footprint: Footprint, uv: vec2f, viewDepth: f32) -> vec4f {
  switch layers[particle.layer].kind {
    case KIND_LIQUID: {
      return covering(shadeLiquid(sprite, particle, footprint), uv, viewDepth);
    }
    case KIND_CHUNK: {
      return covering(shadeChunk(sprite, particle, footprint), uv, viewDepth);
    }
    case KIND_SLICK: {
      return covering(shadeSlick(sprite, particle), uv, viewDepth);
    }
    case KIND_SPARK: {
      return glowing(shadeSpark(sprite, particle) * frame.exposure, uv, viewDepth);
    }
    case KIND_MOTE: {
      return glowing(shadeMote(sprite, particle), uv, viewDepth);
    }
    default: {
      return glowing(shadeFlame(sprite, particle) * frame.exposure, uv, viewDepth);
    }
  }
}

fn covering(color: vec4f, uv: vec2f, viewDepth: f32) -> vec4f {
  return vec4f(applyFog(color.rgb, uv, viewDepth) * color.a, color.a);
}

// 只加光的东西不带雾色，雾已经画在身后了。radiance 已预曝光
fn glowing(radiance: vec3f, uv: vec2f, viewDepth: f32) -> vec4f {
  let transmittance = textureSampleLevel(fogVolume, linearClamp, vec3f(uv, fogSliceFromDepth(viewDepth)), 0.0).a;
  return vec4f(radiance * transmittance, 0.0);
}
