// 程序化图案用的噪声。输入单位由调用者决定；输出范围写在各函数上。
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

fn gradientAt(cell: vec3f, offset: vec3f) -> f32 {
  return dot(cellNoise(cell) * 2.0 - 1.0, offset);
}

// 梯度噪声，约 -1 到 1
fn gradientNoise(position: vec3f) -> f32 {
  let cell = floor(position);
  let f = position - cell;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let x = vec4f(
    mix(gradientAt(cell, f), gradientAt(cell + vec3f(1, 0, 0), f - vec3f(1, 0, 0)), u.x),
    mix(gradientAt(cell + vec3f(0, 1, 0), f - vec3f(0, 1, 0)), gradientAt(cell + vec3f(1, 1, 0), f - vec3f(1, 1, 0)), u.x),
    mix(gradientAt(cell + vec3f(0, 0, 1), f - vec3f(0, 0, 1)), gradientAt(cell + vec3f(1, 0, 1), f - vec3f(1, 0, 1)), u.x),
    mix(gradientAt(cell + vec3f(0, 1, 1), f - vec3f(0, 1, 1)), gradientAt(cell + vec3f(1, 1, 1), f - vec3f(1, 1, 1)), u.x),
  );
  let y = mix(x.xz, x.yw, u.y);
  return mix(y.x, y.y, u.z);
}

// 分形叠加，约 -1 到 1
fn fbm(position: vec3f, octaves: u32) -> f32 {
  var sum = 0.0;
  var amplitude = 0.5;
  var p = position;
  for (var i = 0u; i < octaves; i++) {
    sum += amplitude * gradientNoise(p);
    p = p * 2.03 + vec3f(17.1, 9.2, 5.7);
    amplitude *= 0.5;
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
