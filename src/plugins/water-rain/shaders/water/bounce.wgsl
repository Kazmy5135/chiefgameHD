// 水面把光纹反到檐底、桩子和铜壁上。
// 平的水面是镜子：照到点 X 的反射光，等于灯直接照到 X 的水中倒影 X' 的光。
// 所以拿 X' 去查灯，光锥、衰减都现成；光路与水面的交点 W 用来查光纹和阴影，
// W 上面有木板时灯照不到水，阴影自然把它挡掉。
// 输出除掉底色的亮度，a 是观察深度；由 bounce_apply.wgsl 加进画面。
// check: SHADOW_SAMPLES=4 BOUNCE_STEP=2
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/shading.wgsl"
#include "plugins/water-rain/shaders/lib/caustics.wgsl"
#include "engine/shaders/incident_light.wgsl"
#include "plugins/water-rain/shaders/lib/water_level.wgsl"
#include "plugins/water-rain/shaders/lib/wet_detail.wgsl"
#include "plugins/water-rain/shaders/water/bounce_scale.wgsl"
#include "plugins/water-rain/shaders/water/fresnel.wgsl"

/** 最多 8 个亮斑，每个占两项。 */
const GLEAM_ITEMS = 16;

struct Bounce {
  /** 近焦、远焦、图案边长。 */
  focus: vec3f,
  gain: f32,
  refractiveIndex: f32,
  /** 离水面再高就不算了，米。 */
  reach: f32,
  /** 太阳的反光最高照到水面以上几米。 */
  sunReach: f32,
  gleamCount: u32,
  /** 各亮斑的 [x, z, 半径, 强度]、[散开, 最远, 0, 0]。 */
  gleams: array<vec4f, GLEAM_ITEMS>,
}
@group(1) @binding(0) var<uniform> bounce: Bounce;

struct BouncePath {
  /** 从表面指向水面上的反光点。 */
  direction: vec3f,
  hit: vec3f,
  /** 反射率乘光纹。 */
  strength: f32,
}

/** toLight 从 X' 指向光源，朝上。 */
fn bouncePath(position: vec3f, toLight: vec3f) -> BouncePath {
  let direction = mirroredDirection(toLight);
  let travel = heightAboveWater(position) / max(toLight.y, 1e-3);
  let hit = position + direction * travel;
  let reflectance = waterFresnel(toLight.y, bounce.refractiveIndex, 0.0);
  let pattern = causticAt(bounce.focus, hit.xz, travel, 0.0);
  return BouncePath(direction, hit, reflectance * bounce.gain * pattern);
}

/** 旧铜皮的氧化层和水垢会把光散开。纯金属只在镜面方向亮，墙上就看不到光纹。 */
const TARNISH = 0.45;

fn reflectPath(point: ShadingPoint, path: BouncePath, irradiance: vec3f) -> vec3f {
  let cosine = dot(point.normal, path.direction);
  let light = LightSample(path.direction, cosine, path.direction, 0.05, 1.0);
  let scattered = point.albedo * point.metallic * TARNISH * saturate(cosine) / PI;
  return (respond(point, light) + scattered) * irradiance * path.strength;
}

/** 孔里漏下的光照出的亮斑：像水底下有一盏灯，隔着波纹往上照。 */
fn gleamLight(point: ShadingPoint, index: u32) -> vec3f {
  let place = bounce.gleams[index * 2u];
  let extent = bounce.gleams[index * 2u + 1u];
  let sun = incidentSun();
  let source = vec3f(place.x, frame.waterLevel, place.y) + mirroredDirection(sun.direction) * extent.x;
  let toSource = source - point.position;
  let total = length(toSource);
  let direction = toSource / total;
  let travel = heightAboveWater(point.position) / max(-direction.y, 1e-3);
  if (travel > extent.y || dot(point.normal, direction) <= 0.0) {
    return vec3f(0.0);
  }
  let hit = point.position + direction * travel;
  // 几束光各照一块，所以亮斑里有浓有淡。
  let patches = textureSampleLevel(wetDetail, linearRepeat, hit.xz / 9.0, 2.0).a;
  let spot = (1.0 - smoothstep(0.5, 1.0, distance(hit.xz, place.xy) / place.z)) * mix(0.08, 1.0, smoothstep(0.35, 0.7, patches));
  let widening = (total - travel) / total;
  let fade = widening * widening * (1.0 - smoothstep(0.6, 1.0, travel / extent.y));
  // 孔很小，近乎点光源，光纹不会随距离糊掉；线与线之间压暗，墙上才是一张网而不是一片亮。
  let web = causticAt(bounce.focus, hit.xz, min(travel, bounce.focus.y), 0.0);
  let pattern = web * web / (web + 1.0);
  return reflectPath(point, BouncePath(direction, hit, place.w * spot * fade * pattern), sun.irradiance);
}

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  let pixel = bouncePixel(vec2u(in.position.xy));
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    discard;
  }
  let point = loadShadingPoint(pixel);
  let height = heightAboveWater(point.position);
  // 太高、在水下、朝上背对水面的都照不到。
  if (height < 0.01 || height > bounce.reach || point.normal.y > 0.7) {
    return vec4f(0.0, 0.0, 0.0, point.viewDepth);
  }
  let below = mirroredPoint(point.position);
  let noise = interleavedGradientNoise(point.pixel, frame.frameIndex);
  var color = vec3f(0.0);

  let sun = incidentSun();
  if (height < bounce.sunReach && dot(point.normal, mirroredDirection(sun.direction)) > 0.0) {
    let path = bouncePath(point.position, sun.direction);
    color += reflectPath(point, path, sun.irradiance * sunShadowAt(path.hit, noise))
      * (1.0 - smoothstep(bounce.sunReach * 0.5, bounce.sunReach, height));
  }

  for (var i = 0u; i < bounce.gleamCount; i++) {
    color += gleamLight(point, i);
  }

  var cursor = beginLights(clusterIndex(point.uv, point.viewDepth));
  while (nextLight(&cursor)) {
    let source = lights[cursor.light];
    let arriving = incidentLight(source, below, 0.0);
    let isFacing = arriving.direction.y > 0.02 && dot(point.normal, mirroredDirection(arriving.direction)) > 0.0;
    if (!isFacing || all(arriving.irradiance <= vec3f(0.0))) {
      continue;
    }
    let path = bouncePath(point.position, arriving.direction);
    color += reflectPath(point, path, arriving.irradiance * lightShadowAt(source, path.hit, noise));
  }
  let fade = 1.0 - smoothstep(bounce.reach * 0.6, bounce.reach, height);
  return vec4f(color * frame.exposure * fade / bounceTint(point.albedo), point.viewDepth);
}
