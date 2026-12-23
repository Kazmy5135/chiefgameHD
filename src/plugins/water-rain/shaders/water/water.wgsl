// 水面。从上到下：浮沫和气泡 → 油膜 → 水面反射 → 折射看进浑水。
// check: SHADOW_SAMPLES=4 PLANAR=true
// check: SHADOW_SAMPLES=1 PLANAR=false
#include "engine/shaders/frame.wgsl"
#include "engine/shaders/brdf.wgsl"
#include "engine/shaders/color.wgsl"
#include "engine/shaders/octahedral.wgsl"
#include "engine/shaders/sampling.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"
#include "plugins/water-rain/shaders/lib/water_surface.wgsl"
#include "plugins/water-rain/shaders/water/fresnel.wgsl"
#include "plugins/water-rain/shaders/water/medium.wgsl"
#if PLANAR
#include "plugins/water-rain/shaders/water/reflection_planar.wgsl"
#else
#include "plugins/water-rain/shaders/water/reflection_screen.wgsl"
#endif

@group(1) @binding(101) var gNormal: texture_2d<f32>;

const TAU = 2.0 * PI;
/**
 * 取水波时把像素当成这么大，1 是原样。小一点，细波就留在倒影里切出一道道亮边，而不是全抹成模糊；
 * 剩下的闪动由时间累积压住。
 */
const WAVE_FOOTPRINT = 0.3;

struct WaterVertex {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
}

@vertex
fn vertexMain(@builtin(vertex_index) vertex: u32) -> WaterVertex {
  let ring = f32(vertex / look.gridSegments);
  let angle = f32(vertex % look.gridSegments) / f32(look.gridSegments) * TAU;
  let growth = exp(look.gridGrowth * ring);
  let radius = look.gridSpacing / look.gridGrowth * (growth - 1.0);
  let place = frame.cameraPosition.xz + vec2f(cos(angle), sin(angle)) * radius;
  let spacing = max(look.gridSpacing * growth, radius * TAU / f32(look.gridSegments));
  let world = vec3f(place.x, frame.waterLevel + waterHeight(place, spacing), place.y);
  return WaterVertex(frame.viewProjection * vec4f(world, 1.0), world);
}

/**
 * 炉门和灯火在画面上早就顶到最白，倒影照真的亮度只剩一两成，看着像灭了；又亮又暖的东西按 gain 再提一提。
 * 天光再亮也是冷的，不提。limit 封顶：火苗又小又刺眼，不封就抢过炉门，拖成一条条白的。
 */
fn brightenLamps(color: vec3f, gain: f32, limit: f32) -> vec3f {
  let warmth = 1.0 - color.b / max(color.r, 1e-4);
  let light = luminance(color);
  let lifted = 1.0 + gain * smoothstep(0.2, 0.6, light) * smoothstep(0.4, 0.7, warmth);
  return color * min(lifted, max(limit / max(light, 1e-4), 1e-4));
}

/** 像素里还藏着看不清的小波，沿视线方向多取几个朝向，倒影才会竖着拉长。 */
fn reflectWater(position: vec3f, view: vec3f, slope: vec2f, variance: f32, rain: f32, noise: f32) -> Reflection {
  const SPREAD = 3.0;
  const LAMP_LIMIT = 2.2;
  let away = normalize(view.xz + vec2f(1e-5, 0.0));
  // 左右歪的那部分在暴雨里减半，灯火拖成窄而连续的一条，不往两边散。
  let along = away * dot(slope, away);
  let facing = along + (slope - along) * mix(1.0, 0.5, rain);
  let lampGain = look.lampGain * mix(0.15, 1.0, rain);
  let lampLimit = mix(64.0, LAMP_LIMIT, rain);
  let deviation = sqrt(variance * 0.5);
  let start = beginReflection(position);
  // 相邻两个样本的倒影方向差多少弧度：水面歪一点，倒影歪两倍。
  let gap = 4.0 * SPREAD * deviation / f32(look.reflectionTaps);
  var color = vec3f(0.0);
  var unseen = vec4f(0.0); // 没查到的方向按权重累加，w 是权重
  var distance = 0.0;
  var total = 0.0;
  for (var i = 0u; i < look.reflectionTaps; i++) {
    // 在坡度的 ±3 倍标准差里均匀铺开，再窄的话炉门那样很亮的东西倒影会拖到半路就断；每个像素错开一点，不然样本少时倒影会叠出两层硬边。
    let offset = (f32(i) + noise) / f32(look.reflectionTaps) * 2.0 - 1.0;
    let weight = exp(-0.5 * SPREAD * SPREAD * offset * offset);
    let tilted = rippleNormal(facing + away * offset * SPREAD * deviation);
    var direction = reflect(-view, tilted);
    direction = normalize(vec3f(direction.x, max(direction.y, 0.015), direction.z));
    let hit = traceReflection(start, direction, gap);
    color += brightenLamps(hit.color, lampGain, lampLimit) * weight;
    unseen += vec4f(direction, 1.0) * hit.missing * weight;
    distance += hit.distance * weight;
    total += weight;
  }
  if (unseen.w > 0.0) {
    color += unseenReflection(position, normalize(unseen.xyz)) * unseen.w;
  }
  return Reflection(color / total, 0.0, distance / total);
}

/** 主光在碎波上的闪光，没乘反射率。灯的倒影已经在反射里，不再算一遍。 */
fn sunGlint(normal: vec3f, view: vec3f, variance: f32) -> vec3f {
  let sun = incidentSun();
  let halfway = normalize(sun.direction + view);
  // 水波的坡度服从高斯分布；换成 GGX 尾巴太长，从高处看半边水面都是一片白。
  let slopeVariance = variance + look.sunSpread;
  let alpha = sqrt(slopeVariance);
  let nDotL = saturate(dot(normal, sun.direction));
  let nDotH = max(dot(normal, halfway), 1e-3);
  let cosine2 = nDotH * nDotH;
  let facets = exp((cosine2 - 1.0) / (cosine2 * slopeVariance)) / (PI * slopeVariance * cosine2 * cosine2);
  let shape = facets * visibilitySmith(max(dot(normal, view), 1e-3), max(nDotL, 1e-3), alpha);
  return sun.irradiance * frame.exposure * look.sunBeam * shape * nDotL;
}

/** 油膜的干涉色。平均亮度仍是 1，只改颜色。 */
fn filmTint(cosine: f32, film: f32, position: vec2f) -> vec3f {
  let noise = textureSampleLevel(wetDetail, linearRepeat, position / 3.1 + frame.time * 0.004, 1.0).r;
  let thickness = mix(look.filmThickness.x, look.filmThickness.y, clamp(film * 0.6 + noise * 0.4, 0.0, 1.0));
  let inside = sqrt(1.0 - (1.0 - cosine * cosine) / (1.47 * 1.47));
  let wavelengths = vec3f(630.0, 532.0, 460.0);
  let interference = 1.0 - cos(2.0 * TAU * 1.47 * thickness * inside / wavelengths);
  return mix(vec3f(1.0), interference, look.iridescence * film);
}

/** 暴雨砸出来的碎沫：细小、转瞬即逝。两张错开的花纹轮流淡入淡出，每次换个地方出现。 */
fn rainFroth(position: vec2f, footprint: Footprint) -> f32 {
  const life = 0.28;
  const tile = 0.7;
  var froth = 0.0;
  for (var i = 0u; i < 2u; i++) {
    let clock = frame.time / life + f32(i) * 0.5;
    let place = position / tile + random2(u32(floor(clock)), 31u + i);
    let grain = textureSampleGrad(wetDetail, anisotropicRepeat, place, footprint.dx / tile, footprint.dy / tile);
    let fade = 1.0 - abs(fract(clock) * 2.0 - 1.0);
    froth += smoothstep(0.42, 0.75, grain.b * 0.7 + grain.r * 0.3) * fade;
  }
  // 远处一个像素里有好多朵，看不出单朵，只剩一条条深浅不匀的白。
  let bands = textureSampleLevel(wetDetail, linearRepeat, position / vec2f(5.3, 3.1) + frame.time * 0.05, 1.0).r;
  let blur = smoothstep(0.06, 0.3, max(length(footprint.dx), length(footprint.dy)));
  return mix(froth * 0.12, 0.02 + 0.2 * smoothstep(0.5, 0.95, bands), blur) * look.rainFroth;
}

/**
 * 贴着桩子、石头的水浅得快，沫子就是一圈；平缓的泥滩要走出老远才深下去，同样的宽度会铺成一大片。
 * 所以水底越平，沫子要的水越浅。
 */
fn shoreSteepness(uv: vec2f) -> f32 {
  let size = vec2f(textureDimensions(gNormal));
  let bottom = octahedralDecode(textureLoad(gNormal, vec2i(uv * size), 0).xy);
  return mix(1.0, 0.12, smoothstep(0.6, 0.95, bottom.y));
}

/** 浮沫盖住多少：零散漂着的、冒泡处推出来的、贴着东西的。 */
fn foamCoverage(position: vec2f, footprint: Footprint, shape: WaterShape, thickness: f32, contactWidth: f32) -> f32 {
  let drift = vec2f(-0.011, 0.017) * frame.time;
  let cells = textureSampleLevel(wetDetail, linearRepeat, (position + drift) / 2.3, 0.0);
  let regions = textureSampleLevel(wetDetail, linearRepeat, (position + drift) / 17.0, 0.0).a;
  let threshold = 1.0 - look.foamCoverage;
  let floating = smoothstep(threshold, threshold + 0.2, regions) * smoothstep(0.55, 0.8, cells.r);
  let contact = exp(-thickness / contactWidth) * smoothstep(0.25, 0.7, cells.a);
  let churned = shape.foam * smoothstep(0.35, 0.75, cells.r);
  // 沫子是一颗颗小泡攒成的：薄的地方只剩零星几颗，厚的地方才连成片。
  let grain = textureSampleGrad(
    wetDetail, anisotropicRepeat, (position + drift) / 0.62, footprint.dx / 0.62, footprint.dy / 0.62).b;
  let amount = clamp(max(max(floating * 0.75, contact * 0.8), churned), 0.0, 1.0);
  let settled = amount * smoothstep(0.62 - 0.5 * amount, 0.9 - 0.5 * amount, grain + 0.12);
  return settled;
}

/** 雨砸起来的一层贴水水雾，斜着看要穿过更厚的一层。浓淡随风飘。返回盖住多少。 */
fn sprayCover(position: vec2f, cosine: f32, rain: f32) -> f32 {
  let drift = vec2f(0.5, 0.25) * frame.time;
  let wisps = textureSampleLevel(wetDetail, linearRepeat, (position - drift) / 13.0, 1.0).a;
  let thickness = -log(1.0 - min(look.spray, 0.99)) * rain * rain * (0.4 + 1.2 * wisps);
  // 水雾是一蓬一蓬的，贴着水看也能从缝里看到倒影，所以斜角封顶，不会整片盖满。
  return 1.0 - exp(-thickness / (cosine + 0.15));
}

/** 倒影在相机移动时的走法和水面本身不同：它像是藏在水下同样深的地方。取看得更重的那个。 */
fn waterMotion(position: vec3f, view: vec3f, reflectionDistance: f32, reflectance: f32) -> vec2f {
  let seen = select(position, position - view * reflectionDistance, reflectance > 0.4);
  let current = frame.stableViewProjection * vec4f(seen, 1.0);
  let previous = frame.previousViewProjection * vec4f(seen, 1.0);
  return uvFromClip(current.xy / current.w) - uvFromClip(previous.xy / previous.w);
}

struct WaterOutput {
  @location(0) color: vec4f,
  @location(1) motion: vec2f,
}

@fragment
fn fragmentMain(input: WaterVertex) -> WaterOutput {
  let position = input.world;
  let uv = input.position.xy * frame.inverseResolution;
  let noise = interleavedGradientNoise(input.position.xy, frame.frameIndex);
  let footprint = Footprint(dpdx(position.xz), dpdy(position.xz));
  let view = normalize(frame.cameraPosition - position);
  let shape = sampleWater(position.xz, Footprint(footprint.dx * WAVE_FOOTPRINT, footprint.dy * WAVE_FOOTPRINT));
  let normal = rippleNormal(shape.ripples.slope);
  let cosine = max(dot(normal, view), 0.02);
  let arriving = diffuseLightAt(position + vec3f(0.0, 0.01, 0.0), vec3f(0.0, 1.0, 0.0), noise);
  let surfaceLight = arriving.ambient + arriving.direct;

  let under = lookUnderwater(position, uv, view, normal, arriving);
  var reflected = reflectWater(position, view, shape.ripples.slope, shape.ripples.variance, shape.rain, noise);
  // 雨砸出的小坑朝哪个方向都有，映的不是对面的墙，是头顶四周的平均。
  reflected.color = mix(reflected.color, arriving.ambient, look.rainPits * shape.rain * shape.rain);
  let reflectance = waterFresnel(cosine, look.refractiveIndex + 0.13 * shape.film, shape.ripples.variance);

  let glint = sunGlint(normal, view, shape.ripples.variance) * arriving.sunVisible;

  var color = under.color * (1.0 - reflectance);
  color += (reflected.color + glint) * reflectance * filmTint(cosine, shape.film, position.xz);

  let contactWidth = look.contactWidth * shoreSteepness(uv);
  let foam = foamCoverage(position.xz, footprint, shape, under.distance, contactWidth);
  let foamLight = look.foamColor * surfaceLight;
  color = mix(color, foamLight + reflected.color * 0.03, foam);
  // 气泡是一层薄膜：里头略亮，边上一圈反光。
  color += (foamLight * 0.35 + reflected.color * 0.1) * shape.bubble * (1.0 - foam);

  // 水雾和碎沫很薄，灯光大半穿过去，看见的主要是天光。
  let thinLight = arriving.ambient + arriving.direct * 0.2;
  if (shape.rain > 0.0) {
    let froth = rainFroth(position.xz, footprint) * shape.rain * shape.rain;
    color = mix(color, thinLight * 0.8, froth);
    color = mix(color, thinLight, sprayCover(position.xz, cosine, shape.rain));
  }

  // 贴着东西的地方水面往上弯一点，最后一厘米过渡到干的那边，没有硬边。
  let edge = smoothstep(0.0, 0.012, under.distance);
  let pixel = vec2i(input.position.xy);
  color = mix(textureLoad(background, pixel, 0).rgb, color, edge);
  return WaterOutput(vec4f(color, 1.0), waterMotion(position, view, reflected.distance, reflectance));
}
