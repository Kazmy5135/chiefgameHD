// 生成平铺噪声体。只在启动时跑一次。
#include "engine/shaders/noise.wgsl"

const SIZE = 64.0;
const CELLS = 8.0;
// 旋度的均方根大约是 1.9，除掉它
const CURL_NORMALIZATION = 0.53;

@group(1) @binding(0) var shapeOutput: texture_storage_3d<rgba8unorm, write>;
@group(1) @binding(1) var curlOutput: texture_storage_3d<rgba16float, write>;

fn wrapCell(cell: vec3f, period: f32) -> vec3f {
  return cell - floor(cell / period) * period;
}

fn tilingGradientNoise(position: vec3f, period: f32, salt: f32) -> f32 {
  let cell = floor(position);
  let f = position - cell;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var sum = 0.0;
  for (var i = 0u; i < 8u; i++) {
    let corner = vec3f(f32(i & 1u), f32((i >> 1u) & 1u), f32(i >> 2u));
    let weight = mix(1.0 - u, u, corner);
    let seedCell = wrapCell(cell + corner, period) + vec3f(salt, 0.0, 0.0);
    sum += gradientAt(seedCell, f - corner) * weight.x * weight.y * weight.z;
  }
  return sum;
}

fn tilingCellular(position: vec3f, period: f32, salt: f32) -> f32 {
  let cell = floor(position);
  var nearest = 8.0;
  for (var i = 0; i < 27; i++) {
    let neighbor = cell + vec3f(f32(i % 3), f32((i / 3) % 3), f32(i / 9)) - 1.0;
    let delta = neighbor + cellNoise(wrapCell(neighbor, period) + vec3f(salt, 0.0, 0.0)) - position;
    nearest = min(nearest, dot(delta, delta));
  }
  return sqrt(nearest);
}

// frequency 是基频的几倍；叠三层
fn billow(position: vec3f, frequency: f32, salt: f32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.571;
  var scale = frequency;
  for (var i = 0u; i < 3u; i++) {
    sum += amplitude * (1.0 - tilingCellular(position * scale, CELLS * scale, salt));
    amplitude *= 0.5;
    scale *= 2.0;
  }
  return sum;
}

fn undulation(position: vec3f, frequency: f32, salt: f32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.571;
  var scale = frequency;
  for (var i = 0u; i < 3u; i++) {
    sum += amplitude * tilingGradientNoise(position * scale, CELLS * scale, salt);
    amplitude *= 0.5;
    scale *= 2.0;
  }
  return 0.5 + sum;
}

fn potential(position: vec3f) -> vec3f {
  return vec3f(
    tilingGradientNoise(position, CELLS, 101.0),
    tilingGradientNoise(position, CELLS, 211.0),
    tilingGradientNoise(position, CELLS, 307.0),
  );
}

fn curl(position: vec3f) -> vec3f {
  let e = 0.1;
  let dx = potential(position + vec3f(e, 0.0, 0.0)) - potential(position - vec3f(e, 0.0, 0.0));
  let dy = potential(position + vec3f(0.0, e, 0.0)) - potential(position - vec3f(0.0, e, 0.0));
  let dz = potential(position + vec3f(0.0, 0.0, e)) - potential(position - vec3f(0.0, 0.0, e));
  return vec3f(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x) / (2.0 * e);
}

@compute @workgroup_size(4, 4, 4)
fn bakeNoise(@builtin(global_invocation_id) voxel: vec3u) {
  let position = (vec3f(voxel) + 0.5) / SIZE * CELLS;
  let shape = vec4f(
    undulation(position, 0.5, 11.0),
    billow(position, 0.5, 23.0),
    undulation(position, 2.0, 37.0),
    billow(position, 2.0, 53.0),
  );
  textureStore(shapeOutput, voxel, shape);
  textureStore(curlOutput, voxel, vec4f(curl(position) * CURL_NORMALIZATION, 0.0));
}
