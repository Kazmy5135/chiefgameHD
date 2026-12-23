// 沿每个方向穿过云层，算出看到的亮度。每帧只画隔开的一部分像素，见 render/sky/cloudSky.ts。
#include "engine/render/shaders/sky/cloud_field.wgsl"
#include "engine/shaders/sky_mapping.wgsl"

struct Lattice {
  // 每隔多少像素画一个，从哪个开始
  stride: vec2u,
  offset: vec2u,
}

@group(1) @binding(2) var<uniform> lattice: Lattice;
@group(1) @binding(3) var output: texture_storage_2d<rg11b10ufloat, write>;

const VIEW_STEPS = 192;
// 云里每步多长，米
const FINE_STEP = 10.0;
// 远处看不清，步子按距离放大
const STEP_PER_METER = 0.008;
const LIGHT_STEPS = 4;
const SHAFT_STEPS = 8;
// 光穿过云时只细看眼前这一段，米：再远的遮挡差别不大，只会让整片云一样暗
const SHADOW_REACH = 260.0;
// 离云缝几个半径处，照到的光减半
const GAP_REACH = 2.0;
// 再远就全是雾了，米
const FARTHEST = 9000.0;
// 走这么远雾就盖掉六成，米
const HAZE_DISTANCE = 4500.0;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let texel = lattice.offset + id.xy * lattice.stride;
  let direction = directionFromSkyUv((vec2f(texel) + 0.5) / vec2f(textureDimensions(output)));
  textureStore(output, texel, vec4f(lookUp(direction), 1.0));
}

fn lookUp(direction: vec3f) -> vec3f {
  let up = max(direction.y, 1e-3);
  let start = layer.base / up;
  let haze = exp(-start / HAZE_DISTANCE);
  if (start >= FARTHEST) {
    return layer.haze;
  }
  let clouds = marchClouds(direction, start, min((layer.base + layer.thickness) / up, FARTHEST));
  return mix(layer.haze, clouds, haze) + shafts(direction, start);
}

// 云外大步走，碰到云退回一步改小步，边缘才有形
fn marchClouds(direction: vec3f, start: f32, end: f32) -> vec3f {
  let coarse = max((end - start) / 128.0, FINE_STEP);
  var distance = start;
  var stepLength = coarse;
  var transmittance = 1.0;
  var light = vec3f(0.0);
  for (var i = 0; i < VIEW_STEPS && distance < end && transmittance > 0.03; i++) {
    let position = direction * distance;
    let fine = max(FINE_STEP, distance * STEP_PER_METER);
    let broad = broadSwell(position);
    let extinction = cloudExtinction(position, broad);
    if (extinction <= 0.0) {
      stepLength = max(coarse, fine);
    } else if (stepLength > fine) {
      distance -= stepLength;
      stepLength = fine;
    } else {
      let passed = exp(-extinction * stepLength);
      light += transmittance * (1.0 - passed) * scatteredLight(position, direction, broad);
      transmittance *= passed;
    }
    distance += stepLength;
  }
  return light + transmittance * aboveClouds(direction);
}

// 云层上面还有一层亮的高空，越靠近云缝越亮
fn aboveClouds(direction: vec3f) -> vec3f {
  return layer.skylight + layer.gapLight * layer.gap * pow(saturate(dot(direction, layer.gapDirection)), 24.0);
}

// 云里一点朝相机散出来的光：头顶透下来的天光、从云缝斜着照进来的光、地面反上来的一点
fn scatteredLight(position: vec3f, direction: vec3f, broad: f32) -> vec3f {
  let height = (position.y - layer.base) / layer.thickness;
  let reach = min(layer.thickness * (1.0 - height), SHADOW_REACH);
  let above = opticalDepth(position, vec3f(0.0, 1.0, 0.0), reach, broad);
  let diffuse = layer.skylight * throughCloud(above, 0.25) + layer.bounce * (1.0 - height);
  let falloff = layer.gap / (1.0 + pow(distanceToGap(position) / GAP_REACH, 2.0));
  if (falloff < 0.01) {
    return diffuse;
  }
  let toGap = gapAt(layer.base + layer.thickness * 1.2) - position;
  let distance = length(toGap);
  let toward = toGap / distance;
  let beside = opticalDepth(position, toward, min(distance, SHADOW_REACH), broad);
  return diffuse + layer.gapLight * throughCloud(beside, dot(direction, toward)) * falloff;
}

// 光在云里来回弹很多次才出来：直射的很快衰减，弹过几次的能走得更深，但方向性也没了
fn throughCloud(depth: f32, cosine: f32) -> f32 {
  let direct = exp(-depth) * mix(0.7, forwardLobe(cosine), 0.7);
  return direct * 0.55 + exp(-depth * 0.3) * 0.33 + exp(-depth * 0.08) * 0.12;
}

// 逆光时边缘发亮。1 是各方向平均
fn forwardLobe(cosine: f32) -> f32 {
  let g = 0.6;
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosine, 1.5);
}

// 步子越走越大：近处的云影响最大。这点距离里大起伏几乎不变，沿用起点的
fn opticalDepth(origin: vec3f, direction: vec3f, distance: f32, broad: f32) -> f32 {
  var depth = 0.0;
  var previous = 0.0;
  for (var i = 1; i <= LIGHT_STEPS; i++) {
    let t = f32(i) / f32(LIGHT_STEPS);
    let reached = distance * t * t;
    depth += smoothExtinction(origin + direction * mix(previous, reached, 0.5), broad) * (reached - previous);
    previous = reached;
  }
  return depth;
}

// 云缝漏下来的光柱：视线在云底以下的一段，每一点看一眼朝云缝的方向通不通
fn shafts(direction: vec3f, end: f32) -> vec3f {
  if (layer.gap <= 0.0) {
    return vec3f(0.0);
  }
  let gapTop = gapAt(layer.base + layer.thickness);
  let stepLength = min(end, FARTHEST) / f32(SHAFT_STEPS);
  var glow = 0.0;
  for (var i = 0; i < SHAFT_STEPS; i++) {
    let position = direction * ((f32(i) + 0.5) * stepLength);
    let toward = normalize(gapTop - position);
    let entry = position + toward * ((layer.base + layer.thickness * 0.35 - position.y) / max(toward.y, 0.05));
    let open = exp(-smoothExtinction(entry, broadSwell(entry)) * layer.thickness * 0.5);
    glow += open * forwardLobe(dot(direction, toward)) * exp(-f32(i) * stepLength / HAZE_DISTANCE);
  }
  return layer.gapLight * layer.gap * glow * stepLength / HAZE_DISTANCE * 0.02;
}
