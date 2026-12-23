// 雨怎么改变表面。所有材质写 GBuffer 前都经过这里，材质作者不用管雨。
//   水先积在低处，满了才漫到高处；停雨后高处先干，干湿交界慢慢往低处退，退过的地方留一圈水渍。
//   多孔的（木头、石头）吸了水变暗；不吸水的（铜、铁）颜色不变，只是多一层亮的水膜和水珠。
#include "engine/shaders/surface.wgsl"
#include "engine/shaders/rain_shelter.wgsl"
#include "plugins/water-rain/shaders/lib/local_rain.wgsl"
#include "plugins/water-rain/shaders/lib/patches.wgsl"
#include "plugins/water-rain/shaders/lib/water_level.wgsl"
#include "plugins/water-rain/shaders/lib/wet_detail.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"

struct WetSurface {
  puddles: f32,
  stains: f32,
  ringTile: f32,
  /** 水面以上多高总是湿的，米。 */
  waterline: f32,
}
@group(1) @binding(185) var<uniform> wetSurface: WetSurface;

struct Wetness {
  /** 表面沾了水的程度，0–1。 */
  film: f32,
  /** 平整的积水，0–1。 */
  puddle: f32,
  /** 干后的水渍。 */
  stain: f32,
}

struct WetPlace {
  position: vec3f,
  normal: vec3f,
  exposure: f32,
  /** 0 是低洼，1 是高处；低的先湿后干。 */
  height: f32,
  /** 竖直面上水流过的痕迹。 */
  run: f32,
}

fn wetnessAt(place: WetPlace) -> Wetness {
  let level = frame.wetness * place.exposure * 1.3;
  let steep = 1.0 - smoothstep(0.35, 0.8, place.normal.y);
  // 竖直面的水顺着流痕往下淌，不看高低。
  let threshold = mix(place.height, 1.0 - place.run, steep);
  let reach = smoothstep(-0.45, 0.25, place.normal.y); // 朝下的面淋不着
  var wetness: Wetness;
  wetness.film = smoothstep(threshold - 0.02, threshold + mix(0.28, 0.55, steep), level) * reach;

  let flatness = smoothstep(0.9, 0.985, place.normal.y);
  wetness.puddle = smoothstep(0.0, 0.2, wetSurface.puddles * place.exposure * 0.9 - place.height) * flatness;

  let retreat = (level - threshold) / 0.07;
  let tideMark = exp(-retreat * retreat);
  let dried = (1.0 - wetness.film) * reach * place.exposure;
  wetness.stain = wetSurface.stains * dried * (0.25 + 0.75 * tideMark);
  return wetness;
}

/** 水线附近一直被水拍湿，上沿参差，留着一道沉积。x 是湿的程度，y 是沉积。 */
fn waterlineBand(height: f32, noise: f32) -> vec2f {
  let top = wetSurface.waterline * (0.55 + 0.9 * noise);
  let deposit = (height - top) / (0.25 * wetSurface.waterline + 1e-3);
  return vec2f(1.0 - smoothstep(top * 0.8, top * 1.25, height), exp(-deposit * deposit));
}

/** 挂在金属上的水珠：返回切面内的坡度。position 是切面坐标，米。 */
fn beadSlope(position: vec2f, amount: f32) -> vec2f {
  const cell = 0.011;
  let scaled = position / cell;
  let index = vec2i(floor(scaled));
  let chance = random4(bitcast<u32>(index.x), bitcast<u32>(index.y));
  let size = 0.42 * chance.z * step(chance.w, amount);
  let offset = fract(scaled) - 0.5 - (chance.xy - 0.5) * (1.0 - 2.0 * size) * 0.9;
  let q = length(offset) / max(size, 1e-3);
  return select(vec2f(0.0), offset / max(size, 1e-3) * (1.0 - q * q) * 1.8, q < 1.0);
}

struct Tangents {
  across: vec3f,
  down: vec3f,
}

fn slopeTangents(normal: vec3f) -> Tangents {
  let across = normalize(cross(vec3f(0.0, 1.0, 0.0), normal) + vec3f(1e-4, 0.0, 0.0));
  return Tangents(across, cross(normal, across));
}

/** 花纹铺在哪个空间：静物用世界坐标，拼在一起的木板花纹是连着的；会动的用物体坐标，花纹跟着它走。 */
struct Pattern {
  position: vec3f,
  tangents: Tangents,
}

fn patternFor(input: SurfaceInput, normal: vec3f) -> Pattern {
  if (input.isMoving) {
    return Pattern(input.localPosition, slopeTangents(normalize(input.localNormal)));
  }
  return Pattern(input.worldPosition, slopeTangents(normal));
}

fn applyWeather(dry: Surface, input: SurfaceInput) -> Surface {
  let normal = normalize(input.normal);
  let pattern = patternFor(input, normal);
  let position = pattern.position;
  let footprint = Footprint(dpdx(position.xz), dpdy(position.xz));
  let pixel = max(length(dpdx(position)), length(dpdy(position)));
  let level = log2(max(pixel * f32(textureDimensions(wetDetail).x) / WET_DETAIL_TILE, 1.0));
  let ground = textureSampleLevel(wetDetail, linearRepeat, position.xz / WET_DETAIL_TILE, level);
  let side = textureSampleLevel(
    wetDetail, linearRepeat, vec2f(dot(position, pattern.tangents.across), position.y) / WET_DETAIL_TILE, level);

  var place: WetPlace;
  place.position = input.worldPosition;
  place.normal = normal;
  place.exposure = rainExposure(place.position + normal * 0.06);
  // 材质自带的凹处（遮蔽小于 1）比周围低；场景里越高的东西干得越早。
  place.height = clamp(ground.r * 0.8 - (1.0 - dry.occlusion) * 0.5 + clamp(place.position.y * 0.03, 0.0, 0.2), 0.0, 1.0);
  place.run = side.g;
  var wetness = wetnessAt(place);
  let band = waterlineBand(heightAboveWater(place.position), side.a);
  wetness.film = max(wetness.film, band.x);
  wetness.stain = max(wetness.stain, band.y * 0.8);

  return wetten(dry, wetness, place, pattern, footprint, pixel);
}

fn wetten(
  dry: Surface, wetness: Wetness, place: WetPlace, pattern: Pattern, footprint: Footprint, pixel: f32,
) -> Surface {
  var surface = dry;
  let porosity = (1.0 - dry.metallic) * clamp((dry.roughness - 0.35) / 0.45, 0.0, 1.0);

  // 水渍：矿物把颜色压暗一点、发灰，表面变糙。
  surface.albedo *= 1.0 - wetness.stain * mix(0.35, 0.2, porosity);
  surface.roughness = min(surface.roughness + wetness.stain * 0.18, 1.0);

  let soaked = porosity * wetness.film;
  surface.albedo = pow(surface.albedo, vec3f(1.0 + 0.55 * soaked)) * (1.0 - 0.35 * soaked);

  // 水填平细小的凹凸，法线往几何法线靠；积水完全是平的，只剩雨圈。
  let filled = wetness.film * 0.35 + wetness.puddle * 0.65;
  var normal = normalize(mix(dry.normal, place.normal, filled));
  if (place.normal.y > 0.6 && wetness.film > 0.01) {
    let rings = sampleRipples(LAYER_RINGS, pattern.position.xz, wetSurface.ringTile, footprint,
      place.exposure * localRainShare(place.position));
    let slope = rings.slope * (wetness.film * 0.25 + wetness.puddle * 0.75);
    normal = normalize(normal - vec3f(slope.x, 0.0, slope.y));
  } else if (pixel < 0.004 && dry.metallic > 0.5) {
    let onSurface = vec2f(dot(pattern.position, pattern.tangents.across), dot(pattern.position, pattern.tangents.down));
    let slope = beadSlope(onSurface, wetness.film * 0.6) * (1.0 - smoothstep(0.002, 0.004, pixel));
    let tangents = slopeTangents(place.normal);
    normal = normalize(normal + tangents.across * slope.x + tangents.down * slope.y);
  }
  surface.normal = normal;

  let film = max(wetness.film * 0.7, wetness.puddle);
  if (surface.shadingModel == SHADING_STANDARD) {
    surface.param = max(surface.param, film);
    surface.roughness = mix(surface.roughness, min(surface.roughness, 0.08), wetness.puddle);
  } else {
    // 其余着色模型的 param 另有含义，只能直接调光滑。
    surface.roughness = mix(surface.roughness, min(surface.roughness, 0.28), film);
  }
  return surface;
}
