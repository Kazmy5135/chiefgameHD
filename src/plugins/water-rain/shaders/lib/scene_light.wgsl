// 任意一点收到的灯光，不限于当前像素：水面反光点、雨丝、水花都要在别处查灯。
// 需要 define SHADOW_SAMPLES。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/lights.wgsl"
#include "engine/shaders/shadows.wgsl"

const LIGHT_MASK_WORDS = 8u;

struct ArrivingLight {
  /** 指向光源。 */
  direction: vec3f,
  /** 正对光源时的照度，已预曝光，没算阴影。 */
  irradiance: vec3f,
}

/** 画面外的点没有簇，取最靠边的那个，差得不会太多。 */
fn clusterAt(position: vec3f) -> u32 {
  let clip = frame.stableViewProjection * vec4f(position, 1.0);
  let depth = max(clip.w, frame.near);
  return clusterIndex(uvFromClip(clip.xy / depth), depth) * 2u;
}

/** 这一簇的第 word 段掩码，每段 32 盏灯。 */
fn lightMask(cluster: u32, word: u32) -> u32 {
  return clusters[cluster + word / 4u][word % 4u];
}

fn arrivingLight(light: Light, position: vec3f) -> ArrivingLight {
  let offset = light.position - position;
  let distanceSquared = dot(offset, offset);
  let direction = offset / sqrt(max(distanceSquared, 1e-6));
  var falloff = distanceFalloff(distanceSquared, light.range) * spotFalloff(light, direction);
  if (light.kind == LIGHT_RECT) { // 离得够远时面光等于一个朝前发光的点
    falloff *= saturate(dot(-direction, light.direction));
  }
  return ArrivingLight(direction, light.intensity * falloff * frame.exposure);
}

fn arrivingSun() -> ArrivingLight {
  return ArrivingLight(frame.sunDirection, frame.sunIlluminance * frame.exposure);
}

fn sunShadowAt(position: vec3f, noise: f32) -> f32 {
  let viewDepth = (frame.stableViewProjection * vec4f(position, 1.0)).w;
  return sunVisibility(position, frame.sunDirection, viewDepth, noise);
}

fn lightShadowAt(light: Light, position: vec3f, noise: f32) -> f32 {
  return localVisibility(light, position, normalize(light.position - position), noise);
}
