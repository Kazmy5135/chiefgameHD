// check: SHADOW_SAMPLES=4u
// 画热气和汽以外的粒子。一次绘制里火花、墨、碎块混着按远近排好，颜色都预乘过，各得其所：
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
#include "plugins/vfx/shaders/looks/coating.wgsl"

// 落进水里的一滴墨，化开时细须伸多长
const AFLOAT_TENDRILS = 0.8;

@group(1) @binding(3) var smokeMoments: texture_2d<f32>;

@fragment
fn particleFragment(sprite: Sprite) -> @location(0) vec4f {
  let footprint = Footprint(dpdx(sprite.local), dpdy(sprite.local));
  let particle = particles[sprite.slot];
  let uv = sprite.position.xy * frame.inverseResolution;
  // 贴在表面上的一层，远近看表面，不看它的中心
  let isCoating = layers[particle.layer].kind == KIND_COATING;
  let viewDepth = select(viewDepthOf(sprite.worldPosition), sceneDepthAt(sprite.position.xy), isCoating);
  let shaded = shadeParticle(sprite, particle, footprint, uv);
  let moments = textureSampleLevel(smokeMoments, linearClamp, uv, 0.0).xyz;
  return behindFog(shaded, uv, viewDepth) * transmittanceBefore(viewDepth, moments);
}

// rgb 是预乘、预曝光过的亮度，a 是盖住身后多少
fn shadeParticle(sprite: Sprite, particle: Particle, footprint: Footprint, uv: vec2f) -> vec4f {
  let layer = particle.layer;
  switch layers[layer].kind {
    case KIND_LIQUID: {
      if (particle.contact == CONTACT_AFLOAT) {
        return shadeSlick(sprite, particle, contactFraction(particle), AFLOAT_TENDRILS);
      }
      return shadeLiquid(sprite, particle, footprint);
    }
    case KIND_CHUNK: {
      return shadeChunk(sprite, particle, footprint);
    }
    case KIND_SLICK: {
      return shadeSlick(sprite, particle, lifeFraction(particle), layers[layer].look.x);
    }
    case KIND_COATING: {
      return shadeCoating(sprite, particle, uv);
    }
    case KIND_SPARK: {
      return vec4f(shadeSpark(sprite, particle) * frame.exposure, 0.0);
    }
    case KIND_MOTE: {
      return vec4f(shadeMote(sprite, particle), 0.0);
    }
    default: {
      return vec4f(shadeFlame(sprite, particle) * frame.exposure, 0.0);
    }
  }
}

// 雾自己的亮度只按盖住的那部分算：没盖住的地方，雾已经画在身后了
fn behindFog(color: vec4f, uv: vec2f, viewDepth: f32) -> vec4f {
  let fog = textureSampleLevel(fogVolume, linearClamp, vec3f(uv, fogSliceFromDepth(viewDepth)), 0.0);
  return vec4f(color.rgb * fog.a + fog.rgb * color.a, color.a);
}
