// 延迟光照：直接光 + 间接光 + 自发光，没有物体的像素画天空。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/shading.wgsl"
#include "engine/shaders/sky.wgsl"

@group(1) @binding(0) var output: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var ambientOcclusion: texture_2d<f32>;
@group(1) @binding(2) var diffuseIndirect: texture_2d<f32>;
@group(1) @binding(3) var specularIndirect: texture_2d<f32>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let pixel = id.xy;
  if (any(pixel >= textureDimensions(output))) {
    return;
  }
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    let sky = skyRadiance(cameraRay(pixelUv(pixel))) * frame.exposure;
    textureStore(output, pixel, vec4f(sky, 1.0));
    return;
  }
  let point = loadShadingPoint(pixel);
  let emissive = textureLoad(gEmissive, pixel, 0).rgb;
  let color = emissive + shadeDirect(point) + shadeIndirect(point);
  // 夹住极端值，免得一个亮点在时域滤波里拖很久
  textureStore(output, pixel, vec4f(min(color, vec3f(1000.0)), 1.0));
}

fn shadeIndirect(point: ShadingPoint) -> vec3f {
  let occlusion = min(textureSampleLevel(ambientOcclusion, linearClamp, point.uv, 0.0).r, point.occlusion);
  let diffuse = textureSampleLevel(diffuseIndirect, linearClamp, point.uv, 0.0).rgb;
  let specular = textureSampleLevel(specularIndirect, linearClamp, point.uv, 0.0).rgb;

  let nDotV = saturate(dot(point.normal, point.view));
  let film = waterFilm(point);
  let base = environmentBrdf(point.roughness, nDotV);
  let filmBrdf = environmentBrdf(WATER_FILM_ROUGHNESS, nDotV);
  let filmReflectance = (WATER_FILM_F0 * filmBrdf.x + filmBrdf.y) * film;
  let baseReflectance = specularF0(point) * base.x + base.y;
  let reflectance = baseReflectance * (1.0 - filmReflectance) + filmReflectance;

  let diffuseLight = diffuse * occlusion * multiBounce(point.albedo, occlusion) * diffuseColor(point);
  return diffuseLight * (1.0 - filmReflectance)
    + specular * reflectance * specularOcclusion(nDotV, occlusion, point.roughness);
}

// 浅色表面的角落会被自己反弹的光照亮一些
fn multiBounce(albedo: vec3f, occlusion: f32) -> vec3f {
  return mix(vec3f(1.0), 1.0 / (1.0 - albedo * (1.0 - occlusion)), 0.7);
}

fn specularOcclusion(nDotV: f32, occlusion: f32, roughness: f32) -> f32 {
  return saturate(pow(nDotV + occlusion, exp2(-16.0 * roughness - 1.0)) - 1.0 + occlusion);
}
