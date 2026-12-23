// 给一个表面点算全部直接光。延迟光照和前向材质共用。
// 需要 define SHADOW_SAMPLES。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/shading_point.wgsl"
#include "engine/shaders/brdf.wgsl"
#include "engine/shaders/lights.wgsl"
#include "engine/shaders/shadows.wgsl"
#include "engine/shaders/area_light.wgsl"

struct LightSample {
  // 漫反射用的方向和系数；系数已含 NL
  diffuseDirection: vec3f,
  diffuse: f32,
  specularDirection: vec3f,
  // 光源的张角，弧度；加宽高光
  angularRadius: f32,
}

// 返回已预曝光的出射光
fn shadeDirect(point: ShadingPoint) -> vec3f {
  let noise = interleavedGradientNoise(point.pixel, frame.frameIndex);
  var color = shadeSun(point, noise);
  let cluster = clusterIndex(point.uv, point.viewDepth) * 2u;
  for (var word = 0u; word < 8u; word++) {
    var mask = clusters[cluster + word / 4u][word % 4u];
    while (mask != 0u) {
      let bit = firstTrailingBit(mask);
      mask &= mask - 1u;
      color += shadeLocalLight(point, lights[word * 32u + bit], noise);
    }
  }
  return color * frame.exposure;
}

fn shadeSun(point: ShadingPoint, noise: f32) -> vec3f {
  let direction = frame.sunDirection;
  let visibility = sunVisibility(point.position, point.normal, point.viewDepth, noise);
  let sample = LightSample(direction, dot(point.normal, direction), direction, 0.02);
  return respond(point, sample) * frame.sunIlluminance * visibility;
}

fn shadeLocalLight(point: ShadingPoint, light: Light, noise: f32) -> vec3f {
  let toLight = light.position - point.position;
  let distanceSquared = dot(toLight, toLight);
  if (distanceSquared > light.range * light.range) {
    return vec3f(0.0);
  }
  let direction = toLight / sqrt(distanceSquared);
  let visibility = localVisibility(light, point.position, point.normal, noise);
  if (visibility <= 0.0) {
    return vec3f(0.0);
  }
  if (light.kind == LIGHT_RECT) {
    return shadeRectLight(point, light, direction, distanceSquared) * visibility;
  }
  let falloff = distanceFalloff(distanceSquared, light.range) * spotFalloff(light, direction);
  return respond(point, sphereSample(point, toLight, direction, light.radius)) * light.intensity * falloff * visibility;
}

// 球形光源：高光朝反射线上离球最近的点取
fn sphereSample(point: ShadingPoint, toLight: vec3f, direction: vec3f, radius: f32) -> LightSample {
  let reflection = reflect(-point.view, point.normal);
  let toRay = dot(toLight, reflection) * reflection - toLight;
  let closest = toLight + toRay * saturate(radius / max(length(toRay), 1e-4));
  return LightSample(direction, dot(point.normal, direction), normalize(closest), radius / length(toLight));
}

fn shadeRectLight(point: ShadingPoint, light: Light, direction: vec3f, distanceSquared: f32) -> vec3f {
  let area = sampleRectLight(light, point.position, point.normal, reflect(-point.view, point.normal));
  if (area.diffuse <= 0.0) {
    return vec3f(0.0);
  }
  let window = distanceFalloff(distanceSquared, light.range) * distanceSquared;
  let luminance = light.intensity / (4.0 * light.halfWidth * light.halfHeight);
  // respond 里的漫反射会除以 π，这里把系数补回去
  let sample = LightSample(direction, area.diffuse * PI, area.specularDirection, area.angularRadius);
  return respond(point, sample) * luminance * window;
}

// 单位照度下这个表面朝相机反射多少
fn respond(point: ShadingPoint, light: LightSample) -> vec3f {
  let film = waterFilm(point);
  let specular = specularLobe(point, light, specularF0(point), point.roughness);
  let base = diffuseLobe(point, light) + specular;
  if (film <= 0.0) {
    return base;
  }
  let filmSpecular = specularLobe(point, light, vec3f(WATER_FILM_F0), WATER_FILM_ROUGHNESS);
  let filmFresnel = fresnelSchlick(vec3f(WATER_FILM_F0), saturate(dot(point.normal, point.view))).x;
  return base * (1.0 - film * filmFresnel) + filmSpecular * film;
}

fn diffuseLobe(point: ShadingPoint, light: LightSample) -> vec3f {
  let diffuse = diffuseColor(point) / PI;
  let nDotL = light.diffuse;
  switch point.shadingModel {
    case SHADING_SUBSURFACE: {
      // 光绕过明暗交界，偏向底色更红的部分；逆光时从薄处透出来
      let wrap = 0.5 * point.param;
      let wrapped = max((nDotL + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0);
      let through = pow(saturate(dot(point.view, -light.diffuseDirection)), 4.0) * point.param;
      let tint = pow(max(point.albedo, vec3f(1e-3)), vec3f(0.5));
      return diffuse * (max(nDotL, 0.0) + (wrapped - max(nDotL, 0.0)) * tint) + diffuse * tint * through;
    }
    case SHADING_CLOTH: {
      let halfway = normalize(light.diffuseDirection + point.view);
      let sheen = distributionCharlie(saturate(dot(point.normal, halfway)), max(point.roughness, 0.3));
      let grazing = pow5(1.0 - saturate(dot(point.normal, point.view)));
      return (diffuse + point.albedo * sheen * point.param * mix(0.1, 0.5, grazing)) * max(nDotL, 0.0);
    }
    default: {
      return diffuse * max(nDotL, 0.0);
    }
  }
}

fn specularLobe(point: ShadingPoint, light: LightSample, f0: vec3f, roughness: f32) -> vec3f {
  let direction = light.specularDirection;
  let nDotL = saturate(dot(point.normal, direction));
  if (nDotL <= 0.0) {
    return vec3f(0.0);
  }
  let halfway = normalize(direction + point.view);
  let nDotV = max(dot(point.normal, point.view), 1e-3);
  let alpha = max(roughness * roughness, 0.002);
  // 光源越大高光越宽，总能量不变
  let widened = saturate(alpha + 0.5 * light.angularRadius);
  let normalization = (alpha / widened) * (alpha / widened);
  let d = distributionGgx(saturate(dot(point.normal, halfway)), alpha) * normalization;
  let v = visibilitySmith(nDotV, nDotL, alpha);
  return fresnelSchlick(f0, saturate(dot(point.view, halfway))) * d * v * nDotL;
}
