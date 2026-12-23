// 缓慢的起伏：一组正弦波叠加，波数都是图案边长的整数分之一，天然无缝。
#include "plugins/water-rain/shaders/simulate/patch_output.wgsl"

const WAVES = 32;
const TAU = 6.2831853;

struct Swell {
  tile: f32,
  /** x、z 方向的圈数，此刻的相位，振幅（米）。 */
  waves: array<vec4f, WAVES>,
}
@group(1) @binding(1) var<uniform> swell: Swell;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(output));
  var sum = Wavelet(0.0, vec2f(0.0));
  for (var i = 0; i < WAVES; i++) {
    let wave = swell.waves[i];
    let angle = TAU * dot(wave.xy, uv) + wave.z;
    let slope = cos(angle) * wave.w * TAU / swell.tile * wave.xy;
    sum = addWavelet(sum, Wavelet(sin(angle) * wave.w, slope));
  }
  storeWavelet(id.xy, sum);
}
