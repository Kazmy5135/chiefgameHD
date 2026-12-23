// check: SHADOW_SAMPLES=4u
// 盖在现成表面上的一层：热灰、霜、烧红的接缝。范围里看得见的表面都盖上，所以跟得住怪物身上的每个弯。
#include "engine/shaders/noise.wgsl"
#include "plugins/vfx/shaders/lib/blackbody.wgsl"
#include "plugins/vfx/shaders/lib/lit_surface.wgsl"
#include "plugins/vfx/shaders/lib/noise_volume.wgsl"

const PATTERN_CRUST = 0u;
const PATTERN_FROST = 1u;
const PATTERN_SCRAPE = 3u;
const PATTERN_PEEL = 4u;
// 长明的一层亮起来、灭下去要多少秒
const FADE_TIME = 0.25;

struct Coat {
  // 盖住多少，0–1
  cover: f32,
  // 发光多少，0–1
  glow: f32,
  // 表面的起伏，沿世界坐标的坡度
  slope: vec3f,
}

// 范围里的一点：position 是世界坐标，along 沿轴离中心多远、reach 离轴多远，都除以了半径
struct CoatPoint {
  position: vec3f,
  normal: vec3f,
  facing: f32,
  along: f32,
  reach: f32,
}

fn shadeCoating(sprite: Sprite, particle: Particle, uv: vec2f) -> vec4f {
  let pixel = vec2u(sprite.position.xy);
  let radius = sprite.extent.x / COATING_MARGIN;
  let surface = worldFromDepth(uv, textureLoad(gDepth, pixel, 0));
  let offset = surface - particle.position;
  if (length(offset) > radius * 1.5) {
    return vec4f(0.0);
  }
  var point: CoatPoint;
  let along = dot(offset, particle.normal);
  point.position = surface;
  point.normal = octahedralDecode(textureLoad(gNormal, pixel, 0).xy);
  point.facing = dot(point.normal, particle.normal);
  point.along = along / radius;
  point.reach = length(offset - particle.normal * along) / radius;

  let coat = coatAt(point, particle, sprite.curves.y);
  let layer = particle.layer;
  var covered = sprite;
  covered.worldPosition = surface;
  var radiance = vec3f(0.0);
  if (coat.cover > 0.0) {
    radiance = shadeLitSurface(covered, normalize(point.normal - coat.slope), layers[layer].color, layers[layer].roughness);
  }
  let hottest = layers[layer].temperature;
  let temperature = hottest * sprite.curves.z * mix(0.82, 1.0, coat.glow);
  let glow = blackbodyColor(temperature) * blackbodyBrightness(temperature, hottest) * layers[layer].strength * coat.glow;
  return vec4f(radiance * coat.cover + glow * frame.exposure, coat.cover);
}

// amount：长满了几成
fn coatAt(point: CoatPoint, particle: Particle, amount: f32) -> Coat {
  let layer = particle.layer;
  switch u32(layers[layer].look.x) {
    case PATTERN_CRUST: {
      return crust(point, amount, layers[layer].aspect);
    }
    case PATTERN_FROST: {
      return frost(point, amount);
    }
    case PATTERN_PEEL: {
      return peel(point, amount);
    }
    case PATTERN_SCRAPE: {
      return scrape(point, particle, amount, layers[layer].aspect);
    }
    default: {
      return seam(point, amount * presence(particle), layers[layer].aspect);
    }
  }
}

fn presence(particle: Particle) -> f32 {
  return smoothstep(0.0, FADE_TIME, particle.age) * smoothstep(0.0, FADE_TIME, particle.life - particle.age);
}

// 一摊灰渣：边缘散开，中间厚，块与块的缝里透着底下没烧完的红
fn crust(point: CoatPoint, amount: f32, thickness: f32) -> Coat {
  let ragged = sampleShapeNoise(point.position * 2.2).g - 0.5 + 0.35 * gradientNoise(point.position * 14.0);
  let depth = amount - point.reach + ragged * 0.55 * amount;
  let isFloor = smoothstep(0.25, 0.6, point.facing) * smoothstep(thickness, thickness * 0.6, abs(point.along));
  let grains = gradientNoiseWithSlope(point.position * 26.0);
  let lumps = gradientNoiseWithSlope(point.position * 9.0);
  let cover = smoothstep(-0.02, 0.16, depth + grains.x * 0.12) * isFloor;
  let seams = smoothstep(0.16, 0.0, abs(lumps.x)) * (0.35 + 0.65 * smoothstep(0.1, 0.6, depth));
  return Coat(cover, cover * seams, grains.yzw * 0.35 + lumps.yzw * 0.3);
}

// 霜从中间往外爬：前沿是一根根羽毛一样的晶针，后面慢慢连成白的一片
fn frost(point: CoatPoint, amount: f32) -> Coat {
  let distance = length(vec2f(point.along, point.reach));
  let needles = 1.0 - abs(gradientNoise(point.position * vec3f(21.0, 9.0, 21.0))) * 2.4;
  let feathers = 1.0 - abs(gradientNoise(point.position * vec3f(38.0, 60.0, 38.0) + 7.0)) * 2.2;
  let patches = sampleShapeNoise(point.position * 3.0).g - 0.5;
  let front = amount * 1.35 - distance + patches * 0.5;
  let crystals = saturate(needles * 0.65 + feathers * 0.35);
  let cover = smoothstep(0.0, 0.5, front + (crystals - 0.6) * 0.7) * smoothstep(0.0, 0.08, amount);
  let sparkle = gradientNoiseWithSlope(point.position * 90.0);
  return Coat(cover * (0.25 + 0.75 * smoothstep(0.35, 0.85, crystals)), 0.0, sparkle.yzw * 0.5);
}

// 泡软了的角质：先起皱，再沿着皱纹裂成一块块，边翻起来；裂缝里不盖，露出底下的肉
fn peel(point: CoatPoint, amount: f32) -> Coat {
  let reach = length(vec2f(point.along, point.reach));
  let patches = sampleShapeNoise(point.position * 1.7).g - 0.5;
  let softened = smoothstep(0.0, 0.45, amount * 1.4 - reach + patches * 0.5);
  let plates = gradientNoiseWithSlope(point.position * 7.0);
  let creases = gradientNoiseWithSlope(point.position * vec3f(24.0, 13.0, 24.0));
  // 离裂缝多远；软得越透裂得越宽
  let distance = abs(plates.x);
  let gap = 0.1 * softened * softened;
  let whole = smoothstep(gap, gap + 0.03, distance);
  let curl = (1.0 - smoothstep(gap, gap + 0.2, distance)) * softened;
  let slope = creases.yzw * 0.45 * softened - plates.yzw * sign(plates.x) * curl * 1.6;
  return Coat(softened * whole * (0.55 + 0.45 * smoothstep(-0.2, 0.35, creases.x) + 0.3 * curl), 0.0, slope);
}

// 拖过去刮出来的：一道道深浅不一的槽，顺着拖的方向，两边和头尾渐渐没了
fn scrape(point: CoatPoint, particle: Particle, amount: f32, thickness: f32) -> Coat {
  let heading = particle.velocity - particle.normal * dot(particle.velocity, particle.normal);
  // 没在动就没有印子
  if (dot(heading, heading) < 1e-12) {
    return Coat(0.0, 0.0, vec3f(0.0));
  }
  let forward = normalize(heading);
  let side = cross(particle.normal, forward);
  let across = dot(point.position, side);
  let grooves = gradientNoiseWithSlope(vec3f(across * 34.0, dot(point.position, forward) * 1.6, 0.0));
  let fine = gradientNoise(vec3f(across * 120.0, dot(point.position, forward) * 5.0, 3.0));
  let isFloor = smoothstep(0.4, 0.7, point.facing) * smoothstep(thickness, thickness * 0.6, abs(point.along));
  let fade = smoothstep(0.95, 0.3, point.reach);
  let cut = smoothstep(0.05, 0.3, grooves.x + fine * 0.25 - (1.0 - fade) * 0.35);
  return Coat(cut * fade * isFloor * amount * 0.85, 0.0, side * grooves.y * 0.5);
}

// 绕着轴的一圈缝：缝里最亮，两边的铁皮跟着烤红一点，一段亮一段暗
fn seam(point: CoatPoint, amount: f32, width: f32) -> Coat {
  let offset = point.along / width;
  let uneven = 0.55 + 0.9 * sampleShapeNoise(point.position * 9.0).g;
  let within = smoothstep(1.05, 0.95, point.reach);
  let glow = (exp(-offset * offset * 3.0) + 0.18 * exp(-abs(offset) * 0.9)) * uneven * within;
  return Coat(0.0, saturate(glow * amount), vec3f(0.0));
}
