// 任意一点收到的灯光，不涉及表面朝向：雾、汽、雨丝、水花、水面反光都用它。
// 遍历灯用 lights.wgsl 的 beginLights / nextLight。需要 define SHADOW_SAMPLES。
// check: SHADOW_SAMPLES=1
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/lights.wgsl"
#include "engine/shaders/shadows.wgsl"

struct IncidentLight {
  // 指向光源
  direction: vec3f,
  // 正对光源时的照度，没算阴影，未预曝光
  irradiance: vec3f,
}

fn incidentSun() -> IncidentLight {
  return IncidentLight(frame.sunDirection, frame.sunIlluminance);
}

// size：取样的这一小团有多大，米。贴着灯时用它压住平方反比的尖峰，否则会闪；一个点就给 0
fn incidentLight(light: Light, position: vec3f, size: f32) -> IncidentLight {
  let toLight = light.position - position;
  let distanceSquared = dot(toLight, toLight);
  let direction = toLight / sqrt(max(distanceSquared, 1e-6));
  let softened = distanceSquared + light.radius * light.radius + size * size * 0.25;
  var falloff = distanceFalloff(softened, light.range) * spotFalloff(light, direction);
  // 离得够远时面光等于一个朝前发光的点
  if (light.kind == LIGHT_RECT) {
    falloff *= saturate(dot(-direction, light.direction));
  }
  return IncidentLight(direction, light.intensity * falloff);
}

// 没有表面，就把指向光的方向当法线，采样圆盘正对着光。noise 是 0–1 的随机数
fn sunShadowAt(position: vec3f, noise: f32) -> f32 {
  let viewDepth = (frame.stableViewProjection * vec4f(position, 1.0)).w;
  return sunVisibility(position, frame.sunDirection, viewDepth, noise);
}

fn lightShadowAt(light: Light, position: vec3f, noise: f32) -> f32 {
  return localVisibility(light, position, normalize(light.position - position), noise);
}

// 上面两样乘好阴影的版本；照不到的灯不查阴影
fn shadowedSun(position: vec3f, noise: f32) -> IncidentLight {
  return IncidentLight(frame.sunDirection, frame.sunIlluminance * sunShadowAt(position, noise));
}

fn shadowedLight(light: Light, position: vec3f, size: f32, noise: f32) -> IncidentLight {
  var incident = incidentLight(light, position, size);
  if (any(incident.irradiance > vec3f(0.0))) {
    incident.irradiance *= lightShadowAt(light, position, noise);
  }
  return incident;
}
