// 程序化图案用的噪声。输入单位由调用者决定；输出范围写在各函数上。
const OCTAVE_SCALE = 2.03;
const OCTAVE_OFFSET = vec3f(17.1, 9.2, 5.7);

fn hash3u(input: vec3u) -> vec3u {
  var v = input * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

// 每个格子三个 0–1 的随机数
fn cellNoise(cell: vec3f) -> vec3f {
  return vec3f(hash3u(bitcast<vec3u>(vec3i(floor(cell))))) * (1.0 / 4294967295.0);
}

// 梯度噪声，约 -1 到 1
fn gradientNoise(position: vec3f) -> f32 {
  let cell = floor(position);
  let f = position - cell;
  let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  var result = 0.0;
  for (var i = 0u; i < 8u; i++) {
    let corner = cornerOffset(i);
    let weight = mix(1.0 - fade, fade, corner);
    result += weight.x * weight.y * weight.z * gradientAt(cell + corner, f - corner);
  }
  return result;
}

// 某个格点的随机方向在 offset 上的投影
fn gradientAt(cell: vec3f, offset: vec3f) -> f32 {
  return dot(cellNoise(cell) * 2.0 - 1.0, offset);
}

fn cornerOffset(index: u32) -> vec3f {
  return vec3f(vec3u(index, index >> 1u, index >> 2u) & vec3u(1u));
}

// 同一个噪声，w 是值，xyz 是它对 position 的导数，做凹凸用；贵一半左右，不要导数时别用
fn gradientNoiseWithSlope(position: vec3f) -> vec4f {
  let cell = floor(position);
  let f = position - cell;
  let fade = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let fadeSlope = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  // 每个角：xyz 是方向，w 是值。逐轴插值，两端之差乘插值曲线的斜率就是该轴多出的导数
  var corners: array<vec4f, 8>;
  for (var i = 0u; i < 8u; i++) {
    let corner = cornerOffset(i);
    let direction = cellNoise(cell + corner) * 2.0 - 1.0;
    corners[i] = vec4f(direction, dot(direction, f - corner));
  }
  let y0z0 = mix(corners[0], corners[1], fade.x);
  let y1z0 = mix(corners[2], corners[3], fade.x);
  let y0z1 = mix(corners[4], corners[5], fade.x);
  let y1z1 = mix(corners[6], corners[7], fade.x);
  let z0 = mix(y0z0, y1z0, fade.y);
  let z1 = mix(y0z1, y1z1, fade.y);
  let alongX = vec4f(corners[1].w, corners[3].w, corners[5].w, corners[7].w)
    - vec4f(corners[0].w, corners[2].w, corners[4].w, corners[6].w);
  let alongXZ = mix(alongX.xz, alongX.yw, fade.y);
  let slope = vec3f(
    mix(alongXZ.x, alongXZ.y, fade.z),
    mix(y1z0.w - y0z0.w, y1z1.w - y0z1.w, fade.z),
    z1.w - z0.w,
  );
  return mix(z0, z1, fade.z) + vec4f(slope * fadeSlope, 0.0);
}

// 分形叠加，约 -1 到 1
fn fbm(position: vec3f, octaves: u32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var p = position;
  for (var i = 0u; i < octaves; i++) {
    sum += amplitude * gradientNoise(p);
    p = p * OCTAVE_SCALE + OCTAVE_OFFSET;
    amplitude *= 0.5;
  }
  return sum;
}

// 同一个分形，w 是值，xyz 是导数
fn fbmWithSlope(position: vec3f, octaves: u32) -> vec4f {
  var sum = vec4f(0.0);
  var amplitude = vec4f(0.5);
  var p = position;
  for (var i = 0u; i < octaves; i++) {
    sum += amplitude * gradientNoiseWithSlope(p);
    p = p * OCTAVE_SCALE + OCTAVE_OFFSET;
    amplitude *= vec4f(vec3f(0.5 * OCTAVE_SCALE), 0.5);
  }
  return sum;
}

// 到最近细胞中心的距离，0 到约 1
fn cellularNoise(position: vec3f) -> f32 {
  let cell = floor(position);
  var nearest = 8.0;
  for (var i = 0; i < 27; i++) {
    let offset = vec3f(f32(i % 3), f32((i / 3) % 3), f32(i / 9)) - 1.0;
    let delta = cell + offset + cellNoise(cell + offset) - position;
    nearest = min(nearest, dot(delta, delta));
  }
  return sqrt(nearest);
}
