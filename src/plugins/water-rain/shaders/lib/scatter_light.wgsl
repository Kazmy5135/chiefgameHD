// 照到雨丝、水花、滴水这类小水珠上的光。水珠主要往前散射，所以逆着灯看最亮，
// 没有灯的地方几乎看不见。返回已预曝光的亮度。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/math.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/incident_light.wgsl"

/** 一次取样代表多大一团水珠，米；贴着灯飞过时不会突然爆亮。 */
const DROP_CLOUD = 0.2;

/** Henyey-Greenstein，前向为主，再掺一点均匀的。 */
fn dropPhase(cosine: f32) -> f32 {
  const g = 0.72;
  let forward = (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * cosine, 1.5));
  return mix(0.25 / PI, forward, 0.75);
}

/**
 * viewDirection 从相机指向水珠。lampShare 是直射的灯光算几成：单颗水珠是 1；
 * 成片的水主要映着天，灯只在边上挑出一点亮，给小一些才不会整片染上灯的颜色。
 */
fn scatteredLight(position: vec3f, viewDirection: vec3f, lampShare: f32) -> vec3f {
  let up = vec3f(0.0, 1.0, 0.0);
  let ambient = (sampleIrradiance(position, up) + sampleIrradiance(position, -up)) * 0.5;
  let sun = shadowedSun(position, 0.5);
  var direct = sun.irradiance * dropPhase(dot(sun.direction, viewDirection));
  var cursor = beginLights(clusterAt(position));
  while (nextLight(&cursor)) {
    let arriving = shadowedLight(lights[cursor.light], position, DROP_CLOUD, 0.5);
    direct += arriving.irradiance * dropPhase(dot(arriving.direction, viewDirection));
  }
  return ambient + direct * lampShare * frame.exposure;
}

/** 贴着灯的水也只亮到这么多，不会烧成一条白带。 */
fn softened(light: vec3f) -> vec3f {
  const LIMIT = 1.2;
  return light / (1.0 + max(light.r, max(light.g, light.b)) / LIMIT);
}

/** 一股透明的水从四周收到的光。 */
struct WaterGlints {
  /** 边缘映着的天光。 */
  ambient: vec3f,
  /** 灯在水面上的高光有多亮，和偏在哪一侧：-1 是左边沿，1 是右边沿。 */
  lamp: vec3f,
  side: f32,
}

fn waterGlints(position: vec3f, right: vec3f) -> WaterGlints {
  let up = vec3f(0.0, 1.0, 0.0);
  let ambient = (sampleIrradiance(position, up) + sampleIrradiance(position, -up)) * 0.5;
  var lamp = frame.sunIlluminance * sunShadowAt(position, 0.5) / PI;
  var side = dot(frame.sunDirection, right) * lamp.g;
  var cursor = beginLights(clusterAt(position));
  while (nextLight(&cursor)) {
    let arriving = shadowedLight(lights[cursor.light], position, DROP_CLOUD, 0.5);
    let bright = arriving.irradiance / PI;
    lamp += bright;
    side += dot(arriving.direction, right) * bright.g;
  }
  return WaterGlints(ambient, softened(lamp * frame.exposure), side / max(lamp.g, 1e-4));
}

/**
 * 方片整片一个亮度时用：一个三角形的 flat 值取自它的头一个顶点，四个角的三角带只用到前两个，
 * 后两个不必算。
 */
fn spriteLight(vertex: u32, position: vec3f, viewDirection: vec3f, lampShare: f32) -> vec3f {
  if (vertex > 1u) {
    return vec3f(0.0);
  }
  return scatteredLight(position, viewDirection, lampShare);
}
