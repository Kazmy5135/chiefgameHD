// 画 lib/wet_detail.wgsl 用的无缝噪声，只在启动时跑一次。
#include "plugins/water-rain/shaders/lib/random.wgsl"

@group(1) @binding(0) var output: texture_storage_2d_array<rgba8unorm, write>;

/** 无缝的数值噪声，period 是一圈几格。 */
fn valueNoise(position: vec2f, period: vec2i, seed: u32) -> f32 {
  let cell = vec2i(floor(position));
  let t = fract(position);
  let blend = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  let corner = array(vec2i(0, 0), vec2i(1, 0), vec2i(0, 1), vec2i(1, 1));
  var value: array<f32, 4>;
  for (var i = 0; i < 4; i++) {
    let wrapped = vec2u((cell + corner[i]) % period);
    value[i] = random2(wrapped.x + wrapped.y * u32(period.x), seed).x;
  }
  return mix(mix(value[0], value[1], blend.x), mix(value[2], value[3], blend.x), blend.y);
}

fn fractalNoise(uv: vec2f, period: vec2i, octaves: u32, seed: u32) -> f32 {
  var sum = 0.0;
  var weight = 0.5;
  var total = 0.0;
  for (var i = 0u; i < octaves; i++) {
    let scaled = period * i32(1u << i);
    sum += valueNoise(uv * vec2f(scaled), scaled, seed + i) * weight;
    total += weight;
    weight *= 0.5;
  }
  return sum / total;
}

/** 分形噪声集中在 0.5 附近，拉开后各档高度的面积大致相等，「积到几成」才对得上面积。 */
fn equalize(value: f32) -> f32 {
  return smoothstep(0.22, 0.78, value);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + 0.5) / vec2f(textureDimensions(output));
  let height = equalize(fractalNoise(uv, vec2i(5), 5u, 11u));
  let streaks = equalize(fractalNoise(uv, vec2i(64, 3), 3u, 23u));
  let grain = fractalNoise(uv, vec2i(96), 2u, 37u);
  let regions = equalize(fractalNoise(uv, vec2i(7), 4u, 53u));
  textureStore(output, id.xy, 0u, vec4f(height, streaks, grain, regions));
}
