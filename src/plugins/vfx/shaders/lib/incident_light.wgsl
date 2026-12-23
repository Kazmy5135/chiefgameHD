// check: SHADOW_SAMPLES=1u
// 某一点从每盏灯收到多少光，不涉及表面朝向；雾和汽用。
#include "engine/shaders/lights.wgsl"
#include "engine/shaders/shadows.wgsl"

struct IncidentLight {
  // 指向光源
  direction: vec3f,
  // 垂直于光线的照度，已含阴影，未预曝光
  irradiance: vec3f,
}

fn incidentSun(position: vec3f, viewDepth: f32, noise: f32) -> IncidentLight {
  let visibility = sunVisibility(position, frame.sunDirection, viewDepth, noise);
  return IncidentLight(frame.sunDirection, frame.sunIlluminance * visibility);
}

// size：取样的这一小团有多大。贴着灯时用它压住平方反比的尖峰，否则会闪
fn incidentLocal(light: Light, position: vec3f, size: f32, noise: f32) -> IncidentLight {
  let toLight = light.position - position;
  let distanceSquared = dot(toLight, toLight);
  if (distanceSquared > light.range * light.range) {
    return IncidentLight(vec3f(0.0, 1.0, 0.0), vec3f(0.0));
  }
  let direction = toLight / sqrt(max(distanceSquared, 1e-6));
  let softened = distanceSquared + light.radius * light.radius + size * size * 0.25;
  var strength = distanceFalloff(softened, light.range) * spotFalloff(light, direction);
  if (light.kind == LIGHT_RECT) {
    strength *= saturate(dot(-direction, light.direction));
  }
  if (strength <= 0.0) {
    return IncidentLight(direction, vec3f(0.0));
  }
  return IncidentLight(direction, light.intensity * strength * localVisibility(light, position, direction, noise));
}

// 依次取出这个簇里的灯：
//   var cursor = beginLights(uv, viewDepth);
//   while (nextLight(&cursor)) { let light = lights[cursor.light]; ... }
struct LightCursor {
  cluster: u32,
  word: u32,
  mask: u32,
  light: u32,
}

fn beginLights(uv: vec2f, viewDepth: f32) -> LightCursor {
  let cluster = clusterIndex(uv, viewDepth) * 2u;
  return LightCursor(cluster, 0u, clusters[cluster][0], 0u);
}

fn nextLight(cursor: ptr<function, LightCursor>) -> bool {
  while ((*cursor).mask == 0u) {
    (*cursor).word++;
    if ((*cursor).word >= 8u) {
      return false;
    }
    (*cursor).mask = clusters[(*cursor).cluster + (*cursor).word / 4u][(*cursor).word % 4u];
  }
  (*cursor).light = (*cursor).word * 32u + firstTrailingBit((*cursor).mask);
  (*cursor).mask &= (*cursor).mask - 1u;
  return true;
}
