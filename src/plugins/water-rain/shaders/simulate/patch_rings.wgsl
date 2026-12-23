// 雨点砸出的圈。平面分格，每格每隔一段时间落一滴；多层错开叠加就密到像煮开。
#include "plugins/water-rain/shaders/simulate/patch_output.wgsl"
#include "plugins/water-rain/shaders/simulate/rings.wgsl"
#include "plugins/water-rain/shaders/lib/random.wgsl"

const TAU = 6.2831853;

@group(1) @binding(2) var<storage, read> drops: array<RingDrop>;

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
        let wrapped = (cell + rings.cells) % rings.cells;
        let drop = drops[u32(wrapped.x + rings.cells * (wrapped.y + rings.cells * i32(layer)))];
        if (drop.size > 0.0) {
          let wavelet = ring((local - vec2f(cell) - drop.place) * cellSize, drop.age);
          sum = addWavelet(sum, Wavelet(wavelet.height * drop.size, wavelet.slope * drop.size));
        }
      }
    }
  }
  storeWavelet(id.xy, sum);
}
