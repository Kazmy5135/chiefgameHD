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
  /** 料吸不吸水，0–1。 */
  porosity: f32,
  /** 雨停后水渗走了几成；吸水的料才渗得走。 */
  drained: f32,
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
  // 木板、石头雨停后水往缝里渗，只有最低洼的几处还积着。
  let standing = wetSurface.puddles * (1.0 - 0.45 * place.drained);
  wetness.puddle = smoothstep(0.0, 0.2, standing * place.exposure * 0.9 - place.height) * flatness;

  let retreat = (level - threshold) / 0.07;
  let tideMark = exp(-retreat * retreat);
  let dried = (1.0 - wetness.film) * reach * place.exposure;
  wetness.stain = wetSurface.stains * dried * (0.25 + 0.75 * tideMark);
  return wetness;
}

/** 水线附近一直被水拍湿，上沿参差，留着一道沉积。x 是湿的程度，y 是沉积。 */
fn waterlineBand(height: f32, noise: f32) -> vec2f {
  let top = max(wetSurface.waterline * (0.55 + 0.9 * noise), 1e-4);
  let deposit = (height - top) / (0.25 * wetSurface.waterline + 1e-3);
  return vec2f(1.0 - smoothstep(top * 0.8, top * 1.25, height), exp(-deposit * deposit));
}

/**
 * 花纹铺在哪个空间：静物用世界坐标，拼在一起的木板花纹是连着的；会动的用物体坐标，花纹跟着它走。
 * 花纹只能是 position 的函数，不能投影到随法线转的切线上：弯面上相邻像素会跳开好几格，成了杂点。
 */
struct Pattern {
  position: vec3f,
  normal: vec3f,
  /** 屏幕上挪一个像素，花纹坐标和世界坐标各走多少。 */
  positionStep: mat2x3f,
  worldStep: mat2x3f,
}

fn patternFor(input: SurfaceInput, normal: vec3f) -> Pattern {
  let position = select(input.worldPosition, input.localPosition, input.isMoving);
  return Pattern(
    position,
    select(normal, normalize(input.localNormal), input.isMoving),
    mat2x3f(dpdx(position), dpdy(position)),
    mat2x3f(dpdx(input.worldPosition), dpdy(input.worldPosition)),
  );
}

/** 把花纹空间里贴着表面的方向换到世界空间，长度不变。两边走的是同样的像素，对着解就行，蒙皮的也对。 */
fn worldDirection(pattern: Pattern, direction: vec3f) -> vec3f {
  let steps = pattern.positionStep;
  let metric = transpose(steps) * steps;
  let area = determinant(metric);
  if (area <= 1e-20) {
    return vec3f(0.0);
  }
  let along = direction * steps;
  let pixels = vec2f(
    metric[1][1] * along.x - metric[1][0] * along.y,
    metric[0][0] * along.y - metric[0][1] * along.x,
  ) / area;
  let world = pattern.worldStep * pixels;
  return world * (length(direction) / max(length(world), 1e-9));
}

/** 竖直面上的花纹：从侧面两个方向铺，按朝向混。 */
fn sampleSides(pattern: Pattern, level: f32) -> vec4f {
  let facing = pow(abs(pattern.normal.xz) + 1e-3, vec2f(6.0));
  let uv = pattern.position / WET_DETAIL_TILE;
  let alongZ = textureSampleLevel(wetDetail, linearRepeat, uv.zy, level);
  let alongX = textureSampleLevel(wetDetail, linearRepeat, uv.xy, level);
  return mix(alongZ, alongX, facing.y / (facing.x + facing.y));
}

/**
 * 挂在金属上的水珠：空间里每格藏一颗小球，表面切过它的地方就是一颗。
 * 返回花纹空间里法线该往哪边歪，贴着表面。
 */
fn beadTilt(pattern: Pattern, amount: f32) -> vec3f {
  const cell = 0.011;
  let scaled = pattern.position / cell;
  let index = bitcast<vec3u>(vec3i(floor(scaled)));
  let chance = random4(hash2u(index.xy).x, index.z);
  let place = random2(hash2u(index.yz).y, index.x);
  let size = 0.45 * chance.z * step(chance.w, amount);
  let offset = fract(scaled) - 0.5 - (vec3f(chance.xy, place.x) - 0.5) * (1.0 - 2.0 * size) * 0.9;
  let above = dot(offset, pattern.normal);
  let radius = sqrt(max(size * size - above * above, 0.0));
  let away = (offset - pattern.normal * above) / max(radius, 1e-3);
  let q = length(away);
  return select(vec3f(0.0), away * (1.0 - q * q) * 1.8, q < 1.0);
}

fn applyWeather(dry: Surface, input: SurfaceInput) -> Surface {
  let normal = normalize(input.normal);
  let pattern = patternFor(input, normal);
  let position = pattern.position;
  let footprint = Footprint(pattern.positionStep[0].xz, pattern.positionStep[1].xz);
  let pixel = max(length(pattern.positionStep[0]), length(pattern.positionStep[1]));
  let level = log2(max(pixel * f32(textureDimensions(wetDetail).x) / WET_DETAIL_TILE, 1.0));
  let ground = textureSampleLevel(wetDetail, linearRepeat, position.xz / WET_DETAIL_TILE, level);
  let side = sampleSides(pattern, level);

  var place: WetPlace;
  place.position = input.worldPosition;
  place.normal = normal;
  place.exposure = rainExposure(place.position + normal * 0.06);
  // 材质自带的凹处（遮蔽小于 1）比周围低；场景里越高的东西干得越早。
  place.height = clamp(ground.r * 0.8 - (1.0 - dry.occlusion) * 0.5 + clamp(place.position.y * 0.03, 0.0, 0.2), 0.0, 1.0);
  place.run = side.g;
  place.porosity = (1.0 - dry.metallic) * clamp((dry.roughness - 0.35) / 0.45, 0.0, 1.0);
  place.drained = place.porosity * (1.0 - smoothstep(0.0, 0.3, frame.rain));
  var wetness = wetnessAt(place);
  let band = waterlineBand(heightAboveWater(place.position), side.a);
  wetness.film = max(wetness.film, band.x);
  wetness.stain = max(wetness.stain, band.y * 0.8);

  return wetten(dry, wetness, place, pattern, footprint, pixel);
}

/** 贴着水线、朝上的泥沙，积的水都渗回去了：只湿得发暗，不蒙一层亮水，不然整片泥滩映着天像碎冰。 */
fn seepage(place: WetPlace) -> f32 {
  let above = heightAboveWater(place.position) / max(wetSurface.waterline, 1e-3);
  return (1.0 - smoothstep(1.0, 2.0, above)) * smoothstep(0.6, 0.9, place.normal.y);
}

fn wetten(
  dry: Surface, wetness: Wetness, place: WetPlace, pattern: Pattern, footprint: Footprint, pixel: f32,
) -> Surface {
  var surface = dry;
  let porosity = place.porosity;
  let seeped = porosity * seepage(place);
  let puddle = wetness.puddle * (1.0 - seeped);

  // 水渍：矿物把颜色压暗一点、发灰，表面变糙。
  surface.albedo *= 1.0 - wetness.stain * mix(0.35, 0.2, porosity);
  surface.roughness = min(surface.roughness + wetness.stain * 0.18, 1.0);

  let soaked = porosity * wetness.film;
  surface.albedo = pow(surface.albedo, vec3f(1.0 + 0.55 * soaked)) * (1.0 - 0.35 * soaked);

  // 水填平细小的凹凸，法线往几何法线靠；积水完全是平的，只剩雨圈。
  let filled = wetness.film * 0.35 + puddle * 0.65;
  var normal = normalize(mix(dry.normal, place.normal, filled));
  if (place.normal.y > 0.6 && wetness.film > 0.01) {
    let rings = sampleRipples(LAYER_RINGS, pattern.position.xz, wetSurface.ringTile, footprint,
      place.exposure * localRainShare(place.position));
    let slope = rings.slope * (wetness.film * 0.25 + puddle * 0.75);
    normal = normalize(normal - vec3f(slope.x, 0.0, slope.y));
  } else if (pixel < 0.004 && dry.metallic > 0.5) {
    let tilt = beadTilt(pattern, wetness.film) * (1.0 - smoothstep(0.002, 0.004, pixel));
    normal = normalize(normal + worldDirection(pattern, tilt));
  }
  surface.normal = normal;

  // 吸水的粗糙面，雨一停水就渗进去，只剩变暗；要雨一直浇着，表面才蒙着一层亮的水。
  let film = max(wetness.film * 0.7 * (1.0 - 0.75 * place.drained) * (1.0 - seeped), puddle);
  if (surface.shadingModel == SHADING_STANDARD) {
    surface.param = max(surface.param, film);
    surface.roughness = mix(surface.roughness, min(surface.roughness, 0.08), puddle);
  } else {
    // 其余着色模型的 param 另有含义，只能直接调光滑。
    surface.roughness = mix(surface.roughness, min(surface.roughness, 0.28), film);
  }
  return surface;
}
