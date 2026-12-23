// 水面此刻的形状：起伏、雨圈、冒泡、物体推出的波、油膜，合在一处。
// 画水面、画焦散、顶点位移都用这里，三者看到的是同一片水。
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/rain_shelter.wgsl"
#include "plugins/water-rain/shaders/lib/local_rain.wgsl"
#include "plugins/water-rain/shaders/lib/patches.wgsl"
#include "plugins/water-rain/shaders/lib/wet_detail.wgsl"

const MAX_BOIL_SPOTS = 16;

struct WaterSurface {
  /** 推水模拟窗口最小角的世界坐标。 */
  wakeOrigin: vec2f,
  wakeExtent: f32,
  ringTile: f32,
  swellTile: f32,
  boilTile: f32,
  /** 没放冒泡点的地方，随机冒泡的面积比例。 */
  ambientBoil: f32,
  boilSpotCount: u32,
  filmCoverage: f32,
  /** 油膜底下还剩多少细波。 */
  filmDamping: f32,
  /** 风吹的方向除以条纹的长，和横过来的方向除以条纹的宽。 */
  gustAlong: vec2f,
  gustAcross: vec2f,
  gustStrength: f32,
  /** 背风的圆：x、z、半径。 */
  lee: vec3f,
  /** x、z、半径、强度。 */
  boilSpots: array<vec4f, MAX_BOIL_SPOTS>,
}
@group(1) @binding(180) var<uniform> waterSurface: WaterSurface;
/** 高度、竖直速度、坡度 x、坡度 z。 */
@group(1) @binding(182) var wakeMap: texture_2d<f32>;

struct WaterShape {
  ripples: Ripples,
  /** 翻滚的程度，0–1。 */
  boil: f32,
  bubble: f32,
  foam: f32,
  /** 油膜有多厚实，0–1。 */
  film: f32,
  /** 这里此刻被雨砸得多厉害，0–1。 */
  rain: f32,
}

fn boilAmount(position: vec2f) -> f32 {
  let noise = textureSampleLevel(wetDetail, linearRepeat, position / 41.0, 0.0).a;
  var amount = smoothstep(1.0 - waterSurface.ambientBoil, 1.06 - waterSurface.ambientBoil, noise);
  for (var i = 0u; i < waterSurface.boilSpotCount; i++) {
    let spot = waterSurface.boilSpots[i];
    // 边沿用噪声咬碎，不是一个正圆。
    let distance = length(position - spot.xy) / spot.z + (noise - 0.5) * 0.9;
    amount = max(amount, spot.w * (1.0 - smoothstep(0.45, 1.0, distance)));
  }
  return amount;
}

fn filmAmount(position: vec2f, boil: f32) -> f32 {
  let drift = vec2f(0.021, 0.013) * frame.time;
  let warp = textureSampleLevel(wetDetail, linearRepeat, position / 11.0 - drift * 0.05, 0.0).ra - 0.5;
  let noise = textureSampleLevel(wetDetail, linearRepeat, (position + drift + warp * 2.4) / 23.0, 0.0).a;
  let threshold = 1.0 - waterSurface.filmCoverage;
  return smoothstep(threshold - 0.06, threshold + 0.1, noise) * (1.0 - boil);
}

/** 阵风扫过的地方细波更陡，远看是一条条深浅。返回起伏该乘几倍。 */
fn gustAmount(position: vec2f) -> f32 {
  let drift = frame.time * 0.35; // 条纹顺风慢慢走，米每秒
  let along = dot(position, waterSurface.gustAlong) - drift * length(waterSurface.gustAlong);
  let across = dot(position, waterSurface.gustAcross);
  let bend = textureSampleLevel(wetDetail, linearRepeat, position / 210.0, 0.0).a;
  let streaks = textureSampleLevel(wetDetail, linearRepeat, vec2f(along, across + bend * 0.8), 0.0).a;
  let lee = waterSurface.lee;
  let open = smoothstep(lee.z, lee.z * 1.4 + 1.0, distance(position, lee.xy));
  return 1.0 + waterSurface.gustStrength * open * smoothstep(0.45, 0.75, streaks);
}

fn sampleWake(position: vec2f) -> Ripples {
  let local = (position - waterSurface.wakeOrigin) / waterSurface.wakeExtent;
  let border = min(min(local.x, local.y), min(1.0 - local.x, 1.0 - local.y));
  if (border <= 0.0) {
    return Ripples(0.0, vec2f(0.0), 0.0);
  }
  let state = textureSampleLevel(wakeMap, linearRepeat, position / waterSurface.wakeExtent, 0.0);
  let weight = smoothstep(0.0, 0.08, border);
  return Ripples(state.x * weight, state.zw * weight, 0.0);
}

fn sampleWater(position: vec2f, footprint: Footprint) -> WaterShape {
  let boil = boilAmount(position);
  let film = filmAmount(position, boil);
  let calm = mix(1.0, waterSurface.filmDamping, film);
  // 檐下淋不到雨，水面是静的，灯的倒影就清楚。
  let place = vec3f(position.x, frame.waterLevel + 0.02, position.y);
  let open = rainExposure(place);
  let exposure = open * localRainShare(place);

  // 两份叠加，各乘 1/√2，总坡度不变。
  let wind = 0.7071 * gustAmount(position);
  var ripples = sampleRipples(LAYER_SWELL, position, waterSurface.swellTile, footprint, wind * mix(1.0, calm, 0.4));
  ripples = addRipples(ripples, sampleRotatedRipples(
    LAYER_SWELL, position, waterSurface.swellTile * 0.83, footprint, wind * calm));
  ripples = addRipples(ripples, sampleWake(position));
  // 没下雨、没冒泡的地方占大半，不去取那几张图。
  if (exposure > 0.0) {
    ripples = addRipples(ripples, sampleRipples(LAYER_RINGS, position, waterSurface.ringTile, footprint, exposure));
    ripples = addRipples(ripples, sampleRotatedRipples(
      LAYER_RINGS, position, waterSurface.ringTile * 1.17, footprint, exposure));
  }
  var cover = vec2f(0.0);
  if (boil > 0.0) {
    ripples = addRipples(ripples, sampleRipples(LAYER_BOIL, position, waterSurface.boilTile, footprint, boil));
    cover = samplePatch(LAYER_COVER, position, waterSurface.boilTile, footprint).rg * boil;
  }
  return WaterShape(ripples, boil, cover.r, cover.g, film, open * localRain(place));
}

/** 只要高度：顶点位移用。spacing 是顶点间距，比它细的波自动抹平，网格不会闪。 */
fn waterHeight(position: vec2f, spacing: f32) -> f32 {
  let texels = f32(textureDimensions(waterPatches).x);
  let swell = textureSampleLevel(waterPatches, linearRepeat, position / waterSurface.swellTile, LAYER_SWELL,
    log2(max(spacing * texels / waterSurface.swellTile, 1.0))).x;
  let boil = textureSampleLevel(waterPatches, linearRepeat, position / waterSurface.boilTile, LAYER_BOIL,
    log2(max(spacing * texels / waterSurface.boilTile, 1.0))).x;
  let wake = sampleWake(position).height * (1.0 - smoothstep(0.15, 0.5, spacing));
  return swell * 0.7071 + boil * boilAmount(position) + wake;
}

fn rippleNormal(slope: vec2f) -> vec3f {
  return normalize(vec3f(-slope.x, 1.0, -slope.y));
}
