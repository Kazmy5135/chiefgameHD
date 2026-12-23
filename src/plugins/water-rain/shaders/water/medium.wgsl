// 水面以下：折射看到的东西被泥水吸掉，泥水自己被天光和灯照亮。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/math.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "engine/shaders/incident_light.wgsl"
#include "plugins/water-rain/shaders/lib/caustics.wgsl"
#include "plugins/water-rain/shaders/lib/open_air.wgsl"
#include "plugins/water-rain/shaders/lib/water_level.wgsl"
#include "plugins/water-rain/shaders/lib/wet_detail.wgsl"
#include "plugins/water-rain/shaders/water/water_look.wgsl"

@group(1) @binding(1) var background: texture_2d<f32>;
@group(1) @binding(2) var sceneDepth: texture_depth_2d;

struct Underwater {
  color: vec3f,
  /** 视线在水里走了多远；没有底时取看不透的距离。 */
  distance: f32,
}

/** 白色漫反射面放在这里会有多亮（已预曝光），给浑水、浮沫和水雾用。 */
struct DiffuseLight {
  /** 天光和四周反过来的光。 */
  ambient: vec3f,
  /** 主光和灯直接照到的。 */
  direct: vec3f,
  /** 主光有几成照得到这里。 */
  sunVisible: f32,
}

fn diffuseLightAt(position: vec3f, normal: vec3f, noise: f32) -> DiffuseLight {
  let sun = incidentSun();
  let sunVisible = sunShadowAt(position, noise);
  var direct = sun.irradiance * max(dot(normal, sun.direction), 0.0) * sunVisible;
  var cursor = beginLights(clusterAt(position));
  while (nextLight(&cursor)) {
    let source = lights[cursor.light];
    let arriving = incidentLight(source, position, 0.0);
    let facing = dot(normal, arriving.direction);
    if (facing > 0.0 && any(arriving.irradiance > vec3f(0.0))) {
      direct += arriving.irradiance * facing * lightShadowAt(source, position, noise);
    }
  }
  return DiffuseLight(sampleIrradiance(openAirAbove(position), normal), direct * frame.exposure / PI, sunVisible);
}

fn screenUv(position: vec3f) -> vec2f {
  let clip = frame.viewProjection * vec4f(position, 1.0);
  return uvFromClip(clip.xy / max(clip.w, frame.near));
}

fn sceneBehind(pixel: vec2i, uv: vec2f) -> vec3f {
  let depth = textureLoad(sceneDepth, pixel, 0);
  return worldFromDepth(uv, max(depth, 1e-7));
}

/** 浅处的淡泥一片浓一片淡。紧贴水面的一圈不算，不然每根桩子都镶一道边。 */
fn siltCover(position: vec2f, depth: f32) -> f32 {
  let shallow = smoothstep(0.03, 0.09, depth) * (1.0 - smoothstep(0.35 * look.siltDepth, look.siltDepth, depth));
  if (shallow <= 0.0) {
    return 0.0;
  }
  let patches = textureSampleLevel(wetDetail, linearRepeat, position / 4.7, 0.0).a;
  return look.siltAmount * shallow * mix(0.45, 1.0, patches);
}

fn lookUnderwater(position: vec3f, uv: vec2f, view: vec3f, normal: vec3f, light: DiffuseLight) -> Underwater {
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
  if (heightAboveWater(hit) > 0.01) { // 投到了水面上方的东西，折射看不到它
    sampleUv = uv;
    hit = sceneBehind(vec2i(uv * size), uv);
  }
  let path = min(distance(hit, position), opaque);
  let depth = max(-heightAboveWater(hit), 0.0);

  let caustic = causticAt(look.causticFocus, hit.xz, depth, 1.0);
  let transmitted = exp(-extinction * (path + depth));
  let scene = textureSampleLevel(background, linearClamp, sampleUv, 0.0).rgb * mix(1.0, caustic, 0.7);
  // 均匀散射的泥水：光照进去、散射、再出来，两段都被吸收。
  let slant = 1.0 + 1.0 / max(-ray.y, 0.2);
  let entering = light.direct + light.ambient * look.skyGlow;
  let glow = look.scattering / extinction * entering / (2.0 * slant)
    * (1.0 - exp(-extinction * path * slant));
  let silt = siltCover(hit.xz, depth);
  return Underwater(mix(scene * transmitted + glow, look.siltColor * (light.ambient + light.direct), silt), path);
}
