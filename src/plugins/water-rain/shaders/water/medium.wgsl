// 水面以下：折射看到的东西被泥水吸掉，泥水自己被天光和灯照亮。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/math.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "plugins/water-rain/shaders/lib/scene_light.wgsl"
#include "plugins/water-rain/shaders/lib/caustics.wgsl"
#include "plugins/water-rain/shaders/water/water_look.wgsl"

@group(1) @binding(1) var background: texture_2d<f32>;
@group(1) @binding(2) var sceneDepth: texture_depth_2d;

struct Underwater {
  color: vec3f,
  /** 视线在水里走了多远；没有底时取看不透的距离。 */
  distance: f32,
}

/** 白色漫反射面放在这里会有多亮（已预曝光），给浑水和浮沫用。 */
fn diffuseLightAt(position: vec3f, normal: vec3f, noise: f32) -> vec3f {
  let sun = arrivingSun();
  var light = sun.irradiance * max(dot(normal, sun.direction), 0.0) * sunShadowAt(position, noise);
  let cluster = clusterAt(position);
  for (var word = 0u; word < LIGHT_MASK_WORDS; word++) {
    var mask = lightMask(cluster, word);
    while (mask != 0u) {
      let source = lights[word * 32u + firstTrailingBit(mask)];
      mask &= mask - 1u;
      let arriving = arrivingLight(source, position);
      let facing = dot(normal, arriving.direction);
      if (facing > 0.0 && arriving.irradiance.r > 1e-4) {
        light += arriving.irradiance * facing * lightShadowAt(source, position, noise);
      }
    }
  }
  return sampleIrradiance(position, normal) + light / PI;
}

fn screenUv(position: vec3f) -> vec2f {
  let clip = frame.viewProjection * vec4f(position, 1.0);
  return uvFromClip(clip.xy / max(clip.w, frame.near));
}

fn sceneBehind(pixel: vec2i, uv: vec2f) -> vec3f {
  let depth = textureLoad(sceneDepth, pixel, 0);
  return worldFromDepth(uv, max(depth, 1e-7));
}

fn lookUnderwater(position: vec3f, uv: vec2f, view: vec3f, normal: vec3f, surfaceLight: vec3f) -> Underwater {
  let extinction = look.absorption + look.scattering;
  // 剩不到百分之一就当看不见了。
  let opaque = 4.6 / min(extinction.r, min(extinction.g, extinction.b));
  let size = vec2f(textureDimensions(sceneDepth));
  let straight = distance(sceneBehind(vec2i(uv * size), uv), position);
  let ray = refract(-view, normal, 1.0 / look.refractiveIndex);

  // 先假设折射后走的路和直着看差不多长，投回屏幕看那里是什么。
  let aim = position + ray * min(straight, opaque);
  let bent = clamp(screenUv(aim), vec2f(0.001), vec2f(0.999));
  var sampleUv = bent;
  var hit = sceneBehind(vec2i(bent * size), bent);
  if (hit.y > 0.01) { // 投到了水面上方的东西，折射看不到它
    sampleUv = uv;
    hit = sceneBehind(vec2i(uv * size), uv);
  }
  let path = min(distance(hit, position), opaque);
  let depth = max(-hit.y, 0.0);

  let caustic = causticAt(look.causticFocus, hit.xz, depth, 1.0);
  let transmitted = exp(-extinction * (path + depth));
  let scene = textureSampleLevel(background, linearClamp, sampleUv, 0.0).rgb * mix(1.0, caustic, 0.7);
  // 均匀散射的泥水：光照进去、散射、再出来，两段都被吸收。
  let slant = 1.0 + 1.0 / max(-ray.y, 0.2);
  let glow = look.scattering / extinction * surfaceLight / (2.0 * slant)
    * (1.0 - exp(-extinction * path * slant));
  return Underwater(scene * transmitted + glow, path);
}
