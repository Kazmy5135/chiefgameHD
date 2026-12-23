// 雨点砸出的圈。平面分格，每格每隔一段时间落一滴，圈的位置和时刻由哈希决定，
// 所以是时间的纯函数，跳到任意时刻都对。多层错开叠加就密到像煮开。
#include "plugins/water-rain/shaders/simulate/patch_output.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"

const TAU = 6.2831853;

struct Rings {
  tile: f32,
  /** 每边分几格。 */
  cells: i32,
  layers: u32,
  time: f32,
  /** 落雨的格子比例。 */
  rain: f32,
  speed: f32,
  lifetime: f32,
  amplitude: f32,
  wavelength: f32,
}
@group(1) @binding(1) var<uniform> rings: Rings;

fn ring(offset: vec2f, age: f32) -> Wavelet {
  let radius = length(offset);
  let front = radius - rings.speed * age;
  let width = rings.wavelength * (0.7 + 1.6 * age / rings.lifetime);
  let envelope = exp(-(front * front) / (width * width));
  if (envelope < 0.002) {
    return Wavelet(0.0, vec2f(0.0));
  }
  let life = age / rings.lifetime;
  let fade = (1.0 - life) * (1.0 - life) * smoothstep(0.0, 0.06, life);
  let amplitude = rings.amplitude * fade * envelope / sqrt(1.0 + radius / rings.wavelength);
  let wavenumber = TAU / rings.wavelength;
  let phase = wavenumber * front;
  let derivative = amplitude * (-wavenumber * sin(phase) - 2.0 * front / (width * width) * cos(phase));
  return radialWavelet(offset, radius, amplitude * cos(phase), derivative);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  var sum = Wavelet(0.0, vec2f(0.0));
  if (rings.rain > 0.001) {
    let position = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(output)) * f32(rings.cells);
    let cellSize = rings.tile / f32(rings.cells);
    for (var layer = 0u; layer < rings.layers; layer++) {
      let local = position + random2(layer, 91u);
      let center = vec2i(floor(local));
      for (var i = 0; i < 9; i++) {
        let cell = center + vec2i(i % 3, i / 3) - 1;
        let timing = cellRandom(cell, rings.cells, layer * 7u + 1u);
        let clock = rings.time / rings.lifetime + timing.x;
        let drop = cellRandom(cell, rings.cells, hash2u(vec2u(u32(floor(clock)), layer)).x);
        if (drop.z >= rings.rain) {
          continue;
        }
        let offset = (local - vec2f(cell) - drop.xy) * cellSize;
        let wavelet = ring(offset, fract(clock) * rings.lifetime);
        let size = 0.5 + drop.w;
        sum = addWavelet(sum, Wavelet(wavelet.height * size, wavelet.slope * size));
      }
    }
  }
  storeWavelet(id.xy, sum);
}
