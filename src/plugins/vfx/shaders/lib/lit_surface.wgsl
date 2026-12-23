// check: SHADOW_SAMPLES=4u
// 不透明的粒子表面怎么受光：走引擎的完整光照，再加上四周的光。
#include "engine/shaders/shading.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "plugins/vfx/shaders/lib/sprite_vertex.wgsl"
#include "plugins/vfx/shaders/lib/scene_depth.wgsl"

// 返回已预曝光的出射光
fn shadeLitSurface(sprite: Sprite, normal: vec3f, albedo: vec3f, roughness: f32) -> vec3f {
  var point: ShadingPoint;
  point.position = sprite.worldPosition;
  point.viewDepth = viewDepthOf(sprite.worldPosition);
  point.normal = normal;
  point.view = normalize(frame.cameraPosition - sprite.worldPosition);
  point.albedo = albedo;
  point.occlusion = 1.0;
  point.roughness = roughness;
  point.metallic = 0.0;
  point.pixel = sprite.position.xy;
  point.uv = sprite.position.xy * frame.inverseResolution;
  point.param = 0.0;
  point.shadingModel = SHADING_STANDARD;

  let fresnel = fresnelSchlick(specularF0(point), saturate(dot(point.normal, point.view)));
  let ambient = sampleIrradiance(point.position, point.normal) * point.albedo
    + sampleIrradiance(point.position, reflect(-point.view, point.normal)) * fresnel * (1.0 - roughness);
  return shadeDirect(point) + ambient;
}
