// 翻滚冒泡：底下涌上来的水包把水面顶成一个个圆包再摊平；气泡冒出来、鼓大、破掉、留一圈波。
#include "plugins/water-rain/shaders/simulate/patch_output.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"

@group(1) @binding(1) var cover: texture_storage_2d<rgba16float, write>;

struct Boil {
  tile: f32,
  time: f32,
  domeHeight: f32,
  bubbleMin: f32,
  bubbleMax: f32,
}
@group(1) @binding(2) var<uniform> boil: Boil;

const DOME_CELLS = 8;
const DOME_PERIOD = 1.3;
const BUBBLE_CELLS = 24;
const BUBBLE_PERIOD = 1.1;
/** 气泡长到这个时刻破掉，之后是一圈波。 */
const BURST = 0.72;

/** 一个水包：先鼓起，再往外推成环，边沿越来越矮。 */
fn dome(offset: vec2f, life: f32, size: f32) -> Wavelet {
  let radius = length(offset);
  let spread = size * (0.35 + 0.9 * life);
  let q = radius / spread;
  let bell = exp(-q * q * 2.0);
  let strength = boil.domeHeight * sin(min(life * 1.6, 1.0) * 3.14159) + boil.domeHeight * 0.35 * life * (1.0 - life);
  // (1 - q²)·bell：中间鼓，外圈有一道浅沟，体积大致守恒。
  let height = strength * (1.0 - q * q) * bell;
  let derivative = strength * bell * (-2.0 * q - 4.0 * q * (1.0 - q * q)) / spread;
  return radialWavelet(offset, radius, height, derivative);
}

struct Bubble {
  wavelet: Wavelet,
  /** 泡膜有多厚，边上最厚。 */
  film: f32,
}

fn bubble(offset: vec2f, life: f32, size: f32) -> Bubble {
  let radius = length(offset);
  if (life < BURST) {
    let grown = size * sqrt(life / BURST);
    let q = radius / grown;
    if (q >= 1.0) {
      return Bubble(Wavelet(0.0, vec2f(0.0)), 0.0);
    }
    // 扁一点的半球；边沿坡度本来是无穷大，限住免得一个像素就翻面。
    let height = 0.7 * grown * sqrt(1.0 - q * q);
    let derivative = -0.7 * q / sqrt(max(1.0 - q * q, 0.08));
    return Bubble(radialWavelet(offset, radius, height, derivative), mix(0.12, 1.0, smoothstep(0.55, 0.92, q)) * smoothstep(1.0, 0.94, q));
  }
  let age = (life - BURST) / (1.0 - BURST);
  let front = (radius - size * (1.0 + 2.5 * age)) / (size * 0.6);
  let height = size * 0.12 * (1.0 - age) * exp(-front * front);
  return Bubble(radialWavelet(offset, radius, height, -2.0 * front / (size * 0.6) * height), 0.0);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(output));
  var sum = Wavelet(0.0, vec2f(0.0));
  var film = 0.0;
  var foam = 0.0;

  let domeSize = boil.tile / f32(DOME_CELLS);
  let domePosition = uv * f32(DOME_CELLS);
  let domeCell = vec2i(floor(domePosition));
  for (var i = 0; i < 9; i++) {
    let cell = domeCell + vec2i(i % 3, i / 3) - 1;
    let clock = boil.time / DOME_PERIOD + cellRandom(cell, DOME_CELLS, 3u).x;
    let chance = cellRandom(cell, DOME_CELLS, 100u + u32(floor(clock)));
    let offset = (domePosition - vec2f(cell) - 0.2 - chance.xy * 0.6) * domeSize;
    let life = fract(clock);
    sum = addWavelet(sum, dome(offset, life, domeSize * (0.6 + 0.4 * chance.z)));
    // 沫子被涌上来的水推到水包外沿。
    let rim = (length(offset) / domeSize - 0.35 - 0.5 * life) * 5.0;
    foam = max(foam, exp(-rim * rim) * (1.0 - life) * chance.w);
  }

  let bubbleSize = boil.tile / f32(BUBBLE_CELLS);
  let bubblePosition = uv * f32(BUBBLE_CELLS);
  // 气泡比格子小得多，只看最近的四格。
  let bubbleCell = vec2i(round(bubblePosition)) - 1;
  for (var i = 0; i < 4; i++) {
    let cell = bubbleCell + vec2i(i & 1, i >> 1);
    let clock = boil.time / BUBBLE_PERIOD + cellRandom(cell, BUBBLE_CELLS, 5u).x;
    let chance = cellRandom(cell, BUBBLE_CELLS, 900u + u32(floor(clock)));
    // 平方让小泡远多于大泡。
    let size = mix(boil.bubbleMin, boil.bubbleMax, chance.z * chance.z);
    let result = bubble((bubblePosition - vec2f(cell) - 0.2 - chance.xy * 0.6) * bubbleSize, fract(clock), size);
    sum = addWavelet(sum, result.wavelet);
    film = max(film, result.film);
  }

  storeWavelet(id.xy, sum);
  textureStore(cover, id.xy, vec4f(film, foam, 0.0, 0.0));
}
