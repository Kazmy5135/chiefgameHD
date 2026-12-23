// 没有全局光照插件时的间接光：漫反射取辐照度体，镜面取无云天空。
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/sky.wgsl"

@group(1) @binding(0) var diffuseOutput: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var specularOutput: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    textureStore(diffuseOutput, pixel, vec4f(0.0));
    textureStore(specularOutput, pixel, vec4f(0.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  let reflected = reflect(-point.view, point.normal);
  let rough = sampleIrradiance(point.position, reflected);
  let sharp = skyRadiance(reflected) * frame.exposure;
  textureStore(diffuseOutput, pixel, vec4f(sampleIrradiance(point.position, point.normal), 1.0));
  textureStore(specularOutput, pixel, vec4f(mix(sharp, rough, sqrt(reflectionRoughness(point))), 1.0));
}
