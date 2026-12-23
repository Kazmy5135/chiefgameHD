// 水面把光纹反到檐底、桩子和铜壁上。
// 平的水面是镜子：照到点 X 的反射光，等于灯直接照到 X 的水中倒影 X' 的光。
// 所以拿 X' 去查灯，光锥、衰减都现成；光路与水面的交点 W 用来查光纹和阴影，
// W 上面有木板时灯照不到水，阴影自然把它挡掉。
#include "engine/shaders/fullscreen.wgsl"
#include "engine/shaders/gbuffer.wgsl"
#include "engine/shaders/shading.wgsl"
#include "plugins/water-rain/shaders/lib/caustics.wgsl"
#include "plugins/water-rain/shaders/lib/scene_light.wgsl"
#include "plugins/water-rain/shaders/water/fresnel.wgsl"

struct Bounce {
  /** 近焦、远焦、图案边长。 */
  focus: vec3f,
  gain: f32,
  refractiveIndex: f32,
  /** 离水面再高就不算了，米。 */
  reach: f32,
}
@group(1) @binding(0) var<uniform> bounce: Bounce;

fn mirrored(value: vec3f) -> vec3f {
  return value * vec3f(1.0, -1.0, 1.0);
}

struct BouncePath {
  /** 从表面指向水面上的反光点。 */
  direction: vec3f,
  hit: vec3f,
  /** 反射率乘光纹。 */
  strength: f32,
}

/** toLight 从 X' 指向光源，朝上。 */
fn bouncePath(position: vec3f, toLight: vec3f) -> BouncePath {
  let direction = mirrored(toLight);
  let travel = position.y / max(toLight.y, 1e-3);
  let hit = position + direction * travel;
  let reflectance = waterFresnel(toLight.y, bounce.refractiveIndex, 0.0);
  let pattern = causticAt(bounce.focus, hit.xz, travel, 0.0);
  return BouncePath(direction, hit, reflectance * bounce.gain * pattern);
}

fn reflectPath(point: ShadingPoint, path: BouncePath, irradiance: vec3f) -> vec3f {
  let light = LightSample(path.direction, dot(point.normal, path.direction), path.direction, 0.05);
  return respond(point, light) * irradiance * path.strength;
}

@fragment
fn fragmentMain(in: FullscreenVertex) -> @location(0) vec4f {
  let pixel = vec2u(in.position.xy);
  if (textureLoad(gDepth, pixel, 0) == 0.0) {
    discard;
  }
  let point = loadShadingPoint(pixel);
  // 太高、在水下、朝上背对水面的都照不到。
  if (point.position.y < 0.01 || point.position.y > bounce.reach || point.normal.y > 0.7) {
    discard;
  }
  let below = mirrored(point.position);
  let noise = interleavedGradientNoise(point.pixel, frame.frameIndex);
  var color = vec3f(0.0);

  let sun = arrivingSun();
  if (dot(point.normal, mirrored(sun.direction)) > 0.0) {
    let path = bouncePath(point.position, sun.direction);
    color += reflectPath(point, path, sun.irradiance * sunShadowAt(path.hit, noise));
  }

  let cluster = clusterIndex(point.uv, point.viewDepth) * 2u;
  for (var word = 0u; word < LIGHT_MASK_WORDS; word++) {
    var mask = lightMask(cluster, word);
    while (mask != 0u) {
      let source = lights[word * 32u + firstTrailingBit(mask)];
      mask &= mask - 1u;
      let arriving = arrivingLight(source, below);
      let isFacing = arriving.direction.y > 0.02 && dot(point.normal, mirrored(arriving.direction)) > 0.0;
      if (!isFacing || max(arriving.irradiance.r, arriving.irradiance.g) < 1e-4) {
        continue;
      }
      let path = bouncePath(point.position, arriving.direction);
      color += reflectPath(point, path, arriving.irradiance * lightShadowAt(source, path.hit, noise));
    }
  }
  let fade = 1.0 - smoothstep(bounce.reach * 0.6, bounce.reach, point.position.y);
  return vec4f(color * fade, 0.0);
}
